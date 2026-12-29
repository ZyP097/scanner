// Nucleul masuratorii, folosit si pe piata de acum (masoara.ts), si pe ore trecute (istoric.ts): aceleasi module ale motorului,
// aceeasi socoteala exacta la comision 0 si 0,05%, aceeasi definitie a unei diferente de pret.
import { Interface, zeroPadValue } from "ethers";
import type { NetworkConfig } from "../ZyP-ETH-Arbitrage-PRO/backend/config/network.js";
import { defaultSettings } from "../ZyP-ETH-Arbitrage-PRO/backend/config/settings.js";
import { buildRequest, opportunityId } from "../ZyP-ETH-Arbitrage-PRO/backend/executor/request.js";
import { GasEngine } from "../ZyP-ETH-Arbitrage-PRO/backend/gas-engine/gas.js";
import { Lens } from "../ZyP-ETH-Arbitrage-PRO/backend/profit-engine/lens.js";
import { parseState, stateCalls } from "../ZyP-ETH-Arbitrage-PRO/backend/scanner/pools.js";
import { findRoutes, pathText } from "../ZyP-ETH-Arbitrage-PRO/backend/scanner/routes.js";
import type { Pool, PoolState, Route, RouteEstimate, Token } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/types.js";
import { errorText, fromNumber, median, toNumber } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/util.js";
import { artifact, CALLER, camelotOf, hex, LENDERS, LENS, type Rotation, sleep } from "./comun.js";

export const S = defaultSettings(), AAVE_FEE = 0.0005, MIN_WORTH = Number(process.env.MIN_WORTH ?? 0.001), GAPS_SHOWN = Number(process.env.GAPS_SHOWN ?? 40), PER_GAP = Number(process.env.ROUTES_PER_GAP ?? 2); // sub o miime de dolar nu urmarim
const free = new Interface(artifact("FreeLens").abi), freeCode = artifact("FreeLens").deployedBytecode, proto = new Interface(artifact("ZyPArbitrageFree").abi);
const NAMES = ["Aave", "Morpho", "Balancer V3", "Uniswap V4"], ORDER = (process.env.LENDER_ORDER ?? "3,1").split(",").map(Number); // imprumutatorii incercati la comision 0, in ordine
const adapters = { uniswap: zeroPadValue("0x01", 20), camelot: zeroPadValue("0x02", 20) };

/** Preturile si gasul din momentul blocului. */
export interface Px { usd: Map<string, number>; eth: number; gasWei: bigint; time: number }
export interface Result { gross0: number; gross5: number; amount0: number; amount5: number; fee5: number; gas0: number; gas5: number; units0: number; units5: number; ok0: boolean; ok5: boolean; lender: string; why0: string; why5: string }
/** De la blocul acesta incolo, pana la urmatoarea observatie, situatia este aceasta. est = null: formula nu mai vede nimic. */
export interface Obs { block: number; est: RouteEstimate | null; spot0: number; spot5: number; result: Result | null; failed: boolean }
export interface Span { from: number; to: number; ms: number; blocks: number; open: boolean; startUnknown: boolean; first: Obs; best: Obs; value: number; bestValue: number; later: number[] }
const LATER = [1, 2, 4, 8]; // blocuri dupa aparitie: cat a mai ramas cand ar fi ajuns tranzactia noastra

export const $ = (v: number | null | undefined, d = 4) => (v === null || v === undefined || !Number.isFinite(v) ? "-" : `${v.toFixed(d)} $`), sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
export const pct = (l: number[], p: number) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const net0 = (o: Obs) => (o.result ? o.result.gross0 - o.result.gas0 : -1), net5 = (o: Obs) => (o.result ? o.result.gross5 - o.result.gas5 : -1), before0 = (o: Obs) => (o.result ? o.result.gross0 : -1), before5 = (o: Obs) => (o.result ? o.result.gross5 : -1);
const ids = (s: Span) => s.best.est!.route.legs.map((x) => x.pool.id), thinnest = (s: Span) => Math.min(...s.best.est!.route.legs.map((x) => x.pool.liquidityUsd));

