// Sarcina 2: piata reala, bloc cu bloc, cu modulele motorului. Pentru fiecare diferenta de pret: rezultatul exact (lens) cu comision
// de imprumut 0 si 0,05%, gasul contractului intreg, suma, traseul si cat a ramas deschisa. Numai citire.
import { Interface, zeroPadValue } from "ethers";
import { loadNetwork } from "../ZyP-ETH-Arbitrage-PRO/backend/config/network.js";
import { defaultSettings } from "../ZyP-ETH-Arbitrage-PRO/backend/config/settings.js";
import { buildRequest, opportunityId } from "../ZyP-ETH-Arbitrage-PRO/backend/executor/request.js";
import { GasEngine } from "../ZyP-ETH-Arbitrage-PRO/backend/gas-engine/gas.js";
import { Oracle } from "../ZyP-ETH-Arbitrage-PRO/backend/price-engine/oracle.js";
import { Lens } from "../ZyP-ETH-Arbitrage-PRO/backend/profit-engine/lens.js";
import { HeadStream } from "../ZyP-ETH-Arbitrage-PRO/backend/rpc/heads.js";
import { Multicall } from "../ZyP-ETH-Arbitrage-PRO/backend/rpc/multicall.js";
import { discoverPools, parseState, refreshLiquidity, stateCalls } from "../ZyP-ETH-Arbitrage-PRO/backend/scanner/pools.js";
import { findRoutes, pathText } from "../ZyP-ETH-Arbitrage-PRO/backend/scanner/routes.js";
import type { PoolState, Route, RouteEstimate } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/types.js";
import { errorText, fromNumber, median, toNumber } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/util.js";
import { artifact, CALLER, camelotOf, hex, LENDERS, LENS, Rotation, sleep, WS_URL } from "./comun.js";

const MINUTES = Number(process.env.MINUTES ?? 25), LABEL = process.env.LABEL ?? "", GAPS_SHOWN = Number(process.env.GAPS_SHOWN ?? 60), AAVE_FEE = 0.0005, MIN_WORTH = Number(process.env.MIN_WORTH ?? 0.001); // sub o miime de dolar nu urmarim
const net = loadNetwork(), S = defaultSettings(), rpc = new Rotation(), multicall = new Multicall(rpc as any, net.multicall3), oracle = new Oracle(net, multicall), lens = new Lens(rpc as any, net), gas = new GasEngine(rpc as any);
const free = new Interface(artifact("FreeLens").abi), freeCode = artifact("FreeLens").deployedBytecode, proto = new Interface(artifact("ZyPArbitrageFree").abi);
const NAMES = ["Aave", "Morpho", "Balancer V3", "Uniswap V4"], ORDER = (process.env.LENDER_ORDER ?? "3,1").split(",").map(Number); // imprumutatorii incercati la comision 0, in ordine
const adapters = { uniswap: zeroPadValue("0x01", 20), camelot: zeroPadValue("0x02", 20) }, usdOf = (a: string) => oracle.usd(a) ?? 0;

await oracle.refresh();
const pools = await discoverPools(net, multicall, oracle, 300), calls = pools.map(stateCalls), flat = calls.flat(), assets = Object.keys(net.loanAssets).map((s) => net.tokens[s]);
console.log(`\n=== MASURATOAREA ${LABEL} ${new Date().toISOString()}: ${pools.length} fonduri, ${MINUTES} minute, ETH ${oracle.eth} $ ===`);

