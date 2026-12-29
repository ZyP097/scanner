// Toate arbitrajele atomice din zile intregi (UTC) de pe Arbitrum One: evenimentele tuturor fondurilor, chitantele castigatorilor, incercarile esuate, preturile. Numai citire.
//   ZILE=2026-12-28,2026-12-23 SCAN=17 TOTAL=34 node cercetare/colecteaza.mjs
import { server, send, slow, each, ask, dump, log, hex, num, sleep, secs, TOPICS, TOPIC, ethers } from "./lib.mjs";
import { World, group, decode, money, norm, WETH, PM, BALV2, BALV3 } from "./dex.mjs";
const env = process.env, MOCK = env.MOCK, SCAN_END = Number(env.SCAN ?? 17) * 60, ALL_END = Number(env.TOTAL ?? 34) * 60, SAMPLE = Number(env.SAMPLE ?? 3000), WARM = Number(env.WARM ?? 10_000), STEP = Number(env.STEP ?? 1000), BLOCKS_DAY = 345_600;
const srv = (url, o) => { const s = server(url); if (MOCK) s.url = MOCK; return Object.assign(s, { floor: Math.round((o.gap ?? 30) * 0.8) }, o); };
const arb1 = srv("https://arb1.arbitrum.io/rpc", { max: 2, gap: 400 }), dayb = srv("https://arbitrum.daybreak-rpc.network", { max: 3, gap: 300 }), tw1 = srv("https://42161.rpc.thirdweb.com", { max: 1, gap: 900 }), tw2 = srv("https://arbitrum.rpc.thirdweb.com", { max: 1, gap: 900 });
const blast = srv("https://arbitrum-one.public.blastapi.io", { max: 3, gap: 150, n: 50 }), pnode = srv("https://arbitrum-one-rpc.publicnode.com", { max: 4, gap: 60, n: 50 }), nodies = srv("https://arbitrum-one-public.nodies.app", { max: 2, gap: 200, n: 10 });
const drpc = srv("https://arbitrum.drpc.org", { max: 4, gap: 40, n: 1 }), sentio = srv("https://arbitrum-one.rpc.sentio.xyz", { max: 5, gap: 30, n: 1 });
const pocket = srv("https://arb-one.api.pocket.network", { max: 1, gap: 500, n: 1 });
const LOGS = [arb1, dayb, tw1, tw2], HDR = [sentio, drpc, blast, pnode], CALL = [blast, sentio, pnode, drpc], BLK = [sentio, drpc, pnode], ALL = [...LOGS, blast, pnode, nodies, drpc, sentio];
const USDC = "0xaf88d065e77c8cc2239327c5edb3a432268e5831", USDCE = "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8", USDT = "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", DAI = "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", STABLE = [USDC, USDCE, USDT, DAI];
const FLUID = "0x52aa899454998be5b000ad077a46bbe360f4e497", POSM = "0xd88f38f930b7952f2db2432cb002e7abbf3dd869", MC3 = "0xca11bde05977b3631167028862be2a173976ca11";
const r7 = (v) => Number(Number(v).toPrecision(7)), sel = (s) => ethers.id(s).slice(0, 10), pad = (n) => BigInt(n).toString(16).padStart(64, "0");

