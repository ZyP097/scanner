import { id, Interface, keccak256, type TransactionReceipt, Wallet, zeroPadValue } from "ethers";
import type { Cache } from "../cache/redis.js";
import type { Env } from "../config/env.js";
import { loadArtifact, type NetworkConfig } from "../config/network.js";
import type { Settings } from "../config/settings.js";
import type { Database, TransactionRow } from "../db/database.js";
import { GasEngine } from "../gas-engine/gas.js";
import { auctionBid } from "../mev-protection/auction.js";
import type { Metrics } from "../monitoring/metrics.js";
import type { Oracle } from "../price-engine/oracle.js";
import type { ExecuteRequest, Lens } from "../profit-engine/lens.js";
import type { CircuitBreaker } from "../risk-manager/breaker.js";
import type { FailoverProvider } from "../rpc/client.js";
import { Multicall } from "../rpc/multicall.js";
import { stateCalls } from "../scanner/pools.js";
import { pathText } from "../scanner/routes.js";
import type { Bus } from "../shared/events.js";
import { log } from "../shared/logger.js";
import type { Mode, Opportunity } from "../shared/types.js";
import { dollars, errorText, fromNumber, human, sleep, toNumber } from "../shared/util.js";
import { ArbitrageContract, type ContractState } from "./contract.js";
import { buildRequest, poolGuards } from "./request.js";

