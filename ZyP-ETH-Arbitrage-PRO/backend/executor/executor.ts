import { Interface, type Provider, type TransactionReceipt, Wallet } from "ethers";
import type { Cache } from "../cache/redis.js";
import type { Env } from "../config/env.js";
import { loadArtifact, type NetworkConfig } from "../config/network.js";
import type { Settings } from "../config/settings.js";
import type { Database, TransactionRow } from "../db/database.js";
import { GasEngine } from "../gas-engine/gas.js";
import type { Metrics } from "../monitoring/metrics.js";
import type { Oracle } from "../price-engine/oracle.js";
import type { ExecuteRequest, Lens } from "../profit-engine/lens.js";
import type { CircuitBreaker } from "../risk-manager/breaker.js";
import type { FailoverProvider } from "../rpc/client.js";
import { pathText } from "../scanner/routes.js";
import type { Bus } from "../shared/events.js";
import { log } from "../shared/logger.js";
import type { Mode, Opportunity } from "../shared/types.js";
import { errorText, sleep, toNumber } from "../shared/util.js";
import { ArbitrageContract, type ContractState } from "./contract.js";
import { buildRequest } from "./request.js";

const logger = log("executor"), abi = new Interface(loadArtifact("ZyPArbitrage").abi);
const erc20 = new Interface(["function balanceOf(address) view returns (uint256)"]);

export interface ExecutorDeps {
  env: Env; net: NetworkConfig; provider: FailoverProvider; lens: Lens; gas: GasEngine; oracle: Oracle; db: Database; cache: Cache; breaker: CircuitBreaker; bus: Bus; metrics: Metrics;
  settings: () => Settings; explorer: string;
}

/**
 * Executorul. Primeste numai oportunitati aprobate de managerul de risc si le mai verifica o data, pe starea din acel moment.
 * In SIMULATION se opreste inainte de trimitere. O tranzactie trimisa nu inseamna o tranzactie reusita: rezultatul
 * vine din receipt si din soldul trezoreriei.
 */
export class Executor {
  mode: Mode = "SIMULATION";
  readonly wallet: Wallet | null;
  contract: ArbitrageContract | null = null;
  contractState: ContractState | null = null;
  pending = 0;
  private busy = false;
  private nextNonce: number | null = null;

  constructor(private readonly d: ExecutorDeps) {
    this.wallet = d.env.EXECUTOR_PRIVATE_KEY ? new Wallet(d.env.EXECUTOR_PRIVATE_KEY) : null;
    if (d.env.CONTRACT_ADDRESS) this.contract = new ArbitrageContract(d.env.CONTRACT_ADDRESS, d.provider as Provider, d.net);
  }

  async refreshContract(): Promise<ContractState | null> {
    if (this.contract) this.contractState = await this.contract.state(this.wallet?.address);
    return this.contractState;
  }

  /** TEST lucreaza doar cu un nod local de dezvoltare. Verificam nodul, nu ne bazam pe adresa. */
  static async isLocalFork(provider: FailoverProvider): Promise<boolean> {
    try { return /hardhat|anvil|edr/i.test(String(await provider.send("web3_clientVersion", []))); } catch { return false; }
  }

  /** Ora la care va fi executat blocul urmator. Pe un fork local ceasul retelei poate fi inaintea ceasului nostru. */
  async networkTime(): Promise<number> {
    const blocks = await Promise.all(["latest", "pending"].map((b) => this.d.provider.send("eth_getBlockByNumber", [b, false]).catch(() => null)));
    return Math.max(Math.floor(Date.now() / 1000), ...blocks.map((b) => (b ? Number(b.timestamp) : 0)));
  }

  private step(o: Opportunity, step: string, ok: boolean, detail: string) { o.timeline.push({ step, at: Date.now(), ok, detail }); return ok; }
  private async finish(o: Opportunity, status: Opportunity["status"]) {
    o.status = status; this.d.bus.emit("opportunity", o);
    if (this.d.db.ok) await this.d.db.setOpportunityStatus(o.id, status, o.timeline).catch((e) => logger.warn(errorText(e)));
    this.d.metrics.inc("zyp_opportunities_total", "Oportunitati dupa rezultat", { status, mode: o.mode });
  }

  async handle(o: Opportunity, minProfit: bigint): Promise<void> {
    this.step(o, "Oportunitate primita", true, `${pathText(o.route)}, ${toNumber(o.amount, o.asset.decimals)} ${o.asset.symbol}`);
    if (this.mode === "SIMULATION") { this.step(o, "Trimitere", true, "mod SIMULATION: nu se trimite nimic in retea"); return this.finish(o, "SIMULATED"); }
    if (this.busy) { this.step(o, "Trimitere", false, "alta tranzactie este in lucru"); return this.finish(o, "EXPIRED"); }
    this.busy = true;
    try { await this.execute(o, minProfit); } catch (e) { this.step(o, "Eroare", false, errorText(e)); await this.finish(o, "FAILED"); this.d.breaker.failure(errorText(e)); } finally { this.busy = false; }
  }

