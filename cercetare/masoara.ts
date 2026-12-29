// Sarcina 2: piata reala, bloc cu bloc, cu modulele motorului. Pentru fiecare diferenta de pret: rezultatul exact (lens) cu comision
// de imprumut 0 si 0,05%, gasul contractului intreg, suma, traseul si cat a ramas deschisa. Numai citire.
import { loadNetwork } from "../ZyP-ETH-Arbitrage-PRO/backend/config/network.js";
import { GasEngine } from "../ZyP-ETH-Arbitrage-PRO/backend/gas-engine/gas.js";
import { Oracle } from "../ZyP-ETH-Arbitrage-PRO/backend/price-engine/oracle.js";
import { Lens } from "../ZyP-ETH-Arbitrage-PRO/backend/profit-engine/lens.js";
import { HeadStream } from "../ZyP-ETH-Arbitrage-PRO/backend/rpc/heads.js";
import { Multicall } from "../ZyP-ETH-Arbitrage-PRO/backend/rpc/multicall.js";
import { discoverPools, refreshLiquidity } from "../ZyP-ETH-Arbitrage-PRO/backend/scanner/pools.js";
import { pathText } from "../ZyP-ETH-Arbitrage-PRO/backend/scanner/routes.js";
import type { Pool, RouteEstimate } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/types.js";
import { errorText, fromNumber, median, toNumber } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/util.js";
import { hex, Rotation, sleep, WS_URL } from "./comun.js";
import { $, type Px, sum, Tracker } from "./nucleu.js";

const MINUTES = Number(process.env.MINUTES ?? 25), LABEL = process.env.LABEL ?? "";
const net = loadNetwork(), rpc = new Rotation(), multicall = new Multicall(rpc as any, net.multicall3), oracle = new Oracle(net, multicall), lens = new Lens(rpc as any, net), gas = new GasEngine(rpc as any);
await oracle.refresh(); const pools = await discoverPools(net, multicall, oracle, 300), t = new Tracker(net, pools, rpc), calls = pools.map((p) => t.calls(p)), flat = calls.flat(), usdOf = (a: string) => oracle.usd(a) ?? 0;
console.log(`\n=== MASURATOAREA ${LABEL} ${new Date().toISOString()}: ${pools.length} fonduri, ${MINUTES} minute, ETH ${oracle.eth} $ ===`);

// ---------- citirea fiecarui bloc ----------
const inbox = new Map<number, (string | null)[] | null>(), arrival = new Map<number, number>();
let head = 0, first = 0, next = 0, missing = 0, skipped = 0, stop = false, lastHeadAt = Date.now(), viaPoll = 0, lastBlock = 0, processed = 0;
async function fetchBlock(b: number) { try { inbox.set(b, (await multicall.read(flat, b)).results); } catch { inbox.set(b, null); } }
function onHead(n: number) {
  if (stop || n <= head) return; const now = Date.now(); lastHeadAt = now;
  if (!head) { head = n - 1; first = next = n; }
  if (n - head > 400) { skipped += n - head - 1; for (let b = head + 1; b < n; b++) { arrival.set(b, now); inbox.set(b, null); } head = n - 1; }
  for (let b = head + 1; b <= n; b++) { arrival.set(b, now); void fetchBlock(b); } head = n;
}
const heads = new HeadStream(WS_URL, onHead); heads.start();
const px = (): Px => ({ usd: new Map(Object.values(net.tokens).flatMap((x) => { const u = oracle.usd(x.address); return u === null ? [] : [[x.address, u] as const]; })), eth: oracle.eth ?? 0, gasWei: gas.lastPriceWei, time: Math.max(gas.blockTime, Math.floor(Date.now() / 1000)) });
function digest(b: number, results: (string | null)[] | null) { processed++; lastBlock = b; if (!results) { missing++; return; } let i = 0; t.digest(b, pools.map((p, k): [Pool, (string | null)[]] => [p, results.slice(i, (i += calls[k].length))]), px()); }