// ---------- citiri de contracte, grupate ----------
const MI = new ethers.Interface(["function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])"]);
async function multi(calls, size = 300) {
  const out = Array(calls.length).fill(null), parts = []; for (let i = 0; i < calls.length; i += size) parts.push(i);
  await each(parts, 6, async (o) => { const c = calls.slice(o, o + size); const r = MI.decodeFunctionResult("aggregate3", await ask(CALL, "eth_call", [{ to: MC3, data: MI.encodeFunctionData("aggregate3", [c.map(([t, d]) => [t, true, d])]) }, "latest"], { tries: 20 }))[0]; r.forEach((x, i) => { out[o + i] = x[0] && x[1].length > 2 ? x[1] : null; }); });
  return out;
}
const word = (h, i) => (h && h.length >= 66 + 64 * i ? "0x" + h.slice(2 + 64 * i, 66 + 64 * i) : null), adr = (h, i = 0) => { const w = word(h, i); return w && /^0x0{24}/.test(w) ? norm("0x" + w.slice(26)) : null; };
const pools = new Map(), meta = new Map(), failedPools = {};
const PAIR = new Set(["v2", "sol", "v3", "v3x", "cake", "integral", "smardex"]);
async function resolve(want) { // want: Map cheie -> {k, idx: Set}
  const calls = [], put = []; const q = (p, t, d, f) => { calls.push([t, d]); put.push([p, f]); };
  for (const [p, { k, idx }] of want) {
    const o = pools.get(p) ?? { k, tokens: [] }; pools.set(p, o);
    if (PAIR.has(k)) { q(o, p, sel("token0()"), (o, r) => (o.tokens[0] = adr(r))); q(o, p, sel("token1()"), (o, r) => (o.tokens[1] = adr(r))); q(o, p, sel("factory()"), (o, r) => (o.f = adr(r))); if (k !== "v2" && k !== "sol") q(o, p, sel("fee()"), (o, r) => { const v = word(r, 0); if (v) o.fee = Number(v); }); }
    else if (k === "v4") q(o, POSM, sel("poolKeys(bytes25)") + p.slice(2, 52).padEnd(64, "0"), (o, r) => { if (r && Number(word(r, 3))) { o.tokens = [adr(r, 0), adr(r, 1)]; o.fee = Number(word(r, 2)); o.hook = "0x" + word(r, 4).slice(26); } });
    else if (k.startsWith("curve")) for (const i of idx) { q(o, p, sel("coins(uint256)") + pad(i), (o, r) => { const a = adr(r); if (a) o.tokens[i] = a; }); q(o, p, sel("coins(int128)") + pad(i), (o, r) => { const a = adr(r); if (a) o.tokens[i] ??= a; }); }
    else if (k === "lb" || k === "lb20") { for (const [i, f] of [[0, "getTokenX()"], [1, "getTokenY()"], [0, "tokenX()"], [1, "tokenY()"]]) q(o, p, sel(f), (o, r) => { const a = adr(r); if (a) o.tokens[i] ??= a; }); }
    else if (k === "fluid") q(o, p, sel("constantsView()"), (o, r) => { if (r) o.tokens = [adr(r, 9), adr(r, 10)]; });
    else if (k === "metric") q(o, p, sel("getImmutables()"), (o, r) => { if (r) { o.tokens = [adr(r, 1), adr(r, 2)]; o.f = adr(r, 0); } });
    else if (k === "mav") { q(o, p, sel("tokenA()"), (o, r) => (o.tokens[0] = adr(r))); q(o, p, sel("tokenB()"), (o, r) => (o.tokens[1] = adr(r))); }
  }
  const r = await multi(calls); put.forEach(([o, f], i) => f(o, r[i]));
  const lost = [...want].filter(([p, { k }]) => k === "v4" && !pools.get(p).tokens[0]).map(([p]) => p); // fondurile V4 facute fara PositionManager: cheia din evenimentul de initializare
  for (let i = 0; i < lost.length; i += 40) for (const [a, b] of [[297_000_000, 400_000_000], [400_000_001, 480_000_000], [480_000_001, H]]) for (let t = 0; t < 5; t++) try {
    const l = await send(t % 3 === 2 ? pocket : arb1, "eth_getLogs", [{ address: PM, topics: [ethers.id("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)"), lost.slice(i, i + 40)], fromBlock: hex(a), toBlock: hex(b) }], 30_000);
    for (const x of l) { const o = pools.get(x.topics[1]); o.tokens = [norm("0x" + x.topics[2].slice(26)), norm("0x" + x.topics[3].slice(26))]; o.fee = Number(word(x.data, 0)); o.hook = "0x" + word(x.data, 2).slice(26); } await sleep(400); break;
  } catch (e) { const m = e.message.slice(0, 60); failedPools[m] = (failedPools[m] || 0) + 1; await sleep(1200); }
}
async function tokenMeta(list) { const miss = [...new Set(list)].filter((t) => t && !meta.has(t)); if (!miss.length) return; const r = await multi(miss.flatMap((t) => [[t, sel("decimals()")], [t, sel("symbol()")]])); miss.forEach((t, i) => { let s = "?"; const h = r[2 * i + 1]; try { s = h ? (h.length > 130 ? ethers.AbiCoder.defaultAbiCoder().decode(["string"], h)[0] : Buffer.from(h.slice(2, 66), "hex").toString()) : "?"; } catch { } const d = word(r[2 * i], 0); meta.set(t, { s: s.replace(/[^\x21-\x7e]/g, "").slice(0, 14), d: d && Number(d) < 60 ? Number(d) : null }); }); }