  private async execute(o: Opportunity, minProfit: bigint) {
    const { d } = this, s = d.settings(), stop = async (step: string, detail: string, status: Opportunity["status"] = "EXPIRED") => { this.step(o, step, false, detail); await this.finish(o, status); };
    if (!this.wallet || !this.contract) return stop("Configurare", "lipsesc portofelul sau contractul", "FAILED");
    if (d.breaker.blocked) return stop("Oprire", d.breaker.reason ?? "executia este oprita", "REJECTED");
    if (!d.db.ok || !d.cache.ok) return stop("Servicii", "baza de date sau Redis nu raspund; fara evidenta nu executam", "REJECTED");
    if (!(await d.cache.claim(o.id))) return stop("Duplicat", "oportunitatea este deja in lucru", "REJECTED");

    // starea contractului
    const c = await this.refreshContract();
    if (!c?.codeMatches || c.paused || !c.executorAuthorized || !c.adapters.uniswap || !c.adapters.camelot) return stop("Starea contractului", !c?.codeMatches ? "codul nu corespunde" : c.paused ? "contract oprit" : !c.executorAuthorized ? "portofel neautorizat" : "adaptoare lipsa", "REJECTED");
    const limit = c.limits[o.asset.symbol];
    if (!limit || o.amount > limit.maxLoan || o.amount > limit.remainingToday) return stop("Limitele contractului", "suma depaseste limitele din contract", "REJECTED");
    this.step(o, "Starea contractului", true, `pornit, volum ramas azi ${toNumber(limit.remainingToday, o.asset.decimals).toFixed(4)} ${o.asset.symbol}`);

    // preturile si lichiditatea de acum
    const [q] = await d.lens.quote([{ route: o.route, amount: o.amount }]);
    if (!q.ok) return stop("Preturile de acum", q.reason ?? "cotatia a esuat");
    const profit = q.outs[q.outs.length - 1] - o.amount - q.premium, floor = minProfit > limit.minProfit ? minProfit : limit.minProfit;
    if (profit < floor) return stop("Preturile de acum", `diferenta a disparut: ${toNumber(profit < 0n ? -profit : profit, o.asset.decimals) * (profit < 0n ? -1 : 1)} ${o.asset.symbol}`);
    this.step(o, "Preturi si lichiditate", true, "cotatie noua, imprumutul Aave este disponibil");

    // simularea exacta prin contractul publicat, apoi costul real
    const time = await this.networkTime(), request: ExecuteRequest = buildRequest({ id: o.id, route: o.route, amount: o.amount, outs: q.outs, minProfit: floor, deadline: time + s.txDeadlineSeconds, slippageBps: s.maxSlippageBps, adapters: { uniswap: c.adapters.uniswap, camelot: c.adapters.camelot } });
    const data = abi.encodeFunctionData("execute", [request]), tx = { from: this.wallet.address, to: c.address, data };
    try { await d.provider.send("eth_call", [tx, "latest"]); } catch (e) { return stop("Simularea tranzactiei", d.lens.explain(revertData(e)) || errorText(e)); }
    this.step(o, "Simularea tranzactiei", true, "reusita prin contractul publicat");
    const [units, price] = await Promise.all([d.provider.estimateGas(tx), d.gas.gasPrice(0)]), eth = d.oracle.eth, usd = d.oracle.usd(o.asset.address);
    if (eth === null || usd === null) return stop("Costul tranzactiei", "lipseste pretul Chainlink");
    const gasUsd = toNumber(units * price, 18) * eth, netUsd = toNumber(profit, o.asset.decimals) * usd - gasUsd;
    if (netUsd < s.minNetProfitUsd) return stop("Costul tranzactiei", `profit net ${netUsd.toFixed(2)} $ sub pragul de ${s.minNetProfitUsd} $`);
    this.step(o, "Costul tranzactiei", true, `${units} gas, ${gasUsd.toFixed(4)} $, profit net ${netUsd.toFixed(2)} $`);
    const today = await d.db.today(this.mode), loanUsd = toNumber(o.amount, o.asset.decimals) * usd;
    if (today.gasUsd + gasUsd > s.maxDailyGasUsd || today.exposureUsd + loanUsd > s.maxDailyExposureUsd || Number(price) / 1e9 > s.maxGasPriceGwei) return stop("Limitele de risc", "bugetul zilnic sau pretul gasului este depasit", "REJECTED");
    this.step(o, "Limitele de risc", true, "in limite");

    // trimiterea
    this.nextNonce ??= await d.provider.getTransactionCount(this.wallet.address, "pending");
    const nonce = this.nextNonce, raw = await this.wallet.signTransaction({ to: c.address, data, nonce, chainId: d.net.chainId, type: 2, gasLimit: (units * 125n) / 100n, maxFeePerGas: price * 2n, maxPriorityFeePerGas: 0n });
    const { keccak256 } = await import("ethers"), hash = keccak256(raw);
    const row: TransactionRow = { hash, opportunityId: o.id, mode: this.mode as "TEST" | "LIVE", network: d.net.name, submittedAt: Date.now(), nonce, status: "PENDING", asset: o.asset.symbol, path: pathText(o.route), amount: o.amount, loanUsd };
    await d.db.saveTransaction(row); // intai evidenta, apoi trimiterea: dupa o repornire stim ce a plecat
    await this.broadcast(raw);
    this.nextNonce = nonce + 1; this.pending++; o.txHash = hash;
    this.step(o, "Tranzactie trimisa", true, hash); await this.finish(o, "SUBMITTED");
    try { await this.confirm(o, row, request, usd, eth, c); } finally { this.pending--; }
  }