// ---------- citirea fiecarui bloc ----------
interface Block { results: (string | null)[] | null }
const inbox = new Map<number, Block>(), arrival = new Map<number, number>();
let head = 0, first = 0, next = 0, missing = 0, skipped = 0, stop = false, lastHeadAt = Date.now(), viaPoll = 0;
async function fetchBlock(b: number) { try { inbox.set(b, { results: (await multicall.read(flat, b)).results }); } catch { inbox.set(b, { results: null }); } }
function onHead(n: number) {
  if (stop || n <= head) return; const now = Date.now(); lastHeadAt = now;
  if (!head) { head = n - 1; first = next = n; }
  if (n - head > 400) { skipped += n - head - 1; for (let b = head + 1; b < n; b++) { arrival.set(b, now); inbox.set(b, { results: null }); } head = n - 1; }
  for (let b = head + 1; b <= n; b++) { arrival.set(b, now); void fetchBlock(b); } head = n;
}
const heads = new HeadStream(WS_URL, onHead); heads.start();

// ---------- diferentele de pret ----------
interface Result { gross0: number; gross5: number; amount0: number; amount5: number; fee5: number; gas0: number; gas5: number; units0: number; units5: number; ok0: boolean; ok5: boolean; lender: string; why0: string; why5: string }
/** O observatie: de la blocul acesta incolo, pana la urmatoarea, situatia este aceasta. est = null: formula nu mai vede nimic. */
interface Obs { block: number; est: RouteEstimate | null; spot0: number; spot5: number; result: Result | null; failed: boolean }
const lines = new Map<string, Obs[]>(), units = new Map<string, { free: number; aave: number }>(), states = new Map<string, PoolState>(), slices = new Map<string, string>(), reused = new Map<string, Result | null>();
let changes = 0, processed = 0, lastBlock = 0, quotes = 0, queued = 0, done = 0, est0: RouteEstimate[] = [], est5: RouteEstimate[] = [], gasUsdTypical = 0.03, spotPositive0 = 0, spotPositive5 = 0; const best0: number[] = [], best5: number[] = [];
const cap = (symbol: string, usd: number) => Math.min(S.maxLoanUsd / usd, Number(net.loanAssets[symbol].maxLoan)), depth = (id: string) => { const p = pools.find((x) => x.id === id)!, s = states.get(id); return s ? Math.max(s.x * usdOf(p.token0.address), s.y * usdOf(p.token1.address)) : 0; };
const signature = (r: Route) => r.legs.map((l) => l.pool.dex + (l.pool.feeTier ?? "")).join("+");

const work: (() => Promise<void>)[] = []; let active = 0;
function pump() { while (active < 8 && work.length) { const f = work.shift()!; active++; void f().catch((e) => { console.log("  verificare esuata: " + errorText(e)); }).finally(() => { active--; done++; pump(); }); } }