// ---------- evenimentele ----------
async function pick(list) { for (let k = 0; ; k++) { const now = Date.now(); let best = null; for (const s of list) if (s.in < s.max && s.off <= now && s.next <= now && (!best || s.in / s.max < best.in / best.max)) best = s; if (best) { best.next = now + best.gap; return best; } if (k > 12_000) throw new Error("niciun server liber"); await sleep(20); } }
async function logsOf(a, b, avoid = null, depth = 0) {
  let last; for (let t = 0; t < 40; t++) {
    const s = await pick(LOGS.filter((x) => x !== avoid)); try {
      const l = await send(s, "eth_getLogs", [{ fromBlock: hex(a), toBlock: hex(b), topics: TOPICS }], 40_000); if (!Array.isArray(l)) throw new Error("raspuns gol");
      if (l.some((x) => num(x.blockNumber) < a || num(x.blockNumber) > b)) throw new Error("blocuri straine"); s.gap = Math.max(s.floor, s.gap * 0.97); l.from = s; return l;
    } catch (e) { last = e; if (e.rpc && /exceeds limit|size exceeded|too large|more than 10000/i.test(e.message) && b > a && depth < 6) { const m = (a + b) >> 1, x = await logsOf(a, m, avoid, depth + 1), y = await logsOf(m + 1, b, avoid, depth + 1), r = x.concat(y); r.from = x.from; return r; } slow(s, e); }
  }
  throw last;
}
const H = num(await ask([sentio, drpc, blast], "eth_blockNumber", [])) - 600, times = new Map();
const time = async (b) => { let t = times.get(b); if (!t) { t = num((await ask(HDR, "eth_getBlockByNumber", [hex(b), false])).timestamp); times.set(b, t); } return t; };
const tH = await time(H);
async function blockAt(ts) { let lo = Math.floor(H - (tH - ts) * 4.6 - 20_000), hi = Math.min(H, Math.ceil(H - (tH - ts) * 2.4 + 20_000)); if ((await time(lo)) >= ts || (await time(hi)) < ts) throw new Error("interval gresit"); while (hi - lo > 1) { const [a, b] = [await time(lo), await time(hi)], g = Math.round(lo + ((ts - a) / Math.max(1, b - a)) * (hi - lo)), m = Math.min(hi - 1, Math.max(lo + 1, hi - lo > 200 ? g : (lo + hi) >> 1)); if ((await time(m)) < ts) lo = m; else hi = m; } return hi; }

// ---------- chitantele castigatorilor ----------
const rq = [], arbs = [], custody = (a) => new Set(a.keys.map((k) => (k.length > 42 ? (pools.get(k)?.k === "v4" ? PM : BALV2) : k)).concat(FLUID, BALV3)); let rcBad = 0, rcOk = 0, closing = false;
function onReceipt(a, r) { a.from = r.from.toLowerCase(); a.to = (r.to ?? "0x0").toLowerCase(); a.gas = num(r.gasUsed); a.gasL1 = num(r.gasUsedForL1 ?? 0); a.eff = num(r.effectiveGasPrice); a.m = money(r, custody(a), a.senders); if (a.full) a.raw = r.logs.map((l) => [l.address, l.topics, l.data.slice(0, 900)]); rcOk++; }
async function receipts(s) {
  while (!closing || rq.length) {
    const now = Date.now(); if (!rq.length) { await sleep(120); continue; } if (s.arch > 4) return; if (s.off > now || s.next > now) { await sleep(Math.min(400, Math.max(s.off, s.next) - now + 1)); continue; }
    s.next = now + s.gap; const part = rq.splice(0, s.n);
    const again = (l) => { for (const a of l) { a.tries = (a.tries ?? 0) + 1; if (a.tries < 10) rq.push(a); else rcBad++; } };
    try { const r = s.n > 1 ? await send(s, part.map((a) => ["eth_getTransactionReceipt", [a.h]]), null, 25_000) : [await send(s, "eth_getTransactionReceipt", [part[0].h], 15_000)]; const lost = []; part.forEach((a, i) => (r[i]?.transactionHash === a.h ? onReceipt(a, r[i]) : lost.push(a))); if (lost.length) { again(lost); if (lost.length * 2 > part.length) slow(s, new Error(r.err ?? "gol")); if (/archive/i.test(r.err ?? "")) s.arch = (s.arch ?? 0) + 1; } else s.gap = Math.max(s.floor, s.gap * 0.98); }
    catch (e) { slow(s, e); if (/archive/i.test(e.message)) s.arch = (s.arch ?? 0) + 1; again(part); }
  }
}
const rworkers = [blast, blast, pnode, pnode, nodies, sentio, sentio].map(receipts);

