// A doua masuratoare: pentru fiecare lichidare deja gasita (evenimente.json.gz): chitanta, pret la bloc, taxa de prioritate,
// momentul in care pozitia a trecut pragul, licitatiile Atlas (Chainlink SVR), incercarile esuate din jur, si cat de rare sunt zilele mari. Numai citire.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ethers, Rpc, serverList, each, dump, log, print, hex, num, sleep, T0, GAP } from "./lib.mjs";
const { FROM, REF, ev } = JSON.parse(gunzipSync(readFileSync(new URL("./evenimente.json.gz", import.meta.url)))), MIN = Number(process.env.MINUTES ?? 30), at = (m) => T0 + m * 60_000, LIMIT = at(MIN);
const POOL = "0x794a61358D6845594F94dc1DB02A252b5b4814aD", ORACLE = "0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7", MC3 = "0xcA11bde05977b3631167028862bE2a173976CA11", ATLAS = "0x8ad1aE9D97C79aA68A0a151E83ff3942f68F86C1", WETH = "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1";
const OCR = ["0xE7c522c60bA7f1b5E398D2312593713e2B19aeb0", "0xa5E1a36938769cbd5a26f5e19D8FCB379f597c83", "0xc1720A8240Dbd992d95D6c865A15e490901879B1", "0xFBe1C9F4297d509b4D0ECcbc098df7Db29DA2918", "0x6Baf4dBCCb7b7d10C0DbAEb73cefBa178bD86bba", "0xE69c5658F5143C3E5A6B7e4007C35D34F1DB3205"], STORE = "0xcFB9691908d629F8de73076cf0faA310dc65dB7E";
const id = ethers.id, low = (a) => (a ?? "").toLowerCase(), addr = (t) => "0x" + t.slice(-40).toLowerCase();
const LIQ = id("LiquidationCall(address,address,address,uint256,uint256,address,bool)"), ANSWER = id("AnswerUpdated(int256,uint256,uint256)"), TRANSFER = id("Transfer(address,address,uint256)"), WDEP = id("Deposit(address,uint256)"), WOUT = id("Withdrawal(address,uint256)");
const I = new ethers.Interface(["function getReservesList() view returns(address[])", "function getAssetsPrices(address[]) view returns(uint256[])", "function getUserAccountData(address) view returns(uint256,uint256,uint256,uint256,uint256,uint256)", "function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns((bool success,bytes returnData)[])"]);
const enc = (f, a = []) => I.encodeFunctionData(f, a), dec = (f, d) => I.decodeFunctionResult(f, d);

const rpc = new Rpc(await serverList());
await each(rpc.all, 60, async (s) => { try { if (num(await rpc.send(s, "eth_chainId", [], 7000)) !== 42161) throw new Error("alta retea"); s.head = num(await rpc.send(s, "eth_blockNumber", [], 7000)); } catch (e) { s.dead = true; } });
const alive = rpc.all.filter((s) => !s.dead);
await each(alive, 60, async (s) => {
  for (const d of [0.01, 31, 60]) for (let k = 0; k < 2; k++) { try { const r = await rpc.send(s, "eth_call", [{ to: ORACLE, data: enc("getAssetsPrices", [[WETH]]) }, hex(REF - Math.round(d * 310_000))], 10_000); if (r && r.length > 66) s.arch = d; break; } catch (e) { if (k) return; await sleep(900); } }
});
await each(alive, 60, async (s) => { for (const n of [10_000, 1_000_000]) for (let k = 0; k < 2; k++) { try { await rpc.send(s, "eth_getLogs", [{ address: POOL, topics: [LIQ], fromBlock: hex(REF - n + 1), toBlock: hex(REF) }], 20_000); s.range = n; break; } catch (e) { if (k) return; await sleep(900); } } });
for (const s of alive) { s.fails = 0; s.off = 0; s.gap = GAP; }
const any = () => true, deep = (s) => s.arch >= 31, shallow = (s) => s.arch < 31, wide = (n) => (s) => s.range >= n;
log("arhiva:", alive.filter(deep).map((s) => s.host).join(", ")); log("jurnale 10k:", alive.filter(wide(1e4)).map((s) => s.host + (s.range >= 1e6 ? "*" : "")).join(", ")); log("altele:", alive.filter((s) => shallow(s) && !s.range).map((s) => s.host).join(", "));