  /** In LIVE trimitem si direct la sequencer. Aceeasi tranzactie semnata nu poate fi executata de doua ori. */
  private async broadcast(raw: string) {
    const { d } = this, jobs: Promise<unknown>[] = [d.provider.send("eth_sendRawTransaction", [raw])];
    if (this.mode === "LIVE" && d.env.USE_SEQUENCER_ENDPOINT) jobs.push(fetch(d.net.sequencerEndpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: [raw] }), signal: AbortSignal.timeout(5_000) }).then(async (r) => { const j = (await r.json()) as { error?: { message: string } }; if (j.error) throw new Error(j.error.message); }));
    const results = await Promise.allSettled(jobs);
    if (results.every((r) => r.status === "rejected" && !/already known|nonce too low/i.test(String(r.reason?.message ?? r.reason)))) throw new Error(`trimiterea a esuat: ${errorText((results[0] as PromiseRejectedResult).reason)}`);
  }

  private async confirm(o: Opportunity, row: TransactionRow, request: ExecuteRequest, usd: number, eth: number, c: ContractState) {
    const { d } = this, until = Date.now() + (d.settings().txDeadlineSeconds + 30) * 1_000; let receipt: TransactionReceipt | null = null;
    while (!receipt && Date.now() < until) { receipt = await d.provider.getTransactionReceipt(row.hash).catch(() => null); if (!receipt) await sleep(250); }
    if (!receipt) {
      const mined = await d.provider.getTransactionCount(this.wallet!.address, "latest");
      row.status = "DROPPED"; row.error = mined > row.nonce ? "nonce folosit de alta tranzactie" : "neconfirmata pana la termenul limita"; row.confirmedAt = Date.now(); this.nextNonce = null;
      await d.db.saveTransaction(row); if (mined <= row.nonce) await this.cancel(row.nonce);
      this.step(o, "Confirmare", false, row.error); await this.finish(o, "FAILED"); d.breaker.failure(row.error); return;
    }
    await this.settle(o, row, receipt, request.asset, usd, eth, c.profitRecipient!);
  }

  /** O tranzactie blocata este inlocuita cu una goala, cu acelasi nonce, ca urmatoarele sa poata trece. */
  private async cancel(nonce: number) {
    try {
      const price = await this.d.gas.gasPrice(0);
      await this.broadcast(await this.wallet!.signTransaction({ to: this.wallet!.address, value: 0n, nonce, chainId: this.d.net.chainId, type: 2, gasLimit: 100_000n, maxFeePerGas: price * 4n, maxPriorityFeePerGas: price }));
      logger.warn({ nonce }, "tranzactie blocata, inlocuita");
    } catch (e) { logger.error(errorText(e)); }
  }

  /** Rezultatul real: receipt, evenimentul contractului si soldul trezoreriei inainte si dupa bloc. */
  private async settle(o: Opportunity | null, row: TransactionRow, r: TransactionReceipt, asset: string, usd: number, eth: number, recipient: string) {
    const { d } = this, token = Object.values(d.net.tokens).find((t) => t.address.toLowerCase() === asset.toLowerCase())!;
    row.confirmedAt = Date.now(); row.blockNumber = r.blockNumber; row.gasUsed = r.gasUsed; row.gasPrice = r.gasPrice; row.gasUsd = toNumber(r.gasUsed * r.gasPrice, 18) * eth;
    d.metrics.inc("zyp_gas_usd_total", "Gas platit, in USD", { mode: row.mode }, row.gasUsd);
    if (r.status !== 1) {
      row.status = "REVERTED"; row.netProfitUsd = -row.gasUsd; row.error = "tranzactia s-a anulat in retea";
      await d.db.saveTransaction(row);
      if (o) { this.step(o, "Confirmare", false, `anulata in blocul ${r.blockNumber}; s-a pierdut doar gasul (${row.gasUsd.toFixed(4)} $)`); await this.finish(o, "FAILED"); }
      d.bus.notify("TRADE_FAILED", "warning", `Tranzactie anulata: ${row.path}`, { hash: row.hash, gasUsd: row.gasUsd.toFixed(4), link: `${d.explorer}/tx/${row.hash}` });
      d.breaker.failure("tranzactie anulata in retea"); return;
    }
    const e = r.logs.filter((l) => l.address.toLowerCase() === this.contract!.address.toLowerCase()).map((l) => abi.parseLog(l)).find((l) => l?.name === "ArbitrageExecuted");
    const balance = async (block: number) => BigInt(await d.provider.send("eth_call", [{ to: asset, data: erc20.encodeFunctionData("balanceOf", [recipient]) }, "0x" + block.toString(16)]));
    const profit: bigint = e?.args.profit ?? 0n; let delta: bigint | null = null;
    try { delta = (await balance(r.blockNumber)) - (await balance(r.blockNumber - 1)); } catch (x) { logger.warn(`soldul nu a putut fi citit: ${errorText(x)}`); }
    row.status = "SUCCESS"; row.profit = profit; row.loanFee = e?.args.premium ?? 0n; row.balanceVerified = delta !== null && profit > 0n && delta >= profit;
    row.grossProfitUsd = toNumber(profit + row.loanFee!, token.decimals) * usd; row.netProfitUsd = toNumber(profit, token.decimals) * usd - row.gasUsd;
    await d.db.saveTransaction(row);
    if (o) { this.step(o, "Confirmare", true, `blocul ${r.blockNumber}, profit net realizat ${row.netProfitUsd.toFixed(4)} $, sold ${row.balanceVerified ? "verificat" : "NEVERIFICAT"}`); await this.finish(o, "CONFIRMED"); }
    d.metrics.inc("zyp_trades_total", "Tranzactii confirmate", { mode: row.mode, result: "success" });
    d.bus.notify("FLASH_LOAN_REPAID", "info", `Imprumut rambursat catre Aave: ${toNumber(row.amount, token.decimals)} ${token.symbol}`, { comision: `${toNumber(row.loanFee!, token.decimals)} ${token.symbol}`, hash: row.hash });
    d.bus.notify("TRADE_EXECUTED", "info", `Arbitraj executat (${row.mode}): ${row.path}`, { profitNet: `${row.netProfitUsd.toFixed(4)} $`, gas: `${row.gasUsd.toFixed(4)} $`, hash: row.hash, link: row.mode === "LIVE" ? `${d.explorer}/tx/${row.hash}` : undefined });
    if (!row.balanceVerified) { d.breaker.trip(`profitul raportat nu se regaseste in soldul trezoreriei (${row.hash})`); return; }
    d.breaker.success();
  }

  /** Dupa o repornire, reia tranzactiile ramase fara rezultat. */
  async recover() {
    for (const t of await this.d.db.pendingTransactions()) {
      const token = Object.values(this.d.net.tokens).find((x) => x.symbol === t.asset), usd = token ? this.d.oracle.usd(token.address) : null, eth = this.d.oracle.eth;
      if (!token || usd === null || eth === null || !this.contractState?.profitRecipient) continue;
      const row: TransactionRow = { hash: t.hash, opportunityId: t.opportunity_id, mode: t.mode, network: t.network, submittedAt: +t.submitted_at, nonce: t.nonce, status: "PENDING", asset: t.asset, path: t.path, amount: BigInt(t.amount), loanUsd: t.loan_usd };
      const r = await this.d.provider.getTransactionReceipt(t.hash).catch(() => null);
      if (r) await this.settle(null, row, r, token.address, usd, eth, this.contractState.profitRecipient);
      else if (Date.now() - row.submittedAt > 600_000) { row.status = "DROPPED"; row.error = "fara rezultat dupa repornire"; row.confirmedAt = Date.now(); await this.d.db.saveTransaction(row); }
    }
  }
}

/** Datele erorii din contract, oriunde le-ar pune ethers sau serverul RPC. */
export function revertData(e: unknown): string {
  const m = /0x[0-9a-f]{8,}/i.exec(JSON.stringify((e as any)?.info ?? "") + JSON.stringify((e as any)?.data ?? "") + JSON.stringify((e as any)?.error ?? ""));
  return m?.[0] ?? "";
}