// ---------- preturile zilei: mediana ponderata cu suma, din toate schimburile ----------
function prices(o, ethAvg) {
  const px = new Map(STABLE.map((t) => [t, { p: 1, n: 0, w: 0 }])); px.set(WETH, { p: ethAvg, n: 0, w: 0 });
  const amt = (t, v) => { const d = meta.get(t)?.d; return d === null || d === undefined ? NaN : v / 10 ** d; };
  for (let round = 0; round < 4; round++) { const m = new Map(); for (let k = 0; k < o.a.length; k++) for (const [t, u, x, y] of [[o.a[k], o.b[k], o.x[k], o.y[k]], [o.b[k], o.a[k], o.y[k], o.x[k]]]) { if (px.has(t) || !px.has(u)) continue; const usd = amt(u, y) * (u === WETH ? o.e[k] : px.get(u).p), p = usd / amt(t, x); if (!(p > 0) || !isFinite(p) || !(usd > 0)) continue; let l = m.get(t); if (!l) m.set(t, (l = [])); l.push([p, usd]); }
    for (const [t, l] of m) { l.sort((a, b) => a[0] - b[0]); const w = l.reduce((s, x) => s + x[1], 0); let c = 0; for (const x of l) { c += x[1]; if (c >= w / 2) { px.set(t, { p: x[0], n: l.length, w }); break; } } } }
  return px;
}

