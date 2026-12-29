// Aceeasi masuratoare pe cele mai agitate ore din trecutul apropiat: starea fiecarui bloc in care s-a schimbat ceva, citita de la
// servere publice care pastreaza starile vechi. Doua feluri de ferestre: cele mai agitate (limita de sus) si unele alese la distante
// egale, fara sa ne uitam la piata (o zi obisnuita). Numai citire.
import { Interface } from "ethers";
import { loadNetwork } from "../ZyP-ETH-Arbitrage-PRO/backend/config/network.js";
import { Oracle } from "../ZyP-ETH-Arbitrage-PRO/backend/price-engine/oracle.js";
import { Multicall, word } from "../ZyP-ETH-Arbitrage-PRO/backend/rpc/multicall.js";
import { discoverPools } from "../ZyP-ETH-Arbitrage-PRO/backend/scanner/pools.js";
import type { Pool } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/types.js";
import { errorText } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/util.js";
import { artifact, CALLER, hex, LENDERS, LENS, PUBLIC, Rotation } from "./comun.js";
import { $, type Px, type Span, sum, Tracker } from "./nucleu.js";

const HOURS = Number(process.env.HOURS ?? 168), STEP = Number(process.env.STEP_SEC ?? 600), WINDOWS = Number(process.env.WINDOWS ?? 3), EVEN = Number(process.env.EVEN ?? 4), WINDOW_MIN = Number(process.env.WINDOW_MIN ?? 20), BUDGET = Number(process.env.BUDGET_MIN ?? 22) * 60_000, started = Date.now(), left = () => BUDGET - (Date.now() - started);
const net = loadNetwork(), free = new Interface(artifact("FreeLens").abi), code = artifact("FreeLens").deployedBytecode, W = net.tokens.WETH.address;
const EXTRA = (process.env.EXTRA_RPC ?? "https://1rpc.io/arb,https://arbitrum.meowrpc.com,https://arbitrum.gateway.tenderly.co,https://arb-one.api.pocket.network,https://api.zan.top/arb-one,https://arbitrum.rpc.subquery.network/public").split(",").filter(Boolean);
const now = new Rotation(), head = Number(await now.send("eth_blockNumber", [])) - 20, stamp = async (b: number, rpc = now) => { const h = await rpc.send("eth_getBlockByNumber", [hex(b), false]); return { time: Number(h.timestamp), fee: BigInt(h.baseFeePerGas) }; };
const oracle = new Oracle(net, new Multicall(now as any, net.multicall3)); await oracle.refresh();
const pools = await discoverPools(net, new Multicall(now as any, net.multicall3), oracle, 300), main = pools.find((p) => p.dex === "UNISWAP_V3" && p.feeTier === 500 && [p.token0.symbol, p.token1.symbol].sort().join() === "USDC,WETH")!;
const FIXED = process.env.FEREASTRA?.split(",").map(Number); // doua blocuri: repeta exact acest interval, fara cautare
const span = Math.min(20_000, head - 30), recent = await stamp(head), older = await stamp(head - span), perSecond = span / Math.max(1, recent.time - older.time);
console.log(`\n=== ORE TRECUTE: bloc ${head}, ${pools.length} fonduri, ${perSecond.toFixed(2)} blocuri pe secunda ===`);