/** Rezultatul exact la blocul b: aceleasi schimburi reale, o data fara comision si o data cu comisionul Aave. */
async function verify(e: RouteEstimate, x5: number, b: number): Promise<Result | null> {
  const { route } = e, a = route.asset, usd = usdOf(a.address), eth = oracle.eth ?? 0, max = cap(a.symbol, usd), block = hex(b);
  const sizes = [...new Set([...[0.2, 0.4, 0.6, 0.8, 1, 1.25].map((k) => e.optimalAmount * k), ...(x5 > 0 ? [0.5, 0.75, 1, 1.25].map((k) => x5 * k) : [])].map((v) => fromNumber(Math.min(max, v), a.decimals)))].filter((v) => v > 0n);
  if (!sizes.length) return null;
  const q = await lens.quote(sizes.map((amount) => ({ route, amount })), block); quotes += sizes.length;
  let i0 = -1, i5 = -1, n0 = 0n, n5 = 0n;
  q.forEach((r, i) => { if (!r.ok) return; const g = r.outs[r.outs.length - 1] - sizes[i], h = g - r.premium; if (i0 < 0 || g > n0) { i0 = i; n0 = g; } if (i5 < 0 || h > n5) { i5 = i; n5 = h; } });
  if (i0 < 0) return null;
  const D = (v: bigint) => (v < 0n ? -toNumber(-v, a.decimals) : toNumber(v, a.decimals)) * usd, out: Result = { gross0: D(n0), gross5: D(n5), amount0: toNumber(sizes[i0], a.decimals) * usd, amount5: toNumber(sizes[i5], a.decimals) * usd, fee5: D(q[i5].premium), gas0: 0, gas5: 0, units0: 0, units5: 0, ok0: false, ok5: false, lender: "", why0: "", why5: "" };
  const price = await gas.gasPrice(), sig = signature(route), deadline = Math.max(gas.blockTime, Math.floor(Date.now() / 1000)) + 120, limits = { maxSlippageBps: S.maxSlippageBps, maxPriceDeviationBps: net.limits.maxPriceDeviationBps };
  const usdGas = (u: number) => toNumber(BigInt(Math.round(u)) * price, 18) * eth, known = units.get(sig) ?? { free: 0, aave: 0 };
  const request = (i: number) => buildRequest({ id: opportunityId(route, sizes[i], b), route, amount: sizes[i], outs: q[i].outs, minProfit: 1n, deadline, slippageBps: S.maxSlippageBps, adapters });
  if (n0 > 0n) for (const lender of ORDER) { // contractul intreg, cu imprumut fara comision
    const r = { ...request(i0), lender }, tokens = Object.values(net.tokens).map((t) => ({ token: t.address, feed: t.feed, heartbeat: t.heartbeat }));
    const network = { addressesProvider: net.aave.addressesProvider, sequencerFeed: net.chainlink.sequencerUptimeFeed, uniswapRouter: net.uniswapV3.router, camelotV4Router: camelotOf(net)[0], camelotV3Router: camelotOf(net)[1], camelotV2Router: camelotOf(net)[2], morpho: LENDERS.morpho, balancerV3: LENDERS.balancerV3, uniswapV4: LENDERS.uniswapV4 };
    const raw = await rpc.callWithOverride({ from: CALLER, to: LENS, data: free.encodeFunctionData("simulate", [network, tokens, { ...limits, minProfit: 1n }, r]), gas: "0x2faf080" }, block, { [LENS]: { code: freeCode } }), x = free.decodeFunctionResult("simulate", raw)[0];
    out.ok0 = x.ok; out.lender = NAMES[lender];
    if (x.ok) { const g = await gas.estimate(LENS, proto.encodeFunctionData("execute", [r]), x.gasUsed as bigint); out.units0 = Number(g.units); known.free = out.units0; units.set(sig, known); out.why0 = ""; if (x.profit !== n0) out.why0 = `profitul difera de cotatie cu ${D((x.profit as bigint) - n0)} $`; break; }
    try { const e2 = proto.parseError(x.reason); out.why0 = e2 ? `${e2.name}(${e2.args.map(String).join(",").slice(0, 60)})` : String(x.reason).slice(0, 10); } catch { out.why0 = String(x.reason).slice(0, 10); }
    if (/PriceDeviation|Slippage|InsufficientProfit|ProfitMismatch/.test(out.why0)) break; // refuzul nu tine de imprumutator
  }
  if (n5 > 0n) { const r = request(i5), x = await lens.simulate(route, r, limits, block); out.ok5 = x.ok; out.why5 = x.reason ?? ""; if (x.ok) { const g = await gas.estimate(LENS, lens.contract.encodeFunctionData("execute", [r]), x.gasUsed); out.units5 = Number(g.units); known.aave = out.units5; units.set(sig, known); } }
  const guess = Number(q[i0].gasUsed) + 260_000; // ca in tabelul motorului, cand contractul intreg nu a ajuns la capat
  out.units0 ||= known.free || guess; out.units5 ||= known.aave || (known.free ? known.free : guess); out.gas0 = usdGas(out.units0); out.gas5 = usdGas(out.units5);
  return out;
}