// ---------- zilele ----------
const days = [], senders = new Map(); let logsN = 0, checks = 0, mism = [];
const DAYLIST = (env.ZILE ?? "2026-12-28,2026-12-23,2026-12-17,2026-12-26,2026-12-20,2026-12-15,2026-12-11,2026-12-07,2026-12-03,2026-11-29,2026-11-25,2026-11-21,2026-11-17,2026-11-13").split(",");
const ranges = env.RANGES ? env.RANGES.split(",").map((r) => ({ label: r, from: Number(r.split("-")[0]), to: Number(r.split("-")[1]) })) : null;
let longest = 0;
for (const label of ranges ?? DAYLIST) {
  if (days.length && secs() + longest * 1.1 > SCAN_END) { log("timpul de citire s-a terminat; zile citite", days.length); break; }
  const t1 = secs(), D = { label: ranges ? label.label : label }; if (ranges) { D.from = label.from; D.to = label.to; } else { const ts = Date.parse(label + "T00:00:00Z") / 1000; [D.from, D.to] = await Promise.all([blockAt(ts), blockAt(ts + 86400).then((b) => b - 1)]); }
  D.t0 = await time(D.from); D.t1 = await time(D.to); const parts = []; for (let a = D.from - WARM; a <= D.to; a += STEP) parts.push([a, Math.min(D.to, a + STEP - 1)]);
  const got = Array(parts.length); let next = 0, lost = 0, evs = 0; const di = days.length, want = new Map();
  await Promise.all(Array.from({ length: 8 }, async () => { while (next < parts.length) { const k = next++; let l; try { l = await logsOf(...parts[k]); } catch (e) { lost++; log("bucata pierduta", parts[k][0], e.message); got[k] = []; continue; }
    if (k % 31 === 7) { const m = await logsOf(...parts[k], l.from).catch(() => null); if (m) { checks++; const f = (z) => new Set(z.map((x) => x.transactionHash + num(x.logIndex))), A = f(l), B = f(m); if (A.size !== B.size || [...A].some((x) => !B.has(x))) { mism.push([parts[k][0], l.from.host, A.size, m.from.host, B.size]); if (m.length > l.length) l = m; } } }
    logsN += l.length; evs += l.length; const G = (got[k] = group(l));
    for (const g of G) for (const e of g.ev) if (e.s && !e.odd && !e.t0) { const p = pools.get(e.p); for (const i of [e.i0, e.i1]) if (!p || (e.k.startsWith("curve") && p.tokens[i] === undefined && !p["m" + i])) { let w = want.get(e.p); if (!w) want.set(e.p, (w = { k: e.k, idx: new Set() })); w.idx.add(i); } }
  } }));
  const tLoad = secs() - t1; if (want.size) { await resolve(want); for (const [p, { idx }] of want) for (const i of idx) pools.get(p)["m" + i] = true; }
  const W = new World(pools), obs = { a: [], b: [], x: [], y: [], e: [] }, found = []; let ethSum = 0, ethN = 0, vol = 0;
  for (let k = 0; k < parts.length; k++) {
    const G = got[k]; got[k] = null;
    for (const g of G) {
      const inside = g.b >= D.from; if (!inside) { W.apply(g.ev, g.b, g.i, g.h); continue; }
      const a = W.tx(g.ev, g.b, g.i, g.h, g.li); if (a) { a.d = di; a.senders = [...new Set(g.ev.filter((e) => e.s).map((e) => e.from).filter(Boolean))]; found.push(a); }
      for (const e of g.ev) if (e.s && !e.odd) { const l = W.legs(e); if (l && l[0] !== l[1] && e.a0 && e.a1) { obs.a.push(l[0]); obs.b.push(l[1]); obs.x.push(Math.abs(e.a0)); obs.y.push(Math.abs(e.a1)); obs.e.push(W.ethPx); } }
    }
    if (W.ethPx) { ethSum += W.ethPx; ethN++; } if (k % 20 === 0) await sleep(0);
  }
  await tokenMeta([...new Set([...obs.a, ...obs.b])]); D.px = prices(obs, ethSum / ethN);
  const usd = (t, v, eth) => { const d = meta.get(t)?.d, p = t === WETH ? eth : D.px.get(t)?.p; return p === undefined || d === null || d === undefined ? NaN : (v / 10 ** d) * p; };
  for (let k = 0; k < obs.a.length; k++) { const v = Math.min(...[usd(obs.a[k], obs.x[k], obs.e[k]), usd(obs.b[k], obs.y[k], obs.e[k])].filter((x) => x > 0)); if (isFinite(v) && v < 2e7) vol += v; }
  let dropped = 0; for (const a of found) { const v = a.nets.map(([t, x]) => usd(t, x, a.eth)); a.usd = v.reduce((s, x) => s + (isNaN(x) ? 0 : x), 0); if (a.kind === "N" && (v.some(isNaN) || a.usd <= 0)) { dropped++; continue; } arbs.push(a); a.id = arbs.length - 1; }
  const keep = arbs.filter((a) => a.d === di); keep.sort((a, b) => b.usd - a.usd).slice(0, 25).forEach((a) => (a.full = true)); for (const a of keep) rq.push(a);
  for (const [f, o] of W.senders) { let g = senders.get(f); if (!g) senders.set(f, (g = { n: 0, arb: 0, odd: 0, ex: [] })); g.n += o[0]; g.arb += o[1]; g.odd += o[2]; if (o[3]) g.ex.push(o[3]); }
  Object.assign(D, { eth: ethSum / ethN, ev: evs, lost, n: W.n, vol, dropped, chunks: parts.length }); days.push(D); longest = Math.max(longest, secs() - t1);
  log("ziua", D.label, "blocuri", D.from, "-", D.to, new Date(D.t0 * 1000).toISOString(), new Date(D.t1 * 1000).toISOString(), "evenimente", evs, "bucati pierdute", lost, "ETH", D.eth.toFixed(2), "volum $", Math.round(vol), JSON.stringify(W.n), "candidati", found.length, "pastrati", keep.length, "brut aproximativ $", keep.reduce((s, a) => s + a.usd, 0).toFixed(2), "fonduri", pools.size, "| in asteptare", rq.length, "|", LOGS.map((s) => `${s.host.slice(0, 14)} ${s.ok}/${s.bad}`).join(" "), "MB", Math.round(process.memoryUsage().heapUsed / 1e6), "| s citire", tLoad.toFixed(0), "total", (secs() - t1).toFixed(0));
}
log("verificari cu al doilea server", checks, "nepotriviri", JSON.stringify(mism), "fonduri V4 fara cheie", [...pools].filter(([, o]) => o.k === "v4" && !o.tokens[0]).length, JSON.stringify(failedPools));