// ---------- ce servere au stari vechi ----------
const ask = async (url: string, method: string, params: unknown[]) => { try { const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12_000) }); return JSON.parse(await r.text()); } catch (e: any) { return { error: { message: String(e.message) } }; } };
const lensData = free.encodeFunctionData("probe", [{ kind: 1, target: "0x6c247b1F6182318877311737BaC0844bAa518F5e", extra: 0n, asset: W, amount: 10n ** 15n, uni: LENS, cam: LENS, hops: [] }, net.uniswapV3.router, [net.camelot.v4.router, net.camelot.v3.router, net.camelot.v2.router], 0n]);
const depths = [HOURS, HOURS / 2, HOURS / 4, 2, 0.5].filter((h) => h <= HOURS), full = (v: any) => typeof v === "string" && v.length > 66;
const found = FIXED ? PUBLIC.map((url) => ({ url, deepest: HOURS, stateOnly: HOURS, logs: true, why: "" })) : await Promise.all([...new Set([...PUBLIC, ...EXTRA])].map(async (url) => {
  let deepest = 0, stateOnly = 0; for (const h of depths) { const b = hex(Math.max(1, head - Math.round(h * 3_600 * perSecond))), s = await ask(url, "eth_call", [{ to: main.id, data: "0x3850c7bd" }, b]), o = full(s.result) ? await ask(url, "eth_call", [{ from: CALLER, to: LENS, data: lensData, gas: "0x2faf080" }, b, { [LENS]: { code } }]) : s; if (full(s.result)) stateOnly = Math.max(stateOnly, h); if (full(s.result) && full(o.result)) { deepest = h; break; } if (h === depths[0]) console.log(`  ${new URL(url).host}: acum ${h} h: ${(full(s.result) ? `starea da, lens nu: ${JSON.stringify(o.error ?? "gol")}` : JSON.stringify(s.error ?? "gol")).slice(0, 140)}`); }
  const from = head - Math.round((deepest || 1) * 3_600 * perSecond), l = await ask(url, "eth_getLogs", [{ address: pools.map((p) => p.id), fromBlock: hex(from), toBlock: hex(Math.min(head, from + 100)) }]); return { url, deepest, stateOnly, logs: Array.isArray(l.result), why: l.error?.message };
}));
for (const f of found) console.log(`  ${new URL(f.url).host}: stari pana la ${f.stateOnly} h, lens pana la ${f.deepest} h, loguri ${f.logs ? "da" : `nu (${String(f.why).slice(0, 60)})`}`);
const depth = depths.find((h) => found.filter((f) => f.deepest >= h).length >= 2) ?? Math.max(...found.map((f) => f.deepest)), deep = found.filter((f) => f.deepest >= depth && depth > 0).map((f) => f.url), logUrls = found.filter((f) => f.logs).map((f) => f.url);
if (!deep.length || !logUrls.length) { console.log("niciun server public nu are stari destul de vechi; masuratoarea pe ore trecute nu se poate face"); process.exit(0); }
const more = found.filter((f) => f.deepest < depth && f.stateOnly >= depth).map((f) => f.url); // au starea, dar nu accepta cod imprumutat
const old = new Rotation([...deep, ...more], 9_000); for (const s of old.servers) if (more.includes(s.url)) s.noOverride = true;
const official = logUrls.filter((u) => /arb1\.arbitrum\.io/.test(u)), logRpc = new Rotation(official.length ? official : logUrls, 15_000), logSpare = new Rotation(logUrls, 15_000), multicall = new Multicall(old as any, net.multicall3);

// ---------- cat de stabile sunt soldurile surselor fara comision ----------
if (!FIXED) { const who = [["Uniswap V4", LENDERS.uniswapV4], ["Morpho", LENDERS.morpho], ["Balancer V2", LENDERS.balancerV2]] as const, what = ["WETH", "USDC"].map((k) => net.tokens[k]), at = Array.from({ length: 25 }, (_, k) => head - Math.round((k / 24) * (depth - 0.1) * 3_600 * perSecond)), got: (string | null)[][] = [];
  for (const b of at) try { got.push((await multicall.read(who.flatMap(([, a]) => what.map((t) => ({ target: t.address, data: "0x70a08231" + a.slice(2).toLowerCase().padStart(64, "0") }))), b)).results); } catch { /* bloc lipsa */ }
  who.forEach(([name], i) => what.forEach((t, k) => { const l = got.map((g) => Number(word(g[2 * i + k], 0)) / 10 ** t.decimals).sort((x, y) => x - y); console.log(`sold ${name} ${t.symbol}, ultimele ${depth} h (${l.length} citiri): minim ${l[0]?.toFixed(2)}, mediana ${l[l.length >> 1]?.toFixed(2)}, maxim ${l[l.length - 1]?.toFixed(2)}`); })); }