function digest(b: number, results: (string | null)[] | null) {
  processed++; lastBlock = b; if (!results) { missing++; return; }
  const changed = new Set<string>(); let i = 0;
  pools.forEach((p, k) => { const part = results.slice(i, (i += calls[k].length)), raw = part.join(); if (slices.get(p.id) === raw) return; slices.set(p.id, raw); changed.add(p.id); const s = parseState(p, part); if (s) states.set(p.id, s); else states.delete(p.id); });
  if (!changed.size) return; changes++;
  const usd = (a: string) => oracle.usd(a);
  est0 = findRoutes(pools, states, assets, 0, 400, usd, S.minPoolLiquidityUsd); est5 = findRoutes(pools, states, assets, AAVE_FEE, 400, usd, S.minPoolLiquidityUsd);
  const worth = (e: RouteEstimate) => e.netAfterLoanFee * usdOf(e.route.asset.address), five = new Map(est5.map((e) => [e.route.id, e])), groups = new Map<string, RouteEstimate[]>();
  if (est0.some((e) => worth(e) > 0)) spotPositive0++; if (est5.some((e) => worth(e) > 0)) spotPositive5++;
  best0.push(Math.max(0, ...est0.map(worth))); best5.push(Math.max(0, ...est5.map(worth)));
  for (const e of est0) { // aceeasi diferenta apare pe multe trasee: o recunoastem dupa fondul cel mai subtire, cel al carui pret il inchide arbitrajul
    if (worth(e) <= MIN_WORTH) continue;
    const thin = e.route.legs.map((l) => l.pool.id).sort((x, y) => depth(x) - depth(y))[0], g = groups.get(thin) ?? []; groups.set(thin, g);
    const key = (r: RouteEstimate) => r.route.legs.map((l) => l.pool.id).sort().join();
    if (!g.length || (g.length < 2 && worth(e) > 0.8 * worth(g[0]) && key(e) !== key(g[0]))) g.push(e);
  }
  for (const [id, l] of lines) if (!groups.has(id) && l[l.length - 1].est) l.push({ block: b, est: null, spot0: 0, spot5: 0, result: null, failed: false });
  for (const [id, g] of groups) {
    const l = lines.get(id) ?? []; lines.set(id, l); const before = l[l.length - 1];
    if (before?.est && before.est.route.id === g[0].route.id && !g[0].route.legs.some((x) => changed.has(x.pool.id))) continue; // nimic nou pentru aceasta diferenta
    const o: Obs = { block: b, est: g[0], spot0: worth(g[0]), spot5: Math.max(0, five.has(g[0].route.id) ? worth(five.get(g[0].route.id)!) : 0), result: null, failed: false }; l.push(o); queued++;
    work.push(async () => {
      try {
        const all = await Promise.all(g.map(async (e) => ({ e, r: await verify(e, five.get(e.route.id)?.optimalAmount ?? 0, b) }))), good = all.filter((x) => x.r).sort((x, y) => y.r!.gross0 - y.r!.gas0 - (x.r!.gross0 - x.r!.gas0));
        if (good[0]) { o.est = good[0].e; o.result = good[0].r; const top5 = Math.max(...good.map((x) => x.r!.gross5 - x.r!.gas5)), w = good.find((x) => x.r!.gross5 - x.r!.gas5 === top5)!.r!; if (w !== o.result) o.result = { ...o.result!, gross5: w.gross5, gas5: w.gas5, amount5: w.amount5, fee5: w.fee5, ok5: w.ok5, why5: w.why5, units5: w.units5 }; }
      } catch (e) { o.failed = true; throw e; }
    });
  }
  pump();
}