// ---------- taxa de baza a fiecarui bloc ----------
const seg = new Map(), bf = (b) => seg.get(b >> 10)?.[b & 1023];
{ const need = new Set(); for (const D of days) for (let s = D.from >> 10; s <= D.to >> 10; s++) need.add(s); const st = await each([...need], 14, async (s) => { const r = await ask([sentio, drpc, pnode, blast], "eth_feeHistory", [hex(1024), hex((s << 10) + 1023), []], { tries: 16, ok: (r) => num(r?.oldestBlock ?? 0) === s << 10 && r.baseFeePerGas.length >= 1024 }); seg.set(s, r.baseFeePerGas.map(Number)); }); log("taxa de baza", JSON.stringify(st)); }
{ const t = arbs.length ? [0.1, 0.3, 0.5, 0.7, 0.9].map((q) => arbs[Math.floor(q * arbs.length)].b) : []; for (const b of t) { const h = await ask(HDR, "eth_getBlockByNumber", [hex(b), false]).catch(() => null); if (h && num(h.baseFeePerGas) !== bf(b)) log("ATENTIE: taxa de baza difera", b, num(h.baseFeePerGas), bf(b)); } }

// ---------- incercarile esuate: blocuri alese la intamplare, cu toate chitantele ----------
closing = true; await Promise.race([Promise.all(rworkers), (async () => { while (secs() < ALL_END - 420) await sleep(500); })()]); log("chitante", rcOk, "lipsa", rcBad, "ramase", rq.length);
const ok = arbs.filter((a) => a.to), hashes = new Map(ok.map((a) => [a.h, a])), contracts = new Map(); for (const a of ok) contracts.set(a.to, (contracts.get(a.to) ?? 0) + 1);
let seed = 20261229; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const agg = new Map(), chain = days.map(() => ({ b: 0, tx: 0, rev: 0, fee: 0, tip: 0, tipN: 0 })), missed = []; const tipsAll = [];
const swapsIn = (r) => { let n = 0; for (const l of r.logs) if (TOPIC.has(l.topics[0]) && decode(l)?.s) n++; return n; };
{ const list = []; days.forEach((D, d) => { for (let k = 0; k < SAMPLE; k++) list.push([d, D.from + Math.floor(rnd() * (D.to - D.from + 1))]); }); for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  const st = await each(list, 16, async ([d, b]) => { const R = await ask(BLK, "eth_getBlockReceipts", [hex(b)], { tries: 10 }); const c = chain[d], base = bf(b); if (base === undefined) throw new Error("fara taxa de baza"); c.b++;
    for (const r of R) { if (num(r.type) >= 100) continue; const e = num(r.effectiveGasPrice), g = num(r.gasUsed), fee = g * e / 1e18, tip = g * (e - base) / 1e18, st1 = num(r.status); c.tx++; c.fee += fee; c.tip += tip; if (!st1) c.rev++; if (tip > 0) c.tipN++; if (rnd() < 0.15) tipsAll.push(Math.round((e - base) / 1e3));
      const to = (r.to ?? "").toLowerCase(); if (!contracts.has(to)) continue; let o = agg.get(to); if (!o) agg.set(to, (o = { r: [0, 0, 0, 0], z: [0, 0, 0, 0], s: [0, 0, 0, 0], a: [0, 0, 0, 0] }));
      const ns = st1 ? swapsIn(r) : 0, k = !st1 ? "r" : hashes.has(r.transactionHash) ? "a" : ns ? "s" : "z"; o[k][0]++; o[k][1] += fee; o[k][2] += tip; o[k][3] += g;
      if (k === "s" || (k === "z" && r.logs.length > 2)) { const m = money(r, new Set(), []); if (m.mine.length && m.mine.every(([, v]) => v > 0) && missed.length < 400) missed.push([r.transactionHash, to, ns, m.mine.map(([t, v]) => [t, r7(v)]), [...new Set(r.logs.map((l) => TOPIC.get(l.topics[0]) ?? l.topics[0].slice(0, 10)))].slice(0, 12).join(",")]); } }
  }, Date.now() + Math.max(60, ALL_END - 300 - secs()) * 1000); log("blocuri la intamplare", JSON.stringify(st)); }

