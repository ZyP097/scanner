import { AbiCoder, Interface, zeroPadValue } from "ethers";
import { loadArtifact, type NetworkConfig } from "../config/network.js";
import type { FailoverProvider } from "../rpc/client.js";
import type { Leg, Route } from "../shared/types.js";

const LENS = "0x51b51b51b51b51b51b51b51b51b51b51b51b51b5"; // adresa imaginara: codul exista doar in timpul apelului
const CALLER = "0x7d3a1c5e92b04f68d1e7a3c4b5f60829d4e1c7a6";
const coder = AbiCoder.defaultAbiCoder();
const VERSION = { CAMELOT_V2: 2, CAMELOT_V3: 3, CAMELOT_V4: 4 } as const;
export const legData = (l: Leg) => (l.pool.dex === "UNISWAP_V3" ? coder.encode(["uint24"], [l.pool.feeTier]) : coder.encode(["uint8"], [VERSION[l.pool.dex]]));

export interface ExactQuote { ok: boolean; premium: bigint; gasUsed: bigint; outs: bigint[]; reason: string | null }
export interface SimulatedExecution { ok: boolean; profit: bigint; gasUsed: bigint; reason: string | null }
export interface StepRequest { adapter: string; tokenIn: string; tokenOut: string; quotedOut: bigint; minOut: bigint; data: string }
/** Intre ce limite trebuie sa fie pretul unui fond ca tranzactia sa mai aiba rost (contracts/interfaces/IPoolPrice.sol). */
export interface GuardRequest { pool: string; kind: 0 | 1 | 2; min: bigint; max: bigint }
export interface ExecuteRequest { opportunityId: string; asset: string; amount: bigint; minProfit: bigint; deadline: number; steps: StepRequest[]; guards: GuardRequest[] }

/** Ruleaza contractele proiectului pe starea reala a retelei, fara deployment (vezi contracts/lens/SimulationLens.sol). */
export class Lens {
  private readonly abi: Interface;
  private readonly code: string;
  readonly contract: Interface; // interfata contractului principal, pentru citirea erorilor
  private readonly errors: Interface[];

  constructor(private readonly provider: FailoverProvider, private readonly net: NetworkConfig) {
    const lens = loadArtifact("SimulationLens");
    this.abi = new Interface(lens.abi); this.code = lens.deployedBytecode;
    this.contract = new Interface(loadArtifact("ZyPArbitrage").abi);
    this.errors = [this.contract, new Interface(loadArtifact("UniswapAdapter").abi), new Interface(loadArtifact("CamelotAdapter").abi), this.abi, new Interface(["error Error(string)", "error Panic(uint256)"])];
  }

  private get network() {
    const n = this.net;
    return { addressesProvider: n.aave.addressesProvider, sequencerFeed: n.chainlink.sequencerUptimeFeed, uniswapRouter: n.uniswapV3.router, camelotV4Router: n.camelot.v4.router, camelotV3Router: n.camelot.v3.router, camelotV2Router: n.camelot.v2.router };
  }
  private async call(name: "quote" | "simulate", args: unknown[], block: string) {
    const raw = await this.provider.callWithOverride({ from: CALLER, to: LENS, data: this.abi.encodeFunctionData(name, args), gas: "0x2faf080" }, block, { [LENS]: { code: this.code } });
    return this.abi.decodeFunctionResult(name, raw)[0];
  }

  /** Cotatii exacte, cu schimburile reale, pentru mai multe trasee si marimi. */
  async quote(items: { route: Route; amount: bigint }[], block = "latest"): Promise<ExactQuote[]> {
    const parts: (typeof items)[] = [];
    for (let i = 0; i < items.length; i += 10) parts.push(items.slice(i, i + 10));
    const hops = (r: Route) => r.legs.map((l) => ({ dex: l.pool.dex === "UNISWAP_V3" ? 0 : 1, tokenIn: l.tokenIn.address, tokenOut: l.tokenOut.address, data: legData(l) }));
    const results = await Promise.all(parts.map((p) => this.call("quote", [this.network, p.map((x) => hops(x.route)), p.map((x) => x.route.asset.address), p.map((x) => x.amount)], block)));
    return results.flatMap((r: any) => [...r]).map((q: any) => ({ ok: q.ok, premium: q.premium, gasUsed: q.gasUsed, outs: [...q.outs], reason: q.ok ? null : this.explain(q.reason) }));
  }

  /** Cererea completa prin contractul principal, cu toate verificarile lui: oracol, slippage, limite, rambursare, profit minim. */
  async simulate(route: Route, request: ExecuteRequest, limits: { maxSlippageBps: number; maxPriceDeviationBps: number }, block = "latest"): Promise<SimulatedExecution> {
    const tokens = Object.values(this.net.tokens).map((t) => ({ token: t.address, feed: t.feed, heartbeat: t.heartbeat }));
    const steps = request.steps.map((s, i) => ({ ...s, adapter: zeroPadValue(route.legs[i].pool.dex === "UNISWAP_V3" ? "0x01" : "0x02", 20) }));
    const e = await this.call("simulate", [this.network, tokens, { ...limits, minProfit: request.minProfit }, { ...request, steps }], block);
    return { ok: e.ok, profit: e.profit, gasUsed: e.gasUsed, reason: e.ok ? null : this.explain(e.reason) };
  }

  /** Numele erorii din contract, cu valorile ei. */
  explain(data: string): string {
    if (!data || data === "0x") return "tranzacție anulată fără motiv";
    for (const i of this.errors) {
      try { const e = i.parseError(data); if (e) return e.name === "Error" ? String(e.args[0]) : `${e.name}(${e.args.map(String).join(", ")})`; } catch { /* nu este din acest contract */ }
    }
    return `eroare necunoscută ${data.slice(0, 10)}`;
  }
}