// ---------- tabelul motorului, la fiecare 15 secunde: cel mai bun traseu, cu si fara comision ----------
const samples: { at: number; bps0: number; bps5: number; dex: number; path0: string; path5: string; net0: number; net5: number; amount: number }[] = [];
async function sample() {
  if (!est5.length) return; const b = lastBlock, pick = new Map<string, RouteEstimate>();
  for (const list of [est5, est0]) { const seen = new Set<string>(), room = { pair: 12, longer: 8 }; for (const e of list) { const k = `${e.route.legs.map((l) => `${l.pool.dex}${l.tokenOut.symbol}`).join()}|${e.route.asset.symbol}`, kind = e.route.legs.length === 2 ? "pair" : "longer"; if (seen.has(k) || !room[kind]) continue; seen.add(k); room[kind]--; pick.set(e.route.id, e); if (!room.pair && !room.longer) break; } }
  const items = [...pick.values()].map((e) => { const usd = usdOf(e.route.asset.address) || 1, thin = Math.min(...e.route.legs.map((l) => { const s = states.get(l.pool.id); return s ? s.x * usdOf(l.pool.token0.address) : 0; })); return { e, usd, amount: fromNumber(Math.min(e.optimalAmount * usd >= 20 ? e.optimalAmount : Math.min(1_000, Math.max(20, thin * 0.002)) / usd, cap(e.route.asset.symbol, usd)), e.route.asset.decimals) }; }).filter((x) => x.amount > 0n);
  const q = await lens.quote(items.map((x) => ({ route: x.e.route, amount: x.amount })), hex(b)), price = await gas.gasPrice(), eth = oracle.eth ?? 0;
  const rows = items.flatMap(({ e, usd, amount }, i) => { if (!q[i].ok) return []; const d = e.route.asset.decimals, a = toNumber(amount, d) * usd, dex = (toNumber(q[i].outs[q[i].outs.length - 1], d) - toNumber(amount, d)) * usd, g = toNumber((q[i].gasUsed + 260_000n) * price, 18) * eth, fee = toNumber(q[i].premium, d) * usd; return [{ e, a, dex, net0: dex - g, net5: dex - g - fee }]; });
  if (!rows.length) return; const by = (k: "net0" | "net5") => rows.reduce((x, y) => (y[k] / y.a > x[k] / x.a ? y : x)), r0 = by("net0"), r5 = by("net5");
  samples.push({ at: Date.now(), bps0: (r0.net0 / r0.a) * 1e4, bps5: (r5.net5 / r5.a) * 1e4, dex: (r5.dex / r5.a) * 1e4, path0: pathText(r0.e.route), path5: pathText(r5.e.route), net0: r0.net0, net5: r5.net5, amount: r0.a });
}

const every = (ms: number, f: () => Promise<unknown>) => { let busy = false; return setInterval(async () => { if (busy || stop) return; busy = true; try { await f(); } catch (e) { console.log("  " + errorText(e)); } finally { busy = false; } }, ms); };
const timers = [every(10_000, () => oracle.refresh()), every(60_000, () => refreshLiquidity(pools, multicall, oracle)), every(15_000, sample), every(5_000, async () => { gasUsdTypical = toNumber((await gas.gasPrice()) * 900_000n, 18) * (oracle.eth ?? 0); }),
  every(400, async () => { if (Date.now() - lastHeadAt > 1_500) { const n = Number(await rpc.send("eth_blockNumber", [])); if (n > head) { viaPoll++; onHead(n); } } }),
  every(60_000, async () => { console.log(`  ${new Date().toISOString().slice(11, 19)} bloc ${lastBlock}, citite ${processed}, lipsa ${missing}, schimbari ${changes}, verificari ${done}/${queued}, in asteptare ${head - lastBlock} blocuri, ${rpc.retries} reincercari`); })];
await gas.gasPrice(); gasUsdTypical = toNumber(gas.lastPriceWei * 900_000n, 18) * (oracle.eth ?? 0);
const started = Date.now(), end = started + MINUTES * 60_000;
for (;;) {
  while (next && inbox.has(next)) { digest(next, inbox.get(next)!.results); inbox.delete(next); next++; }
  if (Date.now() > end && !stop) { stop = true; heads.stop(); }
  if (stop && (next > head || Date.now() > end + 30_000)) break;
  await sleep(15);
}
for (const t of timers) clearInterval(t);
for (let k = 0; k < 600 && (active || work.length); k++) await sleep(200);