// ---------- concurenta: blocul intreg al arbitrajelor mari si al unora la intamplare ----------
const comp = []; { const big = [...ok].sort((a, b) => b.usd - a.usd).slice(0, 1500), pickd = new Set(big); while (pickd.size < Math.min(ok.length, 2500)) pickd.add(ok[Math.floor(rnd() * ok.length)]); const byBlock = new Map(); for (const a of pickd) { if (!byBlock.has(a.b)) byBlock.set(a.b, []); byBlock.get(a.b).push(a); }
  const st = await each([...byBlock], 16, async ([b, l]) => { const R = await ask(BLK, "eth_getBlockReceipts", [hex(b)], { tries: 10 }), base = bf(b); const x = R.map((r, i) => [i, (r.to ?? "").toLowerCase(), num(r.status), Math.round((num(r.effectiveGasPrice) - base) / 1e3), num(r.gasUsed), hashes.has(r.transactionHash) ? 2 : num(r.status) && swapsIn(r) ? 1 : 0, num(r.type)]); comp.push([b, l.map((a) => a.id), x]); }, Date.now() + Math.max(40, ALL_END - 170 - secs()) * 1000); log("blocurile arbitrajelor", JSON.stringify(st)); }

// ---------- numarul exact de tranzactii ale celor mai activi expeditori ----------
const nonce = []; { const v = new Map(); for (const a of ok) { const o = v.get(a.from) ?? [a.from, a.to, 0, 0]; o[2]++; o[3] += a.usd; v.set(a.from, o); } const top = new Set([...[...v.values()].sort((a, b) => b[2] - a[2]).slice(0, 45), ...[...v.values()].sort((a, b) => b[3] - a[3]).slice(0, 45)]);
  const st = await each([...top].flatMap((o) => days.map((D, d) => [o, D, d])), 10, async ([o, D, d]) => { const [x, y] = await Promise.all([D.from - 1, D.to].map((b) => ask([sentio, blast, nodies, tw1], "eth_getTransactionCount", [o[0], hex(b)], { tries: 8 }))); nonce.push([o[0], o[1], d, num(y) - num(x), ok.filter((a) => a.from === o[0] && a.d === d).length]); }, Date.now() + Math.max(30, ALL_END - 90 - secs()) * 1000); log("numaratori de tranzactii", JSON.stringify(st)); }