export class Tracker {
  readonly lines = new Map<string, Obs[]>(); readonly states = new Map<string, PoolState>(); private readonly slices = new Map<string, string>(); private readonly units = new Map<string, { free: number; aave: number }>(); private readonly l1 = new Map<number, Promise<bigint>>();
  readonly best0: number[] = []; readonly best5: number[] = []; readonly covers = [0, 0]; est0: RouteEstimate[] = []; est5: RouteEstimate[] = []; changes = 0; quotes = 0; queued = 0; done = 0; gasUsd = 0; lastGwei = 0;
  private readonly work: (() => Promise<void>)[] = []; private active = 0; private readonly assets: Token[]; private readonly lens: Lens; private readonly gas: GasEngine;
  constructor(readonly net: NetworkConfig, readonly pools: Pool[], readonly rpc: Rotation, private readonly parallel = 8) { this.assets = Object.keys(net.loanAssets).map((s) => net.tokens[s]); this.lens = new Lens(rpc as any, net); this.gas = new GasEngine(rpc as any); }

  calls(p: Pool) { return stateCalls(p); }
  private pump() { while (this.active < this.parallel && this.work.length) { const f = this.work.shift()!; this.active++; void f().catch((e) => console.log("  verificare esuata: " + errorText(e))).finally(() => { this.active--; this.done++; this.pump(); }); } }
  get waiting() { return this.active + this.work.length; }
  async settle(ms = 120_000) { const end = Date.now() + ms; while (this.waiting && Date.now() < end) await sleep(100); }
  cap(symbol: string, usd: number) { return Math.min(S.maxLoanUsd / usd, Number(this.net.loanAssets[symbol].maxLoan)); }

  /** Starea noua a unor fonduri la sfarsitul blocului b. */
  digest(b: number, parts: Iterable<[Pool, (string | null)[]]>, px: Px) {
    const changed = new Set<string>(), usdOf = (a: string) => px.usd.get(a) ?? 0;
    for (const [p, part] of parts) { const raw = part.join(); if (this.slices.get(p.id) === raw) continue; this.slices.set(p.id, raw); changed.add(p.id); const s = parseState(p, part); if (s) this.states.set(p.id, s); else this.states.delete(p.id); }
    if (!changed.size) return; this.changes++; this.gasUsd = toNumber(px.gasWei * 900_000n, 18) * px.eth; this.lastGwei = Number(px.gasWei) / 1e9;
    const usd = (a: string) => px.usd.get(a) ?? null; this.est0 = findRoutes(this.pools, this.states, this.assets, 0, 400, usd, S.minPoolLiquidityUsd); this.est5 = findRoutes(this.pools, this.states, this.assets, AAVE_FEE, 400, usd, S.minPoolLiquidityUsd);
    const worth = (e: RouteEstimate) => e.netAfterLoanFee * usdOf(e.route.asset.address), five = new Map(this.est5.map((e) => [e.route.id, e])), groups = new Map<string, RouteEstimate[]>();
    const top0 = Math.max(0, ...this.est0.map(worth)), top5 = Math.max(0, ...this.est5.map(worth)); this.best0.push(top0); this.best5.push(top5); if (top0 > this.gasUsd) this.covers[0]++; if (top5 > this.gasUsd) this.covers[1]++;
    const depth = new Map(this.pools.map((p) => { const s = this.states.get(p.id); return [p.id, s ? Math.max(s.x * usdOf(p.token0.address), s.y * usdOf(p.token1.address)) : 0] as const; })), key = (r: RouteEstimate) => r.route.legs.map((l) => l.pool.id).sort().join();
    for (const e of this.est0) { // aceeasi diferenta apare pe multe trasee: o recunoastem dupa fondul cel mai subtire, cel al carui pret il inchide arbitrajul
      if (worth(e) <= MIN_WORTH) continue;
      const thin = e.route.legs.map((l) => l.pool.id).sort((x, y) => depth.get(x)! - depth.get(y)!)[0], g = groups.get(thin) ?? []; groups.set(thin, g);
      if (!g.length || (g.length < PER_GAP && worth(e) > 0.8 * worth(g[0]) && key(e) !== key(g[0]))) g.push(e);
    }
    for (const [id, l] of this.lines) if (!groups.has(id) && l[l.length - 1].est) l.push({ block: b, est: null, spot0: 0, spot5: 0, result: null, failed: false });
    for (const [id, g] of groups) {
      const l = this.lines.get(id) ?? []; this.lines.set(id, l); const before = l[l.length - 1];
      if (before?.est && before.est.route.id === g[0].route.id && !g[0].route.legs.some((x) => changed.has(x.pool.id))) continue; // nimic nou pentru aceasta diferenta
      const o: Obs = { block: b, est: g[0], spot0: worth(g[0]), spot5: Math.max(0, five.has(g[0].route.id) ? worth(five.get(g[0].route.id)!) : 0), result: null, failed: false }; l.push(o); this.queued++;
      this.work.push(async () => {
        try {
          const all = await Promise.all(g.map(async (e) => ({ e, r: await this.verify(e, five.get(e.route.id)?.optimalAmount ?? 0, b, px) }))), good = all.filter((x) => x.r).sort((x, y) => y.r!.gross0 - y.r!.gas0 - (x.r!.gross0 - x.r!.gas0));
          if (!good[0]) return; o.est = good[0].e; o.result = good[0].r; const w = good.reduce((x, y) => (y.r!.gross5 - y.r!.gas5 > x.r!.gross5 - x.r!.gas5 ? y : x)).r!;
          if (w !== o.result) o.result = { ...o.result!, gross5: w.gross5, gas5: w.gas5, amount5: w.amount5, fee5: w.fee5, ok5: w.ok5, why5: w.why5, units5: w.units5 };
        } catch (e) { o.failed = true; throw e; }
      });
    }
    this.pump();
  }