// ---------- socoteala ----------
interface Span { pool: string; from: number; to: number; ms: number; blocks: number; open: boolean; startUnknown: boolean; first: Obs; best: Obs; value: number; bestValue: number; after1s: number | null; list: Obs[] }
const net0 = (o: Obs) => (o.result ? o.result.gross0 - o.result.gas0 : -1), net5 = (o: Obs) => (o.result ? o.result.gross5 - o.result.gas5 : -1), before0 = (o: Obs) => (o.result ? o.result.gross0 : -1), before5 = (o: Obs) => (o.result ? o.result.gross5 : -1);
function spans(value: (o: Obs) => number): Span[] {
  const out: Span[] = [];
  for (const [pool, l] of lines) for (let i = 0; i < l.length; i++) {
    if (value(l[i]) <= 0) continue; let j = i; while (j + 1 < l.length && value(l[j + 1]) > 0) j++;
    const list = l.slice(i, j + 1), close = l[j + 1]?.block ?? lastBlock, best = list.reduce((x, y) => (value(y) > value(x) ? y : x)), later = arrival.get(l[i].block)! + 1_000, still = list.filter((o) => arrival.get(o.block)! <= later).pop()!;
    const ms = arrival.get(close)! - arrival.get(l[i].block)!;
    out.push({ pool, from: l[i].block, to: close, blocks: close - l[i].block, ms, open: !l[j + 1], startUnknown: l[i].block <= first + 1, first: l[i], best, value: value(l[i]), bestValue: value(best), after1s: ms >= 1_000 ? value(still) : null, list }); i = j;
  }
  return out.sort((a, b) => a.from - b.from);
}
const $ = (v: number | null, d = 4) => (v === null ? "-" : `${v.toFixed(d)} $`), sum = (l: number[]) => l.reduce((a, b) => a + b, 0), q = (l: number[], p: number) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
/** Doua diferente deschise in acelasi timp pot folosi acelasi fond; le numaram o singura data, pe cea mai valoroasa. */
function independent(l: Span[]) { const chosen: Span[] = [], ids = (s: Span) => s.best.est!.route.legs.map((x) => x.pool.id); for (const s of [...l].sort((a, b) => b.value - a.value)) if (!chosen.some((c) => c.from < s.to && s.from < c.to && ids(c).some((p) => ids(s).includes(p)))) chosen.push(s); return chosen; }
const describe = (name: string, l: Span[]) => {
  const v = l.map((s) => s.value), m = l.map((s) => s.bestValue), long = l.filter((s) => s.ms >= 1_000), ind = independent(l), liquid = l.filter((s) => Math.min(...s.best.est!.route.legs.map((x) => x.pool.liquidityUsd)) >= S.minPoolLiquidityUsd);
  console.log(`${name}: ${l.length} diferente | la aparitie: total ${$(sum(v))}, mediana ${$(median(v))}, maxim ${$(v.length ? Math.max(...v) : null)} | la varf: total ${$(sum(m))}, mediana ${$(median(m))} | cel putin 1 s: ${long.length} (total la aparitie ${$(sum(long.map((s) => s.value)))}, dupa 1 s ${$(sum(long.map((s) => s.after1s ?? 0)))}) | durata mediana ${median(l.map((s) => s.ms))} ms, ${median(l.map((s) => s.blocks))} blocuri; p90 ${q(l.map((s) => s.ms), 0.9)} ms | fara suprapuneri: ${ind.length}, total ${$(sum(ind.map((s) => s.value)))}, cel putin 1 s ${ind.filter((s) => s.ms >= 1_000).length} | prin fonduri de peste ${S.minPoolLiquidityUsd} $: ${liquid.length} (cel putin 1 s: ${liquid.filter((s) => s.ms >= 1_000).length}) | deschise la inceput ${l.filter((s) => s.startUnknown).length}, la sfarsit ${l.filter((s) => s.open).length}`);
};
const obs = [...lines.values()].flat(), minutes = (arrival.get(lastBlock)! - arrival.get(first)!) / 60_000, A = spans(before0), A5 = spans(before5), P0 = spans(net0), P5 = spans(net5);
console.log(`\n=== REZULTATE ${LABEL}: blocurile ${first}-${lastBlock}, ${minutes.toFixed(1)} minute ===`);
console.log(`blocuri ${lastBlock - first + 1}, citite ${processed - missing}, lipsa ${missing} (sarite ${skipped}), schimbari de stare ${changes}; anunturi prin WebSocket ${heads.blocks}, prin interogare ${viaPoll}; gas ${(Number(gas.lastPriceWei) / 1e9).toFixed(5)} gwei, gas obisnuit ${$(gasUsdTypical)}`);
console.log(`stari cu cel putin un traseu pozitiv dupa taxele DEX, dupa formula: comision 0: ${spotPositive0} din ${changes}; comision 0,05%: ${spotPositive5} din ${changes}`);
console.log(`cel mai bun traseu al fiecarei stari, dupa formula, inainte de gas: comision 0: mediana ${$(median(best0))}, p90 ${$(q(best0, 0.9))}, p99 ${$(q(best0, 0.99))}, maxim ${$(Math.max(...best0))}; comision 0,05%: mediana ${$(median(best5))}, p99 ${$(q(best5, 0.99))}, maxim ${$(Math.max(...best5))}; stari in care acopera gasul obisnuit: ${best0.filter((x) => x > gasUsdTypical).length} / ${best5.filter((x) => x > gasUsdTypical).length} din ${changes}`);
console.log(`observatii ${obs.filter((o) => o.est).length}, verificate exact ${obs.filter((o) => o.result).length}, fara cotatie ${obs.filter((o) => o.est && !o.result && !o.failed).length}, esuate ${obs.filter((o) => o.failed).length}; cotatii reale ${quotes}`);
describe("A0. pozitive dupa taxele DEX, inainte de gas, comision 0", A); describe("A5. pozitive dupa taxele DEX si 0,05%, inainte de gas", A5);
describe("B0. NET POZITIVE dupa gas, comision 0", P0); describe("B5. NET POZITIVE dupa gas, comision 0,05%", P5);
const text = (s: Span, k: 0 | 5) => { const o = s.best, r = o.result!, f = s.first.result!; return `  bloc ${s.from} | ${s.ms} ms, ${s.blocks} blocuri${s.open ? "+ (inca deschisa)" : ""}${s.startUnknown ? " (deja deschisa)" : ""} | net la aparitie: fara comision ${$(f.gross0 - f.gas0)}, cu 0,05% ${$(f.gross5 - f.gas5)} | la varf ${$(r.gross0 - r.gas0)} / ${$(r.gross5 - r.gas5)} | suma ${(k ? r.amount5 : r.amount0).toFixed(0)} $ | gas ${$(k ? r.gas5 : r.gas0)} (${k ? r.units5 : r.units0}) | ${k ? `Aave ${$(r.fee5)}` : r.lender}${(k ? r.ok5 : r.ok0) ? "" : ` REFUZAT ${k ? r.why5 : r.why0}`} | ${o.est!.route.asset.symbol} | lichiditate minima ${Math.min(...o.est!.route.legs.map((x) => x.pool.liquidityUsd)).toFixed(0)} $ | ${pathText(o.est!.route)}`; };
console.log(`\nCele net pozitive la comision 0 (cele mai valoroase ${GAPS_SHOWN}):`); for (const s of [...P0].sort((a, b) => b.bestValue - a.bestValue).slice(0, GAPS_SHOWN)) console.log(text(s, 0));
console.log(`\nCele net pozitive la comision 0,05%:`); for (const s of [...P5].sort((a, b) => b.bestValue - a.bestValue).slice(0, GAPS_SHOWN)) console.log(text(s, 5));
console.log(`\nPozitive dupa taxele DEX dar care nu acopera gasul, comision 0 (cele mai mari 15 din ${A.filter((s) => net0(s.best) <= 0).length}):`); for (const s of A.filter((x) => net0(x.best) <= 0).sort((a, b) => net0(b.best) - net0(a.best)).slice(0, 15)) console.log(text(s, 0));
const cut = [0, 250, 500, 1_000, 2_000, 5_000, 30_000, Infinity], hist = (l: Span[]) => cut.slice(0, -1).map((c, i) => `${c}-${cut[i + 1]} ms: ${l.filter((s) => s.ms >= c && s.ms < cut[i + 1]).length}`).join(", ");
console.log(`\ndurata, net pozitive la 0: ${hist(P0)}\ndurata, net pozitive la 0,05%: ${hist(P5)}`);
const kinds = new Map<string, number>(); for (const s of P0) { const k = `${s.best.est!.route.legs.length} schimburi, ${[...new Set(s.best.est!.route.legs.map((l) => l.pool.dex))].sort().join("+")}`; kinds.set(k, (kinds.get(k) ?? 0) + 1); } console.log("trasee net pozitive la 0: " + ([...kinds].map(([k, v]) => `${k}: ${v}`).join("; ") || "-"));
console.log("gas pe traseu, unitati (fara comision / Aave): " + ([...units].map(([k, v]) => `${k} ${v.free}/${v.aave || "-"}`).join("; ") || "-"));
const refused = new Map<string, number>(); for (const o of obs) if (o.result && o.result.gross0 > 0 && !o.result.ok0) { const k = o.result.why0.split("(")[0]; refused.set(k, (refused.get(k) ?? 0) + 1); } console.log("observatii pozitive refuzate de contractul prototip: " + ([...refused].map(([k, v]) => `${k} ${v}`).join(", ") || "niciuna"));
const ratio = obs.filter((o) => o.result && o.spot0 > 0).map((o) => o.result!.gross0 / o.spot0); console.log(`exact / formula, dupa taxele DEX: mediana ${median(ratio)?.toFixed(3)}, p10 ${q(ratio, 0.1)?.toFixed(3)}, p90 ${q(ratio, 0.9)?.toFixed(3)} (${ratio.length} observatii)`);
console.log(`\nCel mai bun traseu din tabelul motorului, la fiecare 15 s (${samples.length} mostre, in procente din suma):`);
for (const [k, n] of [["bps5", "cu 0,05%"], ["bps0", "cu 0"]] as const) { const l = samples.map((s) => s[k] / 100); console.log(`  ${n}: mediana ${median(l)?.toFixed(4)}%, cel mai bun ${l.length ? Math.max(...l).toFixed(4) : "-"}%, cel mai slab ${l.length ? Math.min(...l).toFixed(4) : "-"}%, pozitive ${l.filter((x) => x > 0).length}`); }
for (const s of samples.filter((_, i) => i % 8 === 0).slice(0, 30)) console.log(`  ${new Date(s.at).toISOString().slice(11, 19)} | 0,05%: ${(s.bps5 / 100).toFixed(4)}% ${$(s.net5)} ${s.path5} | 0: ${(s.bps0 / 100).toFixed(4)}% ${$(s.net0)} din ${s.amount.toFixed(0)} $ ${s.path0}`);
console.log(`\nJSON ${JSON.stringify({ label: LABEL, first, last: lastBlock, minutes: +minutes.toFixed(2), blocks: lastBlock - first + 1, missing, changes, P0: P0.length, P0total: sum(P0.map((s) => s.value)), P0median: median(P0.map((s) => s.value)), P0long: P0.filter((s) => s.ms >= 1000).length, P5: P5.length, P5total: sum(P5.map((s) => s.value)), P5median: median(P5.map((s) => s.value)), P5long: P5.filter((s) => s.ms >= 1000).length })}`);
console.log("servere:\n  " + rpc.report());
process.exit(0);