// ---------- cele mai agitate ferestre ----------
async function parallel<T, R>(list: T[], n: number, f: (x: T, i: number) => Promise<R>): Promise<R[]> { const out: R[] = new Array(list.length); let k = 0; await Promise.all(Array.from({ length: n }, async () => { while (k < list.length) { const i = k++; out[i] = await f(list[i], i); } })); return out; }
const step = Math.max(1, Math.round(STEP * perSecond)), points = FIXED ? 0 : Math.floor((depth * 3_600) / STEP - 1), at = Array.from({ length: points }, (_, k) => head - (points - 1 - k) * step - Math.min(200, step));
const price = await parallel(at, 8, async (b) => { try { const v = Number(word(await old.send("eth_call", [{ to: main.id, data: "0x3850c7bd" }, hex(b)]), 0)) / 2 ** 96; return v * v; } catch { return null; } });
const moves = price.map((p, i) => (i && p && price[i - 1] ? Math.abs(Math.log(p / price[i - 1]!)) * 1e4 : 0)), m = Math.max(1, Math.round((WINDOW_MIN * 60) / STEP)), score = moves.map((_, i) => (i >= 1 && i + m <= moves.length ? sum(moves.slice(i, i + m)) : -1)), chosen: number[] = [];
for (const i of score.map((_, i) => i).sort((a, b) => score[b] - score[a])) { if (score[i] < 0 || chosen.length >= WINDOWS) break; if (chosen.every((c) => Math.abs(c - i) >= m)) chosen.push(i); }
const usable = score.map((x, i) => [x, i] as const).filter(([x]) => x >= 0), even = Array.from({ length: Math.min(EVEN, usable.length) }, (_, k) => usable[Math.floor(((k + 0.5) / EVEN) * usable.length)][1]), plan: { i: number; kind: string }[] = [];
for (let k = 0; k < Math.max(chosen.length, even.length); k++) { if (chosen[k] !== undefined) plan.push({ i: chosen[k], kind: "agitata" }); if (even[k] !== undefined) plan.push({ i: even[k], kind: "la intamplare" }); }
const typical = [...score].filter((x) => x >= 0).sort((a, b) => a - b); console.log(`ETH/USDC la fiecare ${STEP} s, ultimele ${depth} h (${price.filter(Boolean).length}/${points} citiri); miscarea unei ferestre de ${WINDOW_MIN} minute: mediana ${typical[typical.length >> 1]?.toFixed(1)} bps, maxim ${typical[typical.length - 1]?.toFixed(1)} bps`);