  /** Rezultatul exact la blocul b: aceleasi schimburi reale, o data fara comision si o data cu comisionul Aave. */
  private async verify(e: RouteEstimate, x5: number, b: number, px: Px): Promise<Result | null> {
    const { route } = e, a = route.asset, usd = px.usd.get(a.address) ?? 0, max = this.cap(a.symbol, usd), block = hex(b), net = this.net;
    const sizes = [...new Set([...[0.2, 0.4, 0.6, 0.8, 1, 1.25].map((k) => e.optimalAmount * k), ...(x5 > 0 ? [0.5, 0.75, 1, 1.25].map((k) => x5 * k) : [])].map((v) => fromNumber(Math.min(max, v), a.decimals)))].filter((v) => v > 0n);
    if (!sizes.length) return null;
    const q = await this.lens.quote(sizes.map((amount) => ({ route, amount })), block); this.quotes += sizes.length;
    let i0 = -1, i5 = -1, n0 = 0n, n5 = 0n;
    q.forEach((r, i) => { if (!r.ok) return; const g = r.outs[r.outs.length - 1] - sizes[i], h = g - r.premium; if (i0 < 0 || g > n0) { i0 = i; n0 = g; } if (i5 < 0 || h > n5) { i5 = i; n5 = h; } });
    if (i0 < 0) return null;
    const D = (v: bigint) => (v < 0n ? -toNumber(-v, a.decimals) : toNumber(v, a.decimals)) * usd, out: Result = { gross0: D(n0), gross5: D(n5), amount0: toNumber(sizes[i0], a.decimals) * usd, amount5: toNumber(sizes[i5], a.decimals) * usd, fee5: D(q[i5].premium), gas0: 0, gas5: 0, units0: 0, units5: 0, ok0: false, ok5: false, lender: "", why0: "", why5: "" };
    const sig = route.legs.map((l) => l.pool.dex + (l.pool.feeTier ?? "")).join("+"), deadline = px.time + 240, limits = { maxSlippageBps: S.maxSlippageBps, maxPriceDeviationBps: net.limits.maxPriceDeviationBps }, known = this.units.get(sig) ?? { free: 0, aave: 0 };
    const l1 = (data: string) => { const k = data.length >> 8; if (!this.l1.has(k)) this.l1.set(k, this.gas.l1Units(LENS, data)); return this.l1.get(k)!; }, total = async (data: string, exec: bigint) => Number(exec + GasEngine.intrinsic(data) + (await l1(data))), usdGas = (u: number) => toNumber(BigInt(Math.round(u)) * px.gasWei, 18) * px.eth;
    const request = (i: number) => buildRequest({ id: opportunityId(route, sizes[i], b), route, amount: sizes[i], outs: q[i].outs, minProfit: 1n, deadline, slippageBps: S.maxSlippageBps, adapters });
    const near = (v: bigint) => v > 0n && D(v) > 0.3 * usdGas(900_000); // sub atat nu are cum sa acopere gasul: nu mai cerem si contractul intreg
    if (near(n0)) for (const lender of ORDER) { // contractul intreg (prototipul), cu imprumut fara comision
      const r = { ...request(i0), lender }, tokens = Object.values(net.tokens).map((t) => ({ token: t.address, feed: t.feed, heartbeat: t.heartbeat })), c = camelotOf(net);
      const network = { addressesProvider: net.aave.addressesProvider, sequencerFeed: net.chainlink.sequencerUptimeFeed, uniswapRouter: net.uniswapV3.router, camelotV4Router: c[0], camelotV3Router: c[1], camelotV2Router: c[2], morpho: LENDERS.morpho, balancerV3: LENDERS.balancerV3, uniswapV4: LENDERS.uniswapV4 };
      const raw = await this.rpc.callWithOverride({ from: CALLER, to: LENS, data: free.encodeFunctionData("simulate", [network, tokens, { ...limits, minProfit: 1n }, r]), gas: "0x2faf080" }, block, { [LENS]: { code: freeCode } }), x = free.decodeFunctionResult("simulate", raw)[0];
      out.ok0 = x.ok; out.lender = NAMES[lender];
      if (x.ok) { out.units0 = await total(proto.encodeFunctionData("execute", [r]), x.gasUsed as bigint); known.free = out.units0; this.units.set(sig, known); out.why0 = x.profit === n0 ? "" : `profitul difera de cotatie cu ${D((x.profit as bigint) - n0)} $`; break; }
      try { const e2 = proto.parseError(x.reason); out.why0 = e2 ? `${e2.name}(${e2.args.map(String).join(",").slice(0, 60)})` : String(x.reason).slice(0, 10); } catch { out.why0 = String(x.reason).slice(0, 10); }
      if (/PriceDeviation|Slippage|InsufficientProfit|ProfitMismatch|Deadline/.test(out.why0)) break; // refuzul nu tine de imprumutator
    }
    if (near(n5)) { const r = request(i5), x = await this.lens.simulate(route, r, limits, block); out.ok5 = x.ok; out.why5 = x.reason ?? ""; if (x.ok) { out.units5 = await total(this.lens.contract.encodeFunctionData("execute", [r]), x.gasUsed); known.aave = out.units5; this.units.set(sig, known); } }
    const guess = Number(q[i0].gasUsed) + 260_000; // ca in tabelul motorului, cand contractul intreg nu a ajuns la capat
    out.units0 ||= known.free || guess; out.units5 ||= known.aave || (known.free ? known.free : guess); out.gas0 = usdGas(out.units0); out.gas5 = usdGas(out.units5);
    return out;
  }