const lite = async (m, p, o = {}) => { try { return await rpc.call(m, p, { ...o, can: shallow, tries: 7 }); } catch { return rpc.call(m, p, { ...o, can: any }); } }; // serverele cu arhiva raman libere pentru praguri
const addrs = [], ai = new Map(), topics = [], ti = new Map(), A = (a) => { a = low(a); let i = ai.get(a); if (i === undefined) { i = addrs.length; addrs.push(a); ai.set(a, i); } return i; }, TP = (t) => { let i = ti.get(t); if (i === undefined) { i = topics.length; topics.push(t); ti.set(t, i); } return i; };
const evBlocks = [...new Set(ev.map((e) => e.b))], heads = {};
const head = async (b) => { if (!heads[b]) { const r = await rpc.call("eth_getBlockByNumber", [hex(b), false], { can: any }); heads[b] = [num(r.timestamp), num(r.baseFeePerGas ?? 0), r.transactions.length]; } return heads[b]; };

// ---------- chitantele lichidarilor ----------
const NOISE = new Set(["Approval(address,address,uint256)", "ReserveDataUpdated(address,uint256,uint256,uint256,uint256,uint256)", "Sync(uint112,uint112)", "Mint(address,address,uint256,uint256,uint256)", "Burn(address,address,uint256,uint256,uint256)", "ReserveUsedAsCollateralDisabled(address,address)", "ReserveUsedAsCollateralEnabled(address,address)", "BalanceTransfer(address,address,uint256,uint256)", "Swap(address,address,int256,int256,uint160,uint128,int24)"].map(id));
async function receipts() {
  const txs = [...new Set(ev.map((e) => e.tx))], rec = {}, seen = {};
  const st = await each(txs, 48, async (h) => {
    const r = await rpc.call("eth_getTransactionReceipt", [h], { can: any });
    rec[h] = [A(r.from), r.to ? A(r.to) : -1, num(r.gasUsed), num(r.gasUsedForL1 ?? 0), num(r.effectiveGasPrice), num(r.transactionIndex), num(r.type ?? 0), r.timeboosted === true ? 1 : r.timeboosted === false ? 0 : -1, r.logs.map((l) => { const t = l.topics[0] ?? "0x"; seen[t] = (seen[t] || 0) + 1;
      if (t === TRANSFER && l.topics.length === 3) return [0, A(l.address), A(addr(l.topics[1])), A(addr(l.topics[2])), BigInt(l.data === "0x" ? 0 : l.data.slice(0, 66)).toString()];
      if ((t === WDEP || t === WOUT) && low(l.address) === low(WETH)) return [t === WDEP ? 1 : 2, A(addr(l.topics[1])), BigInt(l.data).toString()];
      if (t === LIQ || NOISE.has(t)) return [3, TP(t)];
      return [4, TP(t), A(l.address), l.topics.slice(1).map((x) => (x.startsWith("0x000000000000000000000000") ? A(addr(x)) : x.replace(/^0x0+/, "0x"))), low(l.address) === low(ATLAS) || t === ANSWER ? l.data : l.data.slice(0, 194)]; })];
  }, at(6));
  log(`chitante ${st.done}/${txs.length}`, st.errs);
  dump("REC", { rec, addrs, topics }); for (const [t, n] of Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 45)) print(`TOPIC ${t} ${n}`);
  return rec;
}
// ---------- preturile tuturor activelor la blocul lichidarii ----------
async function prices() {
  const list = [...dec("getReservesList", await rpc.call("eth_call", [{ to: POOL, data: enc("getReservesList") }, "latest"], { can: any }))[0]].map(low), px = {};
  const st = await each(evBlocks, 30, async (b) => { px[b] = dec("getAssetsPrices", await rpc.call("eth_call", [{ to: ORACLE, data: enc("getAssetsPrices", [list]) }, hex(b)], { can: deep }))[0].map(Number); await head(b); }, at(12));
  log(`preturi la bloc ${st.done}/${evBlocks.length}`, st.errs); dump("PX", { list, px });
}
// ---------- primul bloc in care factorul de sanatate a fost sub 1 (cautare pe grupuri: o citire pentru toti utilizatorii aceluiasi bloc) ----------
async function thresholds() {
  const m = new Map(); for (const e of ev) m.set(e.u + e.b, { u: e.u, b: e.b }); const all = [...m.values()], ONE = 10n ** 18n, FLOOR = FROM - 310_000 * 20; let act = all, calls = 0, round = 0, stuck = 0;
  const probe = (o) => { if (o.lo === undefined) return o.b - 1; if (o.hi === undefined) { const s = 4 ** o.k; return o.k < 2 ? o.lo - s : Math.floor((o.lo - 1) / s) * s; } for (let z = 2 ** 26; z >= 1; z /= 2) { const q = Math.floor((o.lo - 1) / z) * z; if (q > o.hi) return q; } };
  while (act.length && Date.now() < at(MIN - 5)) {
    const g = new Map(); for (const o of act) { const p = probe(o); if (!g.has(p)) g.set(p, []); g.get(p).push(o); }
    const jobs = []; for (const [p, l] of g) for (let i = 0; i < l.length; i += 24) jobs.push([p, l.slice(i, i + 24)]);
    const st = await each(jobs, 56, async ([p, l]) => {
      calls++; const r = dec("aggregate3", await rpc.call("eth_call", [{ to: MC3, data: enc("aggregate3", [l.map((o) => ({ target: POOL, allowFailure: true, callData: enc("getUserAccountData", [o.u]) }))]) }, hex(p)], { can: deep, timeout: 12_000 }))[0];
      l.forEach((o, i) => {
        if (!r[i].success) { o.err = (o.err ?? 0) + 1; if (o.err > 3) o.x = 0; return; }
        const v = dec("getUserAccountData", r[i].returnData), under = v[5] < ONE;
        if (o.lo === undefined) { o.c = Math.round(Number(v[0]) / 1e6) / 100; o.d = Math.round(Number(v[1]) / 1e6) / 100; o.h = v[5] > 10n ** 24n ? 999 : Number(v[5]) / 1e18; if (under) { o.lo = p; o.k = 0; } else o.x = o.b; return; }
        if (under) { o.lo = p; o.k++; if (o.hi === undefined && p < FLOOR) o.x = -p; } else o.hi = p;
        if (o.hi !== undefined && o.lo - o.hi === 1) o.x = o.lo;
      });
    }, at(MIN - 5));
    stuck = st.done ? 0 : stuck + 1; if (stuck > 4) { log("prag: serverele nu mai raspund"); break; } if (stuck) await sleep(15_000);
    act = act.filter((o) => o.x === undefined); if (round++ % 4 === 0 || !act.length) log(`prag, runda ${round}: ${jobs.length} citiri, ramase ${act.length}/${all.length}`, st.errs);
  }
  log(`praguri: gasite ${all.length - act.length}/${all.length}, citiri ${calls}`); dump("HF", all.map((o) => [o.u, o.b, o.x ?? null, o.c, o.d, o.h, o.lo ?? null]));
  // actualizarile de pret Chainlink din blocul pragului si din cele 45 s dinainte
  const xs = [...new Set(all.filter((o) => o.x > 0).map((o) => o.x))], upd = {}, W = 160;
  const st = await each(xs, 30, async (x) => {
    const [a, b] = await Promise.all([rpc.call("eth_getLogs", [{ address: OCR, topics: [ANSWER], fromBlock: hex(x - W), toBlock: hex(x) }], { can: wide(1e4) }), rpc.call("eth_getLogs", [{ address: STORE, fromBlock: hex(x), toBlock: hex(x) }], { can: wide(1e4) })]);
    upd[x] = [a.map((l) => [num(l.blockNumber) - x, OCR.findIndex((o) => low(o) === low(l.address)), num(l.transactionIndex)]), b.map((l) => [num(l.transactionIndex), l.topics[0].slice(0, 10), (l.topics[1] ?? "").slice(0, 12)])]; await head(x);
  }, at(MIN - 2));
  log(`actualizari in jurul pragului ${st.done}/${xs.length}`, st.errs); dump("UPD", upd);
}
// ---------- incercari esuate: in blocul lichidarii si in urmatorul ----------
async function attempts(recP) {
  const rec = await recP, won = new Set(Object.keys(rec)), bots = new Set(), skip = new Set([low(ATLAS), low(POOL)]);
  for (const e of ev) bots.add(e.l); for (const r of Object.values(rec)) if (r[1] >= 0) bots.add(addrs[r[1]]); for (const s of skip) bots.delete(s);
  const near = new Map(); for (const e of ev) for (const b of [e.b, e.b + 1]) { if (!near.has(b)) near.set(b, new Set()); near.get(b).add(e.u.slice(2)); }
  const list = [...near.keys()].sort((x, y) => (id("" + x) < id("" + y) ? -1 : 1)), out = [], info = {}; // ordine intamplatoare: un rezultat partial ramane nepartinitor
  const st = await each(list, 26, async (b) => {
    const q = hex(b), [full, rc] = await Promise.all([lite("eth_getBlockByNumber", [q, true], { timeout: 25_000 }), lite("eth_getBlockReceipts", [q], { timeout: 25_000 })]), us = near.get(b), bf = num(full.baseFeePerGas ?? 0); let tips = 0, n = 0; const by = new Map(rc.map((r) => [r.transactionHash, r]));
    for (const t of full.transactions) { const r = by.get(t.hash); if (!r) continue; n++; tips += Math.max(0, num(r.effectiveGasPrice) - bf) * num(r.gasUsed); if (won.has(t.hash)) continue; const d = low(t.input), to = low(t.to); let u = 0; if (d.length > 74) for (const x of us) if (d.includes(x)) { u = 1; break; }
      if (u || bots.has(to)) out.push([b, num(r.transactionIndex), A(t.from), A(to || ethers.ZeroAddress), num(r.status), num(r.gasUsed), num(r.effectiveGasPrice), u, r.logs.length, d.slice(0, 10), bf, r.logs.some((l) => l.topics[0] === LIQ) ? 1 : 0]); }
    info[b] = [n, bf, tips];
  }, at(MIN - 3));
  log(`blocuri cautate pentru incercari ${st.done}/${list.length}, tranzactii gasite ${out.length}`, st.errs); dump("ATT", { out, info, addrs });
  return rec;
}
// ---------- Atlas: toate licitatiile din perioada ----------
async function atlas() {
  const parts = []; for (let a = FROM; a <= REF; a += 10_000) parts.push([a, Math.min(REF, a + 9_999)]); const got = [], tn = {};
  const st = await each(parts, 14, async ([a, b]) => { for (const l of await rpc.call("eth_getLogs", [{ address: ATLAS, fromBlock: hex(a), toBlock: hex(b) }], { can: wide(1e4), timeout: 30_000, tries: 25 })) { tn[l.topics[0]] = (tn[l.topics[0]] || 0) + 1; got.push([num(l.blockNumber), num(l.transactionIndex), l.topics[0].slice(2, 10), l.topics.slice(1).map((x) => "0x" + x.replace(/^0x0+/, "")), l.data.slice(2, 2 + 64 * 8)]); } }, at(MIN - 4));
  log(`Atlas ${ATLAS}: bucati citite ${st.done}/${parts.length}, evenimente ${got.length}`, st.errs, tn); print("ATLAS exemplu " + JSON.stringify(got.slice(0, 6)));
  const d = {}, dd = (x) => (d[x] ??= Object.keys(d).length); dump("ATL", { rows: got.sort((x, y) => x[0] - y[0] || x[1] - y[1]).map((g) => [g[0], g[1], g[2], g[3].map((x) => (x.length > 30 ? dd(x) : x)), g[4].match(/.{1,64}/g)?.map((w) => { const v = w.replace(/^0+/, ""); return v.length > 30 ? dd("0x" + v) : v; }) ?? []]), dict: Object.keys(d) });
}
// ---------- cat de rare sunt zilele mari: numarul de lichidari pe zi in cele 150 de zile dinainte ----------
async function longer() {
  const SPAN = 1_000_000, parts = []; for (let k = 0; k < 47; k++) parts.push([FROM - (k + 1) * SPAN, FROM - 1 - k * SPAN]); const got = new Map(), diff = [];
  const st = await each(parts, 6, async ([a, b]) => { const q = [{ address: POOL, topics: [LIQ], fromBlock: hex(a), toBlock: hex(b) }], one = await rpc.callOn("eth_getLogs", q, { can: wide(1e6), timeout: 45_000, tries: 14 }), two = await rpc.callOn("eth_getLogs", q, { can: wide(1e6), not: [one.s], timeout: 45_000, tries: 8 }).catch(() => null); if (!two || two.r.length !== one.r.length) diff.push([a, one.r.length, two?.r.length ?? null]); for (const l of [...one.r, ...(two?.r ?? [])]) got.set(l.transactionHash + l.logIndex, l); }, at(MIN - 4));
  const G = 100_000, grid = []; for (let b = FROM - 47 * SPAN; b <= FROM; b += G) grid.push(b); await each(grid, 16, async (b) => { await head(b); }, at(MIN - 3));
  const time = (b) => { const a = Math.floor((b - grid[0]) / G) * G + grid[0], x = heads[a], y = heads[a + G]; return x && y ? x[0] + ((b - a) / G) * (y[0] - x[0]) : 0; }, day = {};
  for (const l of got.values()) { const k = new Date(time(num(l.blockNumber)) * 1000).toISOString().slice(0, 10), x = (day[k] ??= [0, {}]), dt = addr(l.topics[2]); x[0]++; x[1][dt] = (BigInt(x[1][dt] ?? 0) + BigInt(l.data.slice(0, 66))).toString(); }
  log(`inainte: ${st.done}/${parts.length} bucati, evenimente ${got.size}, necitite de doua servere sau diferite: ${JSON.stringify(diff)}`, st.errs); log("de la", new Date((heads[grid[0]]?.[0] ?? 0) * 1000).toISOString()); dump("LONG", day);
}
// ---------- cine sunt: tranzactii trimise de fiecare adresa in perioada ----------
async function people(recP) {
  const rec = await recP, eoa = [...new Set(Object.values(rec).map((r) => addrs[r[0]]))], who = {}; await sleep(Number(process.env.WAIT ?? 200_000));
  const st = await each(eoa, 12, async (a) => { const [n0, n1, b0, b1] = await Promise.all([rpc.call("eth_getTransactionCount", [a, hex(FROM)], { can: deep }), rpc.call("eth_getTransactionCount", [a, hex(REF)], { can: deep }), rpc.call("eth_getBalance", [a, hex(FROM)], { can: deep }), rpc.call("eth_getBalance", [a, hex(REF)], { can: deep })]); who[a] = [num(n0), num(n1), Number(BigInt(b0)) / 1e18, Number(BigInt(b1)) / 1e18]; }, at(MIN - 2));
  log(`adrese ${st.done}/${eoa.length}`, st.errs); dump("WHO", who);
}
const recP = receipts(), names = ["chitante", "preturi", "praguri", "incercari", "atlas", "inainte", "adrese"];
const res = await Promise.allSettled([recP, prices(), recP.then(() => sleep(1000)).then(thresholds), attempts(recP), atlas(), longer(), people(recP)]); res.forEach((r, i) => { if (r.status === "rejected") log("EROARE", names[i], String(r.reason?.stack ?? r.reason).slice(0, 400)); });
await each(evBlocks.filter((b) => !heads[b]), 30, head, at(MIN)); dump("HEAD", heads);
log("servere:", alive.map((s) => [s.host, s.ok, s.bad, Math.round(s.lat), s.last, Object.keys(s.no)]));
log("gata"); process.exit(0);