// ---------- o fereastra ----------
const decimals = (await multicall.read(Object.values(net.tokens).map((t) => ({ target: t.feed, data: "0x313ce567" })))).results.map((r) => Number(word(r, 0)));
async function pxAt(b: number): Promise<Px> { const [r, h] = await Promise.all([multicall.read(oracle.calls(), b), stamp(b, old)]), usd = new Map<string, number>(); Object.values(net.tokens).forEach((t, i) => { const x = r.results[i + 1]; if (x) usd.set(t.address, Number(word(x, 1)) / 10 ** decimals[i]); }); return { usd, eth: usd.get(W) ?? 0, gasWei: h.fee, time: h.time }; }
async function logs(from: number, to: number): Promise<any[]> { try { return await logRpc.send("eth_getLogs", [{ address: pools.map((p) => p.id), fromBlock: hex(from), toBlock: hex(to) }], 4); } catch { try { return await logSpare.send("eth_getLogs", [{ address: pools.map((p) => p.id), fromBlock: hex(from), toBlock: hex(to) }], 4); } catch (e) { if (to - from < 20) throw e; const mid = (from + to) >> 1; return [...(await logs(from, mid)), ...(await logs(mid + 1, to))]; } } }
const byId = new Map(pools.map((p) => [p.id, p])), all: { name: string; kind: string; minutes: number; P0: Span[]; P5: Span[] }[] = [];
for (const { i, kind } of FIXED ? [{ i: 0, kind: "fixa" }] : plan) {
  if (left() < Number(process.env.MIN_LEFT_MIN ?? 4) * 60_000 && !FIXED) { console.log(`fara timp pentru fereastra ${i}`); continue; }
  const b0 = FIXED ? FIXED[0] : at[i - 1], b1 = FIXED ? FIXED[1] : b0 + Math.round(WINDOW_MIN * 60 * perSecond), t0 = Date.now(), marks: number[] = []; for (let b = b0; b <= b1; b += 240) marks.push(b);
  try {
    const pieces: [number, number][] = []; for (let b = b0 + 1; b <= b1; b += 300) pieces.push([b, Math.min(b1, b + 299)]);
    const [px, list, end] = await Promise.all([parallel(marks, 5, pxAt), parallel(pieces, 4, ([a, b]) => logs(a, b)), stamp(b1, old)]), touched = new Map<number, Set<string>>();
    for (const l of list.flat()) { const b = Number(l.blockNumber), id = String(l.address).toLowerCase(); if (!byId.has(id)) continue; const s = touched.get(b) ?? new Set<string>(); touched.set(b, s); s.add(id); }
    const t = new Tracker(net, pools, old, 6), blocks = [...touched.keys()].sort((a, b) => a - b), msPer = ((end.time - px[0].time) * 1000) / (b1 - b0), clock = (b: number) => px[0].time * 1000 + (b - b0) * msPer, pxFor = (b: number): Px => ({ ...px[Math.min(px.length - 1, Math.floor((b - b0) / 240))], time: Math.floor(clock(b) / 1000) });
    const split = (ps: Pool[], results: (string | null)[]): [Pool, (string | null)[]][] => { let k = 0; return ps.map((p) => [p, results.slice(k, (k += t.calls(p).length))]); };
    const start = await multicall.read(pools.flatMap((p) => t.calls(p)), b0); t.digest(b0, split(pools, start.results), pxFor(b0));
    const ready = new Map<number, [Pool, (string | null)[]][] | null>(); let next = 0, lost = 0;
    await parallel(blocks, 8, async (b) => {
      const ps = [...touched.get(b)!].map((id) => byId.get(id)!); try { ready.set(b, split(ps, (await multicall.read(ps.flatMap((p) => t.calls(p)), b)).results)); } catch { ready.set(b, null); }
      while (next < blocks.length && ready.has(blocks[next])) { const n = blocks[next++], r = ready.get(n)!; ready.delete(n); if (r) t.digest(n, r, pxFor(n)); else lost++; }
    });
    const read = Date.now(); await t.settle(Math.max(60_000, Math.min(left() - 60_000, 480_000)));
    const name = `fereastra ${kind} din ${new Date(px[0].time * 1000).toISOString().slice(0, 16)}, miscare ${score[i]?.toFixed(1) ?? "?"} bps`; console.log(`\n${name}: ${list.flat().length} evenimente in ${blocks.length} blocuri, ${lost} pierdute; citit in ${((read - t0) / 1000).toFixed(0)} s, verificat in ${((Date.now() - read) / 1000).toFixed(0)} s, ramase ${t.waiting}`);
    const r = t.report(name, b0, b1, clock); all.push({ name, kind, minutes: r.minutes, P0: r.P0, P5: r.P5 });
  } catch (e) { console.log(`fereastra ${i} a esuat: ${errorText(e)}`); }
}
console.log("\n=== TOATE FERESTRELE ==="); for (const kind of new Set(all.map((a) => a.kind))) for (const [k, n] of [["P0", "comision 0"], ["P5", "comision 0,05%"]] as const) { const l = all.filter((a) => a.kind === kind); Tracker.describe(`ferestre ${kind}: ${l.length}, ${sum(l.map((a) => a.minutes)).toFixed(0)} minute, net pozitive dupa gas, ${n}`, l.flatMap((a) => a[k])); }
for (const a of all) console.log(`  ${a.name}: comision 0: ${a.P0.length}, ${$(sum(a.P0.map((s) => s.value)))}; comision 0,05%: ${a.P5.length}, ${$(sum(a.P5.map((s) => s.value)))}`);
console.log("servere pentru stari vechi:\n  " + old.report() + "\nservere pentru loguri:\n  " + logRpc.report());
process.exit(0);