  // ---------- socoteala ----------
  spans(value: (o: Obs) => number, first: number, last: number, clock: (b: number) => number): Span[] {
    const out: Span[] = [];
    for (const l of this.lines.values()) for (let i = 0; i < l.length; i++) {
      if (value(l[i]) <= 0) continue; let j = i; while (j + 1 < l.length && value(l[j + 1]) > 0) j++;
      const list = l.slice(i, j + 1), close = l[j + 1]?.block ?? last, best = list.reduce((x, y) => (value(y) > value(x) ? y : x)), from = l[i].block;
      out.push({ from, to: close, blocks: close - from, ms: clock(close) - clock(from), open: !l[j + 1], startUnknown: from <= first + 1, first: l[i], best, value: value(l[i]), bestValue: value(best), later: LATER.map((k) => (from + k < close || (!l[j + 1] && from + k <= last) ? value(list.filter((o) => o.block <= from + k).pop()!) : 0)) }); i = j;
    }
    return out.sort((a, b) => a.from - b.from);
  }
  /** Doua diferente deschise in acelasi timp pot folosi acelasi fond; le numaram o singura data, pe cea mai valoroasa. */
  static independent(l: Span[]) { const chosen: Span[] = []; for (const s of [...l].sort((a, b) => b.value - a.value)) if (!chosen.some((c) => c.from < s.to && s.from < c.to && ids(c).some((p) => ids(s).includes(p)))) chosen.push(s); return chosen; }