const logger = log("executor"), abi = new Interface(loadArtifact("ZyPArbitrage").abi);
const erc20 = new Interface(["function balanceOf(address) view returns (uint256)"]), TRANSFER = id("Transfer(address,address,uint256)");
type Fees = { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint };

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
  private contractReadAt = 0;
  pending = 0;
  /** Motorul se opreste: ce nu a plecat pana acum nu mai pleaca. */
  closed = false;
  private busy = false;
  get working() { return this.busy || this.pending > 0; }
  private nextNonce: number | null = null;
  /** Tranzactiile urmarite chiar acum; restul celor fara rezultat sunt treaba functiei recover(). */
  private readonly inFlight = new Set<string>();

  private readonly multicall: Multicall;

  constructor(private readonly d: ExecutorDeps) {
    this.multicall = new Multicall(d.provider, d.net.multicall3);
    this.wallet = d.env.EXECUTOR_PRIVATE_KEY ? new Wallet(d.env.EXECUTOR_PRIVATE_KEY) : null;
    if (d.env.CONTRACT_ADDRESS) this.contract = new ArbitrageContract(d.env.CONTRACT_ADDRESS, d.provider, d.net);
  }

  async refreshContract(): Promise<ContractState | null> {
    if (this.contract) { const at = Date.now(); this.contractState = await this.contract.state(this.wallet?.address); this.contractReadAt = at; }
    return this.contractState;
  }

  /** TEST lucreaza doar cu un nod local de dezvoltare. Verificam nodul, nu ne bazam pe adresa. */
  static async isLocalFork(provider: FailoverProvider): Promise<boolean> {
    return (await provider.askEach("web3_clientVersion", [])).some((v) => /hardhat|anvil|edr/i.test(String(v)));
  }

  /** Ora la care va fi executat blocul urmator. Pe un fork local ceasul retelei poate fi inaintea ceasului nostru. */
  async networkTime(): Promise<number> {
    const blocks = await Promise.all(["latest", "pending"].map((b) => this.d.provider.send("eth_getBlockByNumber", [b, false]).catch(() => null)));
    return Math.max(Math.floor(Date.now() / 1000), ...blocks.map((b) => (b ? Number(b.timestamp) : 0)));
  }

  /** Citeste din timp nonce-ul, ca prima tranzactie sa nu mai astepte un drum pana la retea. */
  async prepare() { if (!this.wallet || this.nextNonce !== null) return; const n = await this.d.provider.getTransactionCount(this.wallet.address, "pending"); if (!this.busy) this.nextNonce ??= n; } // o tranzactie semnata intre timp stie mai bine

  private step(o: Opportunity, step: string, ok: boolean, detail: string) { o.timeline.push({ step, at: Date.now(), ok, detail }); return ok; }
  private async finish(o: Opportunity, status: Opportunity["status"]) {
    o.status = status; this.d.bus.emit("opportunity", o);
    if (this.d.db.ok) await this.d.db.setOpportunityStatus(o.id, status, o.timeline).catch((e) => logger.warn(errorText(e)));
    this.d.metrics.inc("zyp_opportunities_total", "Oportunități după rezultat", { status, mode: o.mode });
  }

  async handle(o: Opportunity): Promise<void> {
    this.step(o, "Oportunitate primită", true, `${pathText(o.route)}, ${human(toNumber(o.amount, o.asset.decimals), 6, 0)} ${o.asset.symbol}`);
    if (o.mode !== this.mode) { this.step(o, "Trimitere", false, `aprobată cu regulile modului ${o.mode}, iar motorul este acum în ${this.mode}`); return this.finish(o, "EXPIRED"); }
    if (this.mode === "SIMULATION") { this.step(o, "Trimitere", true, "mod SIMULATION: nu se trimite nimic în rețea"); return this.finish(o, "SIMULATED"); }
    if (this.busy) { this.step(o, "Trimitere", false, "altă tranzacție este în lucru"); return this.finish(o, "EXPIRED"); }
    this.busy = true;
    // o eroare de dinainte de trimitere nu este o tranzactie esuata: nu a costat nimic si nu apropie oprirea automata
    try { await this.execute(o); } catch (e) { this.step(o, "Eroare", false, errorText(e)); await this.finish(o, o.txHash ? "FAILED" : "EXPIRED"); if (o.txHash) this.d.breaker.failure(errorText(e)); else logger.warn(errorText(e)); } finally { this.busy = false; }
  }

  private async execute(o: Opportunity) {
    const { d } = this, { asset } = o, s = d.settings(), mode = this.mode, stop = async (step: string, detail: string, status: Opportunity["status"] = "EXPIRED") => { this.step(o, step, false, detail); await this.finish(o, status); };
    if (!this.wallet || !this.contract) return stop("Configurare", "lipsesc portofelul sau contractul", "FAILED");
    if (d.breaker.blocked) return stop("Oprire", d.breaker.reason ?? "execuția este oprită", "REJECTED");
    if (!d.db.ok || !d.cache.ok) return stop("Servicii", "baza de date sau Redis nu răspund; fără evidență nu executăm", "REJECTED");

    // Starea contractului se citeste la 30 de secunde. Ce s-a schimbat intre timp prinde simularea de mai jos, care trece chiar prin contract.
    const c = this.contractState && Date.now() - this.contractReadAt < 60_000 ? this.contractState : await this.refreshContract();
    if (!c?.codeMatches || c.paused || !c.executorAuthorized || !c.adapters.uniswap || !c.adapters.camelot) return stop("Starea contractului", !c?.codeMatches ? "codul nu corespunde" : c.paused ? "contract oprit" : !c.executorAuthorized ? "portofel neautorizat" : "adaptoare lipsă", "REJECTED");
    const limit = c.limits[asset.symbol];
    if (!limit || o.amount > limit.maxLoan || o.amount > limit.remainingToday) return stop("Limitele contractului", "suma depășește limitele din contract", "REJECTED");
    this.step(o, "Starea contractului", true, `pornit, volum rămas azi ${human(toNumber(limit.remainingToday, asset.decimals), 4, 0)} ${asset.symbol}`);

    // Toate citirile deodata: fiecare drum in plus pana la retea este timp in care alt bot poate lua diferenta.
    const [[q], time, price, balance, today, recipient, pools] = await Promise.all([d.lens.quote([{ route: o.route, amount: o.amount }]), this.networkTime(), d.gas.gasPrice(0), d.provider.getBalance(this.wallet.address), d.db.today(mode), this.contract.recipient(), this.multicall.read(o.route.legs.map((l) => stateCalls(l.pool)[0]))]), eth = d.oracle.eth, usd = d.oracle.usd(asset.address);
    const treasury = d.env.TREASURY_ADDRESS ?? recipient; if (!recipient || treasury?.toLowerCase() !== recipient.toLowerCase()) { d.breaker.trip(`contractul trimite profitul la ${recipient ?? "nicio adresă"}, nu la trezoreria configurată`); return stop("Destinația profitului", "contractul nu mai trimite profitul la trezoreria configurată", "REJECTED"); }
    if (!q.ok) return stop("Prețurile de acum", q.reason ?? "cotația a eșuat");
    if (eth === null || usd === null) return stop("Prețurile de acum", "lipsește prețul Chainlink");
    const number = (v: bigint) => (v < 0n ? -toNumber(-v, asset.decimals) : toNumber(v, asset.decimals)), text = (v: bigint) => `${human(number(v), 6, 0)} ${asset.symbol}`, inUsd = (units: bigint, wei: bigint) => toNumber(units * wei, 18) * eth;
    const profit = q.outs[q.outs.length - 1] - o.amount - q.premium, profitUsd = number(profit) * usd, server = o.costs.infrastructureUsd;
    const bid = (units: bigint) => auctionBid({ surplusUsd: profitUsd - inUsd(units, price) - server - s.minNetProfitUsd, shareBps: s.priorityFeeShareBps, maxUsd: s.maxPriorityFeeUsd, units, ethUsd: eth });
    // profitul minim cerut in contract acopera gasul, oferta si profitul net minim: daca nu se atinge, tranzactia se anuleaza
    const wanted = fromNumber((s.minNetProfitUsd + inUsd(o.costs.gasUnits, price) + bid(o.costs.gasUnits).usd + server) / usd, asset.decimals), floor = wanted > limit.minProfit ? wanted : limit.minProfit;
    if (profit < floor) return stop("Prețurile de acum", profit > 0n ? `câștigul de acum, ${text(profit)}, este sub minimul de ${text(floor)}` : "diferența a dispărut");
    this.step(o, "Prețuri și lichiditate", true, `cotație nouă: ${text(profit)} după comisionul Aave; împrumutul este disponibil`);

    // Exact cererea care va fi semnata, rulata prin contractul publicat, din portofelul botului
    const request: ExecuteRequest = buildRequest({ id: o.id, route: o.route, amount: o.amount, outs: q.outs, minProfit: floor, deadline: time + s.txDeadlineSeconds, slippageBps: s.maxSlippageBps, adapters: { uniswap: c.adapters.uniswap, camelot: c.adapters.camelot }, guards: poolGuards(o.route, pools.results, number(profit - floor) / number(o.amount)) });
    const data = abi.encodeFunctionData("execute", [request]); let units: bigint;
    try { units = BigInt(await d.provider.send("eth_estimateGas", [{ from: this.wallet.address, to: c.address, data }, "latest"])); } catch (e) { const raw = revertData(e); return stop("Simularea tranzacției", raw ? d.lens.explain(raw) : errorText(e)); }
    this.step(o, "Simularea tranzacției", true, "reușită prin contractul publicat");

    // costul real; portofelul botului trebuie sa aiba in avans gasul la pretul maxim, cu tot cu oferta
    const gasLimit = (units * 125n) / 100n, affordable = balance / gasLimit - price * 2n; if (affordable < 0n) return stop("Costul tranzacției", "portofelul botului nu are destul ETH pentru gas", "REJECTED");
    const offered = bid(units).perGasWei, tip = offered < affordable ? offered : affordable, gasUsd = inUsd(units, price), tipUsd = inUsd(units, tip), netUsd = profitUsd - gasUsd - tipUsd - server;
    if (netUsd < s.minNetProfitUsd) return stop("Costul tranzacției", `profit net ${dollars(netUsd)}, sub pragul de ${dollars(s.minNetProfitUsd)}`);
    this.step(o, "Costul tranzacției", true, `${human(Number(units), 0)} gas, ${dollars(gasUsd)}; ofertă pentru ordine ${dollars(tipUsd)}${tip < offered ? ", limitată de ETH-ul din portofel" : ""}; profit net ${dollars(netUsd)}`);
    const loanUsd = toNumber(o.amount, asset.decimals) * usd;
    if (today.gasUsd + gasUsd + tipUsd > s.maxDailyGasUsd || today.exposureUsd + loanUsd > s.maxDailyExposureUsd || Number(price) / 1e9 > s.maxGasPriceGwei) return stop("Limitele de risc", "bugetul zilnic sau prețul gasului este depășit", "REJECTED");
    this.step(o, "Limitele de risc", true, "în limite");

    // Trimiterea. Un singur proces ia o oportunitate, iar oprirea apasata intre timp sau o oportunitate invechita au ultimul cuvant.
    const age = () => Date.now() - o.detectedAt, halted = () => (age() > s.opportunityTtlMs ? `au trecut ${human(age(), 0)} ms de la detectare, peste limita de ${human(s.opportunityTtlMs, 0)} ms` : this.closed ? "motorul se oprește" : d.breaker.blocked ? d.breaker.reason ?? "execuția este oprită" : this.mode !== mode ? "modul de lucru s-a schimbat" : null);
    const early = halted(); if (early) return stop("Oprire", early);
    if (!(await d.cache.claim(o.id))) return stop("Duplicat", "oportunitatea este deja în lucru", "REJECTED");
    this.nextNonce ??= await d.provider.getTransactionCount(this.wallet.address, "pending");
    const nonce = this.nextNonce, fees = { maxFeePerGas: price * 2n + tip, maxPriorityFeePerGas: tip }, raw = await this.wallet.signTransaction({ to: c.address, data, nonce, chainId: d.net.chainId, type: 2, gasLimit, ...fees }), hash = keccak256(raw);
    const row: TransactionRow = { hash, opportunityId: o.id, mode: mode as "TEST" | "LIVE", network: d.net.name, submittedAt: Date.now(), nonce, status: "PENDING", asset: asset.symbol, path: pathText(o.route), amount: o.amount, loanUsd, priorityFeeWei: tip };
    await d.db.saveTransaction(row); // intai evidenta, apoi trimiterea: dupa o repornire stim ce a plecat
    const late = halted(); if (late) { row.status = "CANCELLED"; row.error = `oprită înainte de trimitere: ${late}`; row.confirmedAt = Date.now(); await d.db.saveTransaction(row); return stop("Oprire", late); }
    this.inFlight.add(hash); this.pending++; o.txHash = hash; const after = age(); d.metrics.set("zyp_send_latency_ms", "De la detectare la trimitere, ultima tranzacție", after);
    try {
      let sendError: string | null = null; try { await this.broadcast(raw, mode); } catch (e) { sendError = errorText(e); }
      this.nextNonce = nonce + 1;
      // un raspuns cu eroare nu dovedeste ca tranzactia nu a ajuns in retea: hotaraste receipt-ul, nu raspunsul serverului
      this.step(o, "Tranzacție trimisă", !sendError, sendError ? `serverul a răspuns cu eroare, verific în rețea: ${sendError}` : `la ${human(after, 0)} ms după detectare, ${hash}`); await this.finish(o, "SUBMITTED");
      await this.confirm(o, row, request.asset, usd, eth, recipient, sendError, fees);
    } finally { this.pending--; this.inFlight.delete(hash); void this.refreshContract().catch((e) => logger.warn(errorText(e))); } // volumul ramas azi s-a schimbat
  }

  /** In LIVE trimitem si direct la sequencer. Aceeasi tranzactie semnata nu poate fi executata de doua ori. */
  private async broadcast(raw: string, mode: Mode) {
    const { d } = this, jobs: Promise<unknown>[] = [d.provider.send("eth_sendRawTransaction", [raw])];
    if (mode === "LIVE" && d.env.USE_SEQUENCER_ENDPOINT) jobs.push(fetch(d.net.sequencerEndpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: [raw] }), signal: AbortSignal.timeout(5_000) }).then(async (r) => { const j = (await r.json()) as { error?: { message: string } }; if (j.error) throw new Error(j.error.message); }));
    const results = await Promise.allSettled(jobs);
    if (results.every((r) => r.status === "rejected" && !/already known|nonce too low/i.test(String(r.reason?.message ?? r.reason)))) throw new Error(`trimiterea a eșuat: ${errorText((results[0] as PromiseRejectedResult).reason)}`);
  }

  /**
   * Receipt-ul, numai daca blocul lui exista si la alt server: un singur server poate minti sau poate fi pe alta ramura a retelei.
   * everywhere = cauta la toate serverele deodata, fiindca cel mai rapid dintre ele poate sa nu aiba inca blocul.
   */
  private async receipt(hash: string, everywhere = false): Promise<TransactionReceipt | null> {
    const { provider } = this.d, found = everywhere ? await provider.askEach("eth_getTransactionReceipt", [hash]) : [await provider.send("eth_getTransactionReceipt", [hash]).catch(() => null)];
    for (const raw of found) if (raw?.blockNumber && (await this.genuine(raw))) return provider._wrapTransactionReceipt(raw, provider._network);
    return null;
  }
  private async genuine(raw: { blockNumber: string; blockHash: string }): Promise<boolean> {
    const { provider } = this.d; if (provider.endpoints.length === 1) return true;
    for (let k = 0; ; k++) {
      const hashes = (await provider.askEach("eth_getBlockByNumber", [raw.blockNumber, false])).map((b) => b.hash), same = hashes.filter((h) => h === raw.blockHash).length;
      if (hashes.length > 1 || k === 8) { if (same * 2 > hashes.length) return true; logger.error({ block: raw.blockNumber, hash: raw.blockHash }, "receipt dintr-un bloc pe care celelalte servere nu îl au"); return false; }
      await sleep(400); // ceilalti nu au ajuns inca la acest bloc
    }
  }

  private async confirm(o: Opportunity, row: TransactionRow, asset: string, usd: number, eth: number, recipient: string, sendError: string | null, fees: Fees) {
    const { d } = this, until = Date.now() + (sendError ? 15 : d.settings().txDeadlineSeconds + 30) * 1_000; let receipt: TransactionReceipt | null = null;
    for (let n = 1; !receipt && Date.now() < until; n++) { receipt = await this.receipt(row.hash, n % 8 === 0); if (!receipt) await sleep(250); }
    receipt ??= await this.receipt(row.hash, true);
    if (!receipt) {
      const mined = await d.provider.getTransactionCount(this.wallet!.address, "latest"), known = (await d.provider.askEach("eth_getTransactionByHash", [row.hash])).length > 0;
      row.status = "DROPPED"; row.error = mined > row.nonce ? "nonce folosit de altă tranzacție" : sendError && !known ? `nu a ajuns în rețea: ${sendError}` : "neconfirmată până la termenul-limită"; row.confirmedAt = Date.now(); this.nextNonce = null;
      await d.db.saveTransaction(row); if (mined <= row.nonce && known) await this.cancel(row.nonce, row.mode, fees);
      this.step(o, "Confirmare", false, row.error); await this.finish(o, "FAILED"); d.bus.notify("TRADE_FAILED", "warning", `Tranzacție fără rezultat: ${row.path}`, { hash: row.hash, motiv: row.error }); d.breaker.failure(row.error); return;
    }
    await this.settle(o, row, receipt, asset, usd, eth, recipient);
  }

  /** O tranzactie blocata este inlocuita cu una goala, cu acelasi nonce, ca urmatoarele sa poata trece. Ca sa o inlocuiasca, trebuie sa plateasca mai mult decat ea. */
  private async cancel(nonce: number, mode: Mode, old: Fees) {
    try {
      const price = await this.d.gas.gasPrice(0), more = (v: bigint) => (v * 5n) / 4n + 1n, most = (a: bigint, b: bigint) => (a > b ? a : b), tip = most(price, more(old.maxPriorityFeePerGas));
      await this.broadcast(await this.wallet!.signTransaction({ to: this.wallet!.address, value: 0n, nonce, chainId: this.d.net.chainId, type: 2, gasLimit: 100_000n, maxFeePerGas: most(price * 4n + tip, more(old.maxFeePerGas)), maxPriorityFeePerGas: tip }), mode);
      logger.warn({ nonce }, "tranzacție blocată, înlocuită");
    } catch (e) { logger.error(errorText(e)); }
  }

  /**
   * Banii au ajuns la trezorerie? Dovada este evenimentul Transfer al tokenului din aceeasi tranzactie, impreuna cu soldul trezoreriei inainte si dupa bloc.
   * Daca in acelasi bloc trezoreria a si trimis bani, iesirile se adauga inapoi. O citire care nu merge se repeta: un server ramas in urma nu inseamna bani lipsa.
   */
  private async arrived(r: TransactionReceipt, asset: string, recipient: string, profit: bigint): Promise<boolean> {
    const { provider } = this.d, topic = (a: string) => zeroPadValue(a.toLowerCase(), 32), sum = (logs: readonly { data: string }[]) => logs.reduce((v, l) => v + BigInt(l.data), 0n);
    const received = sum(r.logs.filter((l) => l.address.toLowerCase() === asset.toLowerCase() && l.topics[0] === TRANSFER && l.topics[1] === topic(this.contract!.address) && l.topics[2] === topic(recipient))); if (received < profit) return false;
    const balance = async (block: number) => BigInt(await provider.send("eth_call", [{ to: asset, data: erc20.encodeFunctionData("balanceOf", [recipient]) }, "0x" + block.toString(16)]));
    let short = false; // soldul a fost citit si nu a crescut destul
    for (let k = 1; k <= 4; k++) try {
      const [after, before] = await Promise.all([balance(r.blockNumber), balance(r.blockNumber - 1)]); if (after - before >= profit) return true; short = true;
      return after - before + sum(await provider.send("eth_getLogs", [{ address: asset, blockHash: r.blockHash, topics: [TRANSFER, topic(recipient)] }])) >= profit;
    } catch (e) { logger.warn(`soldul trezoreriei: ${errorText(e)}`); await sleep(400 * k); }
    logger.warn(short ? "soldul trezoreriei nu a crescut cu profitul, iar ieșirile din același bloc nu se pot citi" : "soldul trezoreriei nu a putut fi citit; rămâne dovada din evenimentul Transfer"); return !short;
  }

  /** Rezultatul real: receipt, evenimentul contractului si soldul trezoreriei inainte si dupa bloc. */
  private async settle(o: Opportunity | null, row: TransactionRow, r: TransactionReceipt, asset: string, usd: number, eth: number, recipient: string) {
    const { d } = this, token = Object.values(d.net.tokens).find((t) => t.address.toLowerCase() === asset.toLowerCase())!;
    row.confirmedAt = Date.now(); row.blockNumber = r.blockNumber; row.gasUsed = r.gasUsed; row.gasPrice = r.gasPrice; row.gasUsd = toNumber(r.gasUsed * r.gasPrice, 18) * eth;
    const tip = row.priorityFeeWei ?? 0n; row.priorityFeeUsd = toNumber(r.gasUsed * (tip < r.gasPrice ? tip : r.gasPrice), 18) * eth;
    d.metrics.inc("zyp_gas_usd_total", "Gas plătit, în USD", { mode: row.mode }, row.gasUsd);
    if (r.status !== 1) {
      row.status = "REVERTED"; row.netProfitUsd = -row.gasUsd; row.error = "tranzacția s-a anulat în rețea";
      await d.db.saveTransaction(row);
      if (o) { this.step(o, "Confirmare", false, `anulată în blocul ${r.blockNumber}; s-au pierdut doar gasul consumat și partea lui din ofertă (${dollars(row.gasUsd)})`); await this.finish(o, "FAILED"); }
      d.bus.notify("TRADE_FAILED", "warning", `Tranzacție anulată: ${row.path}`, { hash: row.hash, gas: dollars(row.gasUsd), link: `${d.explorer}/tx/${row.hash}` });
      d.breaker.failure("tranzacție anulată în rețea"); return;
    }
    const e = r.logs.filter((l) => l.address.toLowerCase() === this.contract!.address.toLowerCase()).map((l) => abi.parseLog(l)).find((l) => l?.name === "ArbitrageExecuted");
    const profit: bigint = e?.args.profit ?? 0n; row.status = "SUCCESS"; row.profit = profit; row.loanFee = e?.args.premium ?? 0n; row.balanceVerified = profit > 0n && (await this.arrived(r, asset, recipient, profit));
    row.grossProfitUsd = toNumber(profit + row.loanFee!, token.decimals) * usd; row.netProfitUsd = toNumber(profit, token.decimals) * usd - row.gasUsd;
    await d.db.saveTransaction(row);
    if (o) { this.step(o, "Confirmare", true, `blocul ${r.blockNumber}, profit net realizat ${dollars(row.netProfitUsd)}, sold ${row.balanceVerified ? "verificat" : "NEVERIFICAT"}`); await this.finish(o, "CONFIRMED"); }
    d.metrics.inc("zyp_trades_total", "Tranzacții confirmate", { mode: row.mode, result: "success" });
    d.bus.notify("FLASH_LOAN_REPAID", "info", `Împrumut rambursat către Aave: ${human(toNumber(row.amount, token.decimals), 6, 0)} ${token.symbol}`, { comision: `${human(toNumber(row.loanFee!, token.decimals), 6, 0)} ${token.symbol}`, hash: row.hash });
    d.bus.notify("TRADE_EXECUTED", "info", `Arbitraj executat (${row.mode}): ${row.path}`, { profitNet: dollars(row.netProfitUsd), gas: dollars(row.gasUsd), hash: row.hash, link: row.mode === "LIVE" ? `${d.explorer}/tx/${row.hash}` : undefined });
    if (!row.balanceVerified) { d.breaker.trip(`profitul raportat nu se regăsește în soldul trezoreriei (${row.hash})`); return; }
    d.breaker.success();
  }

  /** Tranzactiile ramase fara rezultat, de exemplu dupa o repornire. Cele declarate pierdute mai sunt cautate o ora, o data pe minut. */
  private lostAt = 0;
  async recover() {
    if (!this.d.db.ok) return; const recipient = this.d.env.TREASURY_ADDRESS ?? this.contractState?.profitRecipient, lost = Date.now() - this.lostAt > 60_000; if (!recipient) return; if (lost) this.lostAt = Date.now();
    for (const t of await this.d.db.pendingTransactions(this.d.env.EXECUTION_MODE === "TEST" ? "TEST" : "LIVE", lost)) {
      if (this.inFlight.has(t.hash)) continue;
      const token = Object.values(this.d.net.tokens).find((x) => x.symbol === t.asset), usd = token ? this.d.oracle.usd(token.address) : null, eth = this.d.oracle.eth;
      if (!token || usd === null || eth === null) continue;
      const row: TransactionRow = { hash: t.hash, opportunityId: t.opportunity_id, mode: t.mode, network: t.network, submittedAt: +t.submitted_at, nonce: t.nonce, status: t.status, asset: t.asset, path: t.path, amount: BigInt(t.amount), loanUsd: t.loan_usd, priorityFeeWei: BigInt(t.priority_fee_wei ?? 0) };
      const r = await this.receipt(t.hash, true);
      if (r) await this.settle(null, row, r, token.address, usd, eth, recipient);
      else if (row.status === "PENDING" && Date.now() - row.submittedAt > 600_000) { row.status = "DROPPED"; row.error = "fără rezultat după repornire"; row.confirmedAt = Date.now(); await this.d.db.saveTransaction(row); }
    }
  }
}

/** Datele erorii din contract, oriunde le-ar pune ethers sau serverul RPC. */
export function revertData(e: unknown): string {
  const m = /0x[0-9a-f]{8,}/i.exec(JSON.stringify((e as any)?.info ?? "") + JSON.stringify((e as any)?.data ?? "") + JSON.stringify((e as any)?.error ?? ""));
  return m?.[0] ?? "";
}