// ---------- tabelul motorului, la fiecare 15 secunde: cel mai bun traseu, cu si fara comision ----------
const samples: { at: number; bps0: number; bps5: number; path0: string; path5: string; net0: number; net5: number; amount: number }[] = [];
async function sample() {
  if (!t.est5.length) return; const b = lastBlock, pick = new Map<string, RouteEstimate>();
  for (const list of [t.est5, t.est0]) { const seen = new Set<string>(), room = { pair: 12, longer: 8 }; for (const e of list) { const k = `${e.route.legs.map((l) => `${l.pool.dex}${l.tokenOut.symbol}`).join()}|${e.route.asset.symbol}`, kind = e.route.legs.length === 2 ? "pair" : "longer"; if (seen.has(k) || !room[kind]) continue; seen.add(k); room[kind]--; pick.set(e.route.id, e); if (!room.pair && !room.longer) break; } }
  const items = [...pick.values()].map((e) => { const usd = usdOf(e.route.asset.address) || 1, thin = Math.min(...e.route.legs.map((l) => { const s = t.states.get(l.pool.id); return s ? s.x * usdOf(l.pool.token0.address) : 0; })); return { e, usd, amount: fromNumber(Math.min(e.optimalAmount * usd >= 20 ? e.optimalAmount : Math.min(1_000, Math.max(20, thin * 0.002)) / usd, t.cap(e.route.asset.symbol, usd)), e.route.asset.decimals) }; }).filter((x) => x.amount > 0n);
  const q = await lens.quote(items.map((x) => ({ route: x.e.route, amount: x.amount })), hex(b)), price = await gas.gasPrice(), eth = oracle.eth ?? 0;
  const rows = items.flatMap(({ e, usd, amount }, i) => { if (!q[i].ok) return []; const d = e.route.asset.decimals, a = toNumber(amount, d) * usd, dex = (toNumber(q[i].outs[q[i].outs.length - 1], d) - toNumber(amount, d)) * usd, g = toNumber((q[i].gasUsed + 260_000n) * price, 18) * eth, fee = toNumber(q[i].premium, d) * usd; return [{ e, a, net0: dex - g, net5: dex - g - fee }]; });
  if (!rows.length) return; const by = (k: "net0" | "net5") => rows.reduce((x, y) => (y[k] / y.a > x[k] / x.a ? y : x)), r0 = by("net0"), r5 = by("net5");
  samples.push({ at: Date.now(), bps0: (r0.net0 / r0.a) * 1e4, bps5: (r5.net5 / r5.a) * 1e4, path0: pathText(r0.e.route), path5: pathText(r5.e.route), net0: r0.net0, net5: r5.net5, amount: r0.a });
}
const every = (ms: number, f: () => Promise<unknown>) => { let busy = false; return setInterval(async () => { if (busy || stop) return; busy = true; try { await f(); } catch (e) { console.log("  " + errorText(e)); } finally { busy = false; } }, ms); };
await gas.gasPrice();
const timers = [every(10_000, () => oracle.refresh()), every(60_000, () => refreshLiquidity(pools, multicall, oracle)), every(15_000, sample), every(3_000, () => gas.gasPrice()),
  every(400, async () => { if (Date.now() - lastHeadAt > 1_500) { const n = Number(await rpc.send("eth_blockNumber", [])); if (n > head) { viaPoll++; onHead(n); } } }),
  every(60_000, async () => { console.log(`  ${new Date().toISOString().slice(11, 19)} bloc ${lastBlock}, citite ${processed}, lipsa ${missing}, schimbari ${t.changes}, verificari ${t.done}/${t.queued}, in asteptare ${head - lastBlock} blocuri, ${rpc.retries} reincercari`); })];
const end = Date.now() + MINUTES * 60_000;
for (;;) {
  while (next && inbox.has(next)) { digest(next, inbox.get(next)!); inbox.delete(next); next++; }
  if (Date.now() > end && !stop) { stop = true; heads.stop(); }
  if (stop && (next > head || Date.now() > end + 30_000)) break;
  await sleep(15);
}
for (const x of timers) clearInterval(x);
await t.settle();
const clock = (b: number) => arrival.get(b) ?? arrival.get(lastBlock)!, r = t.report(LABEL, first, lastBlock, clock);
console.log(`blocuri ${lastBlock - first + 1}, citite ${processed - missing}, lipsa ${missing} (sarite ${skipped}); anunturi prin WebSocket ${heads.blocks}, prin interogare ${viaPoll}`);
console.log(`\nCel mai bun traseu din tabelul motorului, la fiecare 15 s (${samples.length} mostre, in procente din suma):`);
for (const [k, n] of [["bps5", "cu 0,05%"], ["bps0", "cu 0"]] as const) { const l = samples.map((s) => s[k] / 100); console.log(`  ${n}: mediana ${median(l)?.toFixed(4)}%, cel mai bun ${l.length ? Math.max(...l).toFixed(4) : "-"}%, cel mai slab ${l.length ? Math.min(...l).toFixed(4) : "-"}%, pozitive ${l.filter((x) => x > 0).length}`); }
for (const s of samples.filter((_, i) => i % 8 === 0).slice(0, 20)) console.log(`  ${new Date(s.at).toISOString().slice(11, 19)} | 0,05%: ${(s.bps5 / 100).toFixed(4)}% ${$(s.net5)} ${s.path5} | 0: ${(s.bps0 / 100).toFixed(4)}% ${$(s.net0)} din ${s.amount.toFixed(0)} $ ${s.path0}`);
console.log(`JSON ${JSON.stringify({ label: LABEL, first, last: lastBlock, minutes: +r.minutes.toFixed(2), missing, changes: t.changes, P0: r.P0.length, P0total: sum(r.P0.map((s) => s.value)), P0long: r.P0.filter((s) => s.ms >= 1000).length, P5: r.P5.length, P5total: sum(r.P5.map((s) => s.value)), P5long: r.P5.filter((s) => s.ms >= 1000).length })}`);
console.log("servere:\n  " + rpc.report());
process.exit(0);