  static describe(name: string, l: Span[]) {
    const v = l.map((s) => s.value), m = l.map((s) => s.bestValue), long = l.filter((s) => s.ms >= 1_000), ind = Tracker.independent(l), liquid = l.filter((s) => thinnest(s) >= S.minPoolLiquidityUsd);
    console.log(`${name}: ${l.length} diferente | la aparitie: total ${$(sum(v))}, mediana ${$(median(v))}, maxim ${$(v.length ? Math.max(...v) : null)} | la varf: total ${$(sum(m))}, mediana ${$(median(m))} | peste ${S.minNetProfitUsd} $ (minimul motorului): ${v.filter((x) => x >= S.minNetProfitUsd).length} | cel putin 1 s: ${long.length}, total la aparitie ${$(sum(long.map((s) => s.value)))} | ramase dupa ${LATER.join("/")} blocuri: ${LATER.map((_, k) => l.filter((s) => s.later[k] > 0).length).join("/")}, total ${LATER.map((_, k) => $(sum(l.map((s) => s.later[k])))).join(" / ")} | durata mediana ${median(l.map((s) => s.ms))?.toFixed(0) ?? "-"} ms, ${median(l.map((s) => s.blocks)) ?? "-"} blocuri; p90 ${pct(l.map((s) => s.ms), 0.9)?.toFixed(0) ?? "-"} ms | fara suprapuneri: ${ind.length}, total ${$(sum(ind.map((s) => s.value)))}, cel putin 1 s ${ind.filter((s) => s.ms >= 1_000).length} | prin fonduri de peste ${S.minPoolLiquidityUsd} $: ${liquid.length}, cel putin 1 s ${liquid.filter((s) => s.ms >= 1_000).length} | deschise la inceput ${l.filter((s) => s.startUnknown).length}, la sfarsit ${l.filter((s) => s.open).length}`);
  }
  report(label: string, first: number, last: number, clock: (b: number) => number) {
    const obs = [...this.lines.values()].flat(), A = this.spans(before0, first, last, clock), A5 = this.spans(before5, first, last, clock), P0 = this.spans(net0, first, last, clock), P5 = this.spans(net5, first, last, clock), minutes = (clock(last) - clock(first)) / 60_000;
    console.log(`\n=== REZULTATE ${label}: blocurile ${first}-${last}, ${minutes.toFixed(1)} minute, ${this.changes} stari diferite ===`);
    console.log(`gas ${this.lastGwei.toFixed(5)} gwei, gas obisnuit ${$(this.gasUsd)}; observatii ${obs.filter((o) => o.est).length}, verificate exact ${obs.filter((o) => o.result).length}, fara cotatie ${obs.filter((o) => o.est && !o.result && !o.failed).length}, esuate ${obs.filter((o) => o.failed).length}; cotatii reale ${this.quotes}`);
    console.log(`cel mai bun traseu al fiecarei stari, dupa formula, inainte de gas: comision 0: mediana ${$(median(this.best0))}, p90 ${$(pct(this.best0, 0.9))}, p99 ${$(pct(this.best0, 0.99))}, maxim ${$(Math.max(...this.best0))}; comision 0,05%: mediana ${$(median(this.best5))}, p90 ${$(pct(this.best5, 0.9))}, p99 ${$(pct(this.best5, 0.99))}, maxim ${$(Math.max(...this.best5))}; stari in care acopera gasul obisnuit: ${this.covers[0]} / ${this.covers[1]} din ${this.changes}`);
    Tracker.describe("A0. pozitive dupa taxele DEX, inainte de gas, comision 0", A); Tracker.describe("A5. pozitive dupa taxele DEX si 0,05%, inainte de gas", A5); Tracker.describe("B0. NET POZITIVE dupa gas, comision 0", P0); Tracker.describe("B5. NET POZITIVE dupa gas, comision 0,05%", P5);
    const text = (s: Span, k: 0 | 5) => { const o = s.best, r = o.result!, f = s.first.result!; return `  bloc ${s.from} | ${s.ms.toFixed(0)} ms, ${s.blocks} blocuri${s.open ? "+ (inca deschisa)" : ""}${s.startUnknown ? " (deja deschisa)" : ""} | net la aparitie: fara comision ${$(f.gross0 - f.gas0)}, cu 0,05% ${$(f.gross5 - f.gas5)} | la varf ${$(r.gross0 - r.gas0)} / ${$(r.gross5 - r.gas5)} | suma ${(k ? r.amount5 : r.amount0).toFixed(0)} $ | gas ${$(k ? r.gas5 : r.gas0)} (${k ? r.units5 : r.units0}) | ${k ? `Aave ${$(r.fee5)}` : r.lender}${(k ? r.ok5 || !r.why5 : r.ok0 || !r.why0) ? "" : ` REFUZAT ${k ? r.why5 : r.why0}`} | ${o.est!.route.asset.symbol} | lichiditate minima ${thinnest(s).toFixed(0)} $ | ${pathText(o.est!.route)}`; };
    console.log(`Cele net pozitive la comision 0 (cele mai valoroase ${GAPS_SHOWN}):`); for (const s of [...P0].sort((a, b) => b.bestValue - a.bestValue).slice(0, GAPS_SHOWN)) console.log(text(s, 0));
    console.log(`Cele net pozitive la comision 0,05%:`); for (const s of [...P5].sort((a, b) => b.bestValue - a.bestValue).slice(0, GAPS_SHOWN)) console.log(text(s, 5));
    const under = A.filter((s) => net0(s.best) <= 0); console.log(`Pozitive dupa taxele DEX dar care nu acopera gasul, comision 0 (primele 12 din ${under.length}):`); for (const s of under.sort((a, b) => net0(b.best) - net0(a.best)).slice(0, 12)) console.log(text(s, 0));
    const cut = [0, 250, 500, 1_000, 2_000, 5_000, 30_000, Infinity], hist = (l: Span[]) => cut.slice(0, -1).map((c, i) => `${c}-${cut[i + 1]} ms: ${l.filter((s) => s.ms >= c && s.ms < cut[i + 1]).length}`).join(", ");
    console.log(`durata, net pozitive la 0: ${hist(P0)}\ndurata, net pozitive la 0,05%: ${hist(P5)}`);
    const kinds = new Map<string, number>(); for (const s of P0) { const k = `${s.best.est!.route.legs.length} schimburi, ${[...new Set(s.best.est!.route.legs.map((l) => l.pool.dex))].sort().join("+")}`; kinds.set(k, (kinds.get(k) ?? 0) + 1); } console.log("trasee net pozitive la 0: " + ([...kinds].map(([k, v]) => `${k}: ${v}`).join("; ") || "-"));
    console.log("gas pe traseu, unitati (fara comision / Aave): " + ([...this.units].map(([k, v]) => `${k} ${v.free || "-"}/${v.aave || "-"}`).join("; ") || "-"));
    const refused = new Map<string, number>(); for (const o of obs) if (o.result && o.result.gross0 > 0 && !o.result.ok0 && o.result.why0) { const k = o.result.why0.split("(")[0] || "?"; refused.set(k, (refused.get(k) ?? 0) + 1); } console.log("observatii pozitive refuzate de contractul prototip: " + ([...refused].map(([k, v]) => `${k} ${v}`).join(", ") || "niciuna"));
    const ratio = obs.filter((o) => o.result && o.spot0 > 0).map((o) => o.result!.gross0 / o.spot0); console.log(`exact / formula, dupa taxele DEX: mediana ${median(ratio)?.toFixed(3)}, p10 ${pct(ratio, 0.1)?.toFixed(3)}, p90 ${pct(ratio, 0.9)?.toFixed(3)} (${ratio.length} observatii)`);
    return { A, A5, P0, P5, minutes };
  }
}