// ---------- a doua sursa de pret: DefiLlama, la amiaza fiecarei zile ----------
const llama = []; { const T = new Set([WETH, ...STABLE]); for (const a of ok) for (const [t] of [...a.nets, ...a.m.mine]) T.add(t); const l = [...T]; await tokenMeta(l); const jobs = []; days.forEach((D, d) => { llama[d] = {}; for (let i = 0; i < l.length; i += 60) jobs.push([d, Math.round((D.t0 + D.t1) / 2), l.slice(i, i + 60)]); });
  const st = await each(jobs, 4, async ([d, ts, p]) => { const r = await fetch(`https://coins.llama.fi/prices/historical/${ts}/${p.map((t) => "arbitrum:" + t).join(",")}?searchWidth=6h`, { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error("HTTP " + r.status); const j = await r.json(); for (const [k, v] of Object.entries(j.coins)) llama[d][k.slice(9).toLowerCase()] = [r7(v.price), v.confidence ?? null]; }); log("preturi DefiLlama", JSON.stringify(st), "tokenuri", l.length); }

// ---------- ce se trimite spre analiza ----------
const ix = () => { const m = new Map(), l = []; const f = (x) => { let i = m.get(x); if (i === undefined) { m.set(x, (i = l.length)); l.push(x); } return i; }; f.l = l; return f; }, ti = ix(), pi = ix(), ai = ix();
const rows = ok.map((a) => { const g = a.gap, n = g && g.n ? [g.n, g.pi === null ? null : r7(g.pi), ti(g.t), g.o === undefined ? null : a.b - g.o, g.oi ?? null, g.ox ?? 0, g.h === undefined ? null : a.b - g.h, g.hi ?? null, g.hx ?? 0] : 0, m = a.m;
  return [a.d, a.b - days[a.d].from, a.i, a.usd > 0.3 ? a.h : a.h.slice(0, 18), a.kind === "P" ? 0 : 1, r7(a.eth), ai(a.from), ai(a.to), a.gas, a.eff, bf(a.b) ?? null, a.nets.map(([t, v]) => [ti(t), r7(v)]), a.legs.map((l) => [pi(l[0]), ti(l[1]), ti(l[2]), r7(l[3]), r7(l[4])]), a.last ? [a.b - a.last.b, a.i - a.last.i, a.last.k, pi(a.last.p)] : null, a.all ? 1 : 0, a.prop ? 1 : 0, n, m.mine.map(([t, v]) => [ti(t), r7(v)]), m.need.map(([t, v]) => [ti(t), r7(v)]), m.loans.map((x) => [ai(x[0]), x[1] ? ti(norm(x[1])) : null, ...x.slice(2).map(r7)]), m.lend.map((x) => [ai(x[0]), ti(x[1]), r7(x[2]), r7(x[3])]), m.third.sort((x, y) => Math.abs(y[2]) - Math.abs(x[2])).slice(0, 5).map((x) => [ai(x[0]), ti(x[1]), r7(x[2])]), m.liq ? 1 : 0, a.gasL1]; });
const cs = new Map([...contracts].map(([c, n]) => [c, { arb: n, ...(senders.get(c) ? { multi: senders.get(c).n, m1: senders.get(c).arb, odd: senders.get(c).odd, ex: senders.get(c).ex.slice(0, 3) } : {}) }]));
dump("zile", days.map((D) => ({ ...D, px: undefined }))); dump("arbi", rows);
dump("fonduri", pi.l.map((p) => { const o = pools.get(p); return [p, o?.k ?? "?", o?.f ?? null, o?.tokens?.map((t) => (t ? ti(t) : null)) ?? [], o?.fee ?? null, o?.hook ?? null]; }));
dump("tokenuri", ti.l.map((t) => [t, meta.get(t)?.s, meta.get(t)?.d, days.map((D, d) => { const p = D.px.get(t); return [p ? r7(p.p) : null, p?.n ?? 0, p ? Math.round(p.w) : 0, llama[d]?.[t]?.[0] ?? null, llama[d]?.[t]?.[1] ?? null]; })]));
dump("adrese", ai.l); dump("incercari", { agg: [...agg], chain, tips: tipsAll, missed, sample: SAMPLE }); dump("concurenta", comp.map(([b, l, x]) => [b, l, x.map((y) => [y[0], contracts.has(y[1]) ? ai(y[1]) : -1, ...y.slice(2)])])); dump("adrese2", ai.l); dump("nonce", nonce); dump("contracte", [...cs]);
dump("brute", ok.filter((a) => a.raw).map((a) => [a.h, a.from, a.to, a.raw]));
for (const s of ALL) log(s.host, "ok", s.ok, "esuate", s.bad, "MB", (s.bytes / 1e6).toFixed(0), s.last); log("gata", ok.length, "arbitraje");
process.exitCode = 0; setTimeout(() => process.exit(0), 1500);
