// Lichidarile Aave V3 pe Arbitrum One: cine le ia, cat castiga, cat de repede. Numai citire.
import { ethers, Rpc, serverList, each, dump, log, hex, num, sleep, T0 } from "./lib.mjs";
const env = process.env, DAYS = Number(env.DAYS ?? 30), LIMIT = T0 + Number(env.MINUTES ?? 20) * 60_000, STAGE = env.STAGE ?? "tot";
const POOL = "0x794a61358D6845594F94dc1DB02A252b5b4814aD", PROVIDER = "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb", WETH = "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", MC3 = "0xcA11bde05977b3631167028862bE2a173976CA11", LANE = "0x5fcb496a31b7AE91e7c9078Ec662bd7A55cd3079";
const id = ethers.id, low = (a) => a.toLowerCase(), addr = (t) => "0x" + t.slice(-40).toLowerCase(), coder = ethers.AbiCoder.defaultAbiCoder();
const LIQ = id("LiquidationCall(address,address,address,uint256,uint256,address,bool)"), ANSWER = id("AnswerUpdated(int256,uint256,uint256)"), TRANSFER = id("Transfer(address,address,uint256)"), WDEP = id("Deposit(address,uint256)"), WOUT = id("Withdrawal(address,uint256)");
const I = new ethers.Interface(["function getPriceOracle() view returns(address)", "function getPoolDataProvider() view returns(address)", "function getAssetsPrices(address[]) view returns(uint256[])", "function getAssetPrice(address) view returns(uint256)", "function getSourceOfAsset(address) view returns(address)", "function getReservesList() view returns(address[])", "function getConfiguration(address) view returns(uint256)", "function getUserAccountData(address) view returns(uint256,uint256,uint256,uint256,uint256,uint256)", "function getReserveTokensAddresses(address) view returns(address,address,address)", "function RESERVE_TREASURY_ADDRESS() view returns(address)", "function symbol() view returns(string)", "function decimals() view returns(uint8)", "function description() view returns(string)", "function typeAndVersion() view returns(string)", "function aggregator() view returns(address)", "function ASSET_TO_USD_AGGREGATOR() view returns(address)", "function BASE_TO_USD_AGGREGATOR() view returns(address)", "function ASSET_TO_PEG() view returns(address)", "function PEG_TO_BASE() view returns(address)", "function latestAnswer() view returns(int256)", "function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns((bool success,bytes returnData)[])"]);
const enc = (f, a = []) => I.encodeFunctionData(f, a), dec = (f, d) => I.decodeFunctionResult(f, d);

const rpc = new Rpc(await serverList());
log("servere de incercat:", rpc.all.length);

// ---------- 1. ce poate fiecare server ----------
let ORACLE = "0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7", REF = 0;
const once = (s, m, p, t = 7000) => rpc.send(s, m, p, t), raw = async (s, m, p, t) => { try { return await once(s, m, p, t); } catch (e) { if (!/429|rate|too many|capacity|busy|timeout|aborted|fetch failed/i.test(e.message)) throw e; await sleep(1200); return once(s, m, p, t); } };
await each(rpc.all, 60, async (s) => { try { if (num(await raw(s, "eth_chainId", [])) !== 42161) throw new Error("alta retea"); const t = Date.now(); s.head = num(await raw(s, "eth_blockNumber", [])); s.ms = Date.now() - t; } catch (e) { s.dead = true; s.last = e.message.slice(0, 90); } });
const heads = rpc.all.filter((s) => !s.dead).map((s) => s.head).sort((a, b) => a - b);
if (!heads.length) { log("niciun server nu raspunde"); process.exit(1); }
const top = heads[Math.floor(heads.length / 2)]; for (const s of rpc.all) if (!s.dead && Math.abs(s.head - top) > 40_000) { s.dead = true; s.last = `in urma: ${s.head}`; }
REF = top - 1200; // toate serverele vii au deja blocul
await each(rpc.all.filter((s) => !s.dead), 60, async (s) => {
  for (const n of [1_000, 10_000, 100_000, 500_000, 2_000_000, 10_400_000]) {
    try { const r = await raw(s, "eth_getLogs", [{ address: POOL, topics: [LIQ], fromBlock: hex(REF - n + 1), toBlock: hex(REF) }], 25_000); s.range = n; s.found = r.length; if (r.length) { s.new = r.at(-1).transactionHash; s.old = r[0].transactionHash; } s.logTs = !!r[0]?.blockTimestamp; } catch (e) { s.logErr = e.message.slice(0, 70); break; }
  }
  for (const d of [0.01, 1, 7, 15, 31, 90]) { try { const r = await raw(s, "eth_call", [{ to: ORACLE, data: enc("getAssetPrice", [WETH]) }, hex(REF - Math.round(d * 345_600))], 10_000); if (!r || r.length !== 66) throw new Error("gol"); s.arch = d; } catch (e) { s.archErr = e.message.slice(0, 60); break; } }
});
const alive = rpc.all.filter((s) => !s.dead);
{ // receipt: exista campul timeboosted, si pentru tranzactii vechi?
  const nw = alive.find((s) => s.new)?.new, od = alive.sort((a, b) => b.range - a.range).find((s) => s.old)?.old;
  await each(alive, 60, async (s) => { for (const [k, h] of [["tbNew", nw], ["tbOld", od]]) if (h) try { const r = await raw(s, "eth_getTransactionReceipt", [h], 10_000); s[k] = r ? ("timeboosted" in r ? String(r.timeboosted) : "lipsa") : "null"; s.rc = r ? 1 : s.rc; } catch (e) { s[k] = "err"; } });
}
console.log("SERVER | ms | logs max (gasite) | arhiva zile | timeboosted nou/vechi | erori");
for (const s of rpc.all.sort((a, b) => a.dead - b.dead || b.range - a.range)) console.log(s.dead ? `x ${s.host} | ${s.last}` : `${s.host} | ${s.ms} | ${s.range} (${s.found}) | ${s.arch} | ${s.tbNew}/${s.tbOld} | L:${s.logErr ?? "-"} A:${s.archErr ?? "-"}`);

// ---------- 2. intervalul: zile UTC intregi ----------
const any = () => true, deep = (s) => s.arch >= Math.min(DAYS, 31), semi = (s) => s.arch >= 7;
const blocks = new Map();
async function block(n) { let b = blocks.get(n); if (!b) { const r = await rpc.call("eth_getBlockByNumber", [hex(n), false], { can: any }); b = [num(r.timestamp), num(r.baseFeePerGas ?? 0), r.transactions.length]; blocks.set(n, b); } return b; }
async function blockAt(ts, lo, hi) { while (hi - lo > 1) { const m = Math.floor((lo + hi) / 2); if ((await block(m))[0] < ts) lo = m; else hi = m; } return hi; }
const refTs = (await block(REF))[0], dayStart = Math.floor(refTs / 86400) * 86400, FROM = await blockAt(dayStart - DAYS * 86400, REF - Math.round((DAYS + 2) * 345_600 * 1.5), REF);
log(`interval: blocurile ${FROM}..${REF}, ${new Date((await block(FROM))[0] * 1000).toISOString()} .. ${new Date(refTs * 1000).toISOString()}; ${(REF - FROM) / (refTs - (await block(FROM))[0])} blocuri/s`);

// ---------- 3. evenimentele, citite de doua ori de pe servere diferite ----------
async function readLogs(filter, from, to, { size, twice = false, until = LIMIT }) {
  const parts = []; for (let a = from; a <= to; a += size) parts.push({ a, b: Math.min(to, a + size - 1) });
  const out = new Map(), key = (l) => l.transactionHash + num(l.logIndex);
  const st = await each(parts, 24, async (p) => {
    const q = [{ ...filter, fromBlock: hex(p.a), toBlock: hex(p.b) }], can = (s) => s.range >= size;
    const one = await rpc.callOn("eth_getLogs", q, { can, timeout: 30_000, tries: 30 }); const sets = [one]; p.s = [one.s.host]; p.n = [one.r.length];
    if (twice) { const two = await rpc.callOn("eth_getLogs", q, { can, not: [one.s], timeout: 30_000, tries: 30 }); sets.push(two); p.s.push(two.s.host); p.n.push(two.r.length);
      if (one.r.length !== two.r.length) { const three = await rpc.callOn("eth_getLogs", q, { can, not: [one.s, two.s], timeout: 30_000, tries: 30 }).catch(() => null); if (three) { sets.push(three); p.s.push(three.s.host); p.n.push(three.r.length); } p.diff = true; } }
    for (const { r } of sets) for (const l of r) out.set(key(l), l);
    p.done = true;
  }, until);
  return { logs: [...out.values()].sort((x, y) => num(x.blockNumber) - num(y.blockNumber) || num(x.logIndex) - num(y.logIndex)), parts, st };
}
const sizeFor = (n) => [2_000_000, 500_000, 100_000, 10_000, 1_000].find((z) => alive.filter((s) => s.range >= z).length >= n) ?? 1000;
const size = sizeFor(3), L = await readLogs({ address: POOL, topics: [LIQ] }, FROM, REF, { size, twice: true });
{
  const p = L.parts, holes = []; let next = FROM; for (const x of p) { if (!x.done) holes.push(`${x.a}-${x.b} necitit`); if (x.a !== next) holes.push(`${next}-${x.a - 1} sarit`); next = x.b + 1; } if (next !== REF + 1) holes.push("capat");
  const sum = p.reduce((t, x) => t + (x.done ? x.b - x.a + 1 : 0), 0), hosts = {}; for (const x of p) for (const h of x.s ?? []) hosts[h] = (hosts[h] || 0) + 1;
  log(`ACOPERIRE: ${p.length} bucati de ${size} blocuri, ${sum} blocuri citite din ${REF - FROM + 1}, goluri: ${holes.length ? holes.join("; ") : "0"}; bucati citite de 2 servere diferite: ${p.filter((x) => x.s?.length >= 2).length}; diferente intre servere: ${p.filter((x) => x.diff).length}; evenimente: ${L.logs.length}; servere: ${JSON.stringify(hosts)}; erori ${JSON.stringify(L.st.errs)}`);
  for (const x of p.filter((x) => x.diff)) log(`diferenta ${x.a}-${x.b}: ${x.s} -> ${x.n}`);
}
const ev = L.logs.map((l) => { const [debt, coll, who, aTok] = coder.decode(["uint256", "uint256", "address", "bool"], l.data); return { b: num(l.blockNumber), tx: l.transactionHash, i: num(l.logIndex), c: addr(l.topics[1]), d: addr(l.topics[2]), u: addr(l.topics[3]), dv: debt.toString(), cv: coll.toString(), l: low(who), a: aTok ? 1 : 0 }; });
const perDay = {}; for (const e of ev) { const d = new Date(((await block(e.b).catch(() => [0]))[0]) * 1000).toISOString().slice(0, 10); perDay[d] = (perDay[d] || 0) + 1; if (Date.now() > LIMIT) break; }
log("evenimente pe zi:", JSON.stringify(perDay));
dump("EV", { FROM, REF, ev });

// ---------- 4. activele Aave si sursele de pret ----------
async function mc(calls, tag = REF, can = any) { const out = []; for (let i = 0; i < calls.length; i += 120) { const part = calls.slice(i, i + 120), r = await rpc.call("eth_call", [{ to: MC3, data: enc("aggregate3", [part.map(([t, d]) => ({ target: t, allowFailure: true, callData: d }))]) }, hex(tag)], { can, timeout: 25_000 }); out.push(...dec("aggregate3", r)[0]); } return out; }
const val = (r, f) => { try { return r.success && r.returnData !== "0x" ? dec(f, r.returnData)[0] : null; } catch { return null; } };
const reserves = {}; let TREASURY = null;
try {
  const [o, dp, list] = await mc([[PROVIDER, enc("getPriceOracle")], [PROVIDER, enc("getPoolDataProvider")], [POOL, enc("getReservesList")]]); ORACLE = val(o, "getPriceOracle"); const DP = val(dp, "getPoolDataProvider"), assets = [...val(list, "getReservesList")];
  const r = await mc(assets.flatMap((a) => [[a, enc("symbol")], [a, enc("decimals")], [ORACLE, enc("getSourceOfAsset", [a])], [POOL, enc("getConfiguration", [a])], [DP, enc("getReserveTokensAddresses", [a])], [ORACLE, enc("getAssetPrice", [a])]]));
  for (const [i, a] of assets.entries()) { const q = r.slice(i * 6, i * 6 + 6), cfg = val(q[3], "getConfiguration") ?? 0n; reserves[low(a)] = { s: val(q[0], "symbol"), dec: Number(val(q[1], "decimals")), src: val(q[2], "getSourceOfAsset"), lt: Number((cfg >> 16n) & 0xffffn), bonus: Number((cfg >> 32n) & 0xffffn), fee: Number((cfg >> 152n) & 0xffffn), at: val(q[4], "getReserveTokensAddresses"), px: Number(val(q[5], "getAssetPrice") ?? 0n) / 1e8 }; }
  TREASURY = val((await mc([[Object.values(reserves)[0].at, enc("RESERVE_TREASURY_ADDRESS")]]))[0], "RESERVE_TREASURY_ADDRESS");
  // lantul surselor de pret: sursa, sursa ei, agregatorul
  const info = new Map(), F = ["description", "typeAndVersion", "aggregator", "ASSET_TO_USD_AGGREGATOR", "BASE_TO_USD_AGGREGATOR", "ASSET_TO_PEG", "PEG_TO_BASE"]; let level = [...new Set(Object.values(reserves).map((x) => x.src))];
  for (let d = 0; d < 4 && level.length; d++) { const q = await mc(level.flatMap((a) => F.map((f) => [a, enc(f)]))), nextL = new Set(); level.forEach((a, i) => { const v = F.map((f, k) => val(q[i * F.length + k], f)); info.set(a, v); for (const x of v.slice(2)) if (x && !info.has(x) && x !== ethers.ZeroAddress) nextL.add(x); }); level = [...nextL]; }
  const text = (a, d = 0) => { const v = info.get(a); if (!v || d > 4) return a; return `${a.slice(0, 10)} "${v[0] ?? ""}" ${v[1] ? "[" + v[1] + "]" : ""}` + v.slice(2).filter(Boolean).map((x) => " > " + text(x, d + 1)).join(""); };
  log(`oracol ${ORACLE}, trezorerie ${TREASURY}, active ${assets.length}`);
  for (const [a, x] of Object.entries(reserves)) console.log(`ACTIV ${x.s} ${a.slice(0, 10)} dec ${x.dec} prag ${x.lt} bonus ${x.bonus} taxa ${x.fee} pret ${x.px} | ${text(x.src)}`);
  dump("RES", { ORACLE, TREASURY, reserves, info: Object.fromEntries(info) });
} catch (e) { log("activele nu s-au putut citi:", e.message); }

// ---------- 5. fiecare lichidare: chitanta, bloc, preturi ----------
const txs = [...new Set(ev.map((e) => e.tx))], rec = new Map(), tb = {}, topicsSeen = {}, addrs = [], ai = new Map(), topicList = [], ti = new Map();
const A = (a) => { a = low(a); let i = ai.get(a); if (i === undefined) { i = addrs.length; addrs.push(a); ai.set(a, i); } return i; }, TP = (t) => { let i = ti.get(t); if (i === undefined) { i = topicList.length; topicList.push(t); ti.set(t, i); } return i; };
const NOISE = new Set(["Approval(address,address,uint256)", "ReserveDataUpdated(address,uint256,uint256,uint256,uint256,uint256)", "Sync(uint112,uint112)", "Mint(address,address,uint256,uint256,uint256)", "Burn(address,address,uint256,uint256,uint256)", "ReserveUsedAsCollateralDisabled(address,address)", "ReserveUsedAsCollateralEnabled(address,address)", "BalanceTransfer(address,address,uint256,uint256)", "Swap(address,address,int256,int256,uint160,uint128,int24)"].map(id));
let sampleShown = 0;
const s5 = await each(txs, 48, async (h) => {
  const { r, s } = await rpc.callOn("eth_getTransactionReceipt", [h], { can: any });
  const f = "timeboosted" in r ? String(r.timeboosted) : "lipsa"; (tb[s.host] ??= {})[f] = (tb[s.host][f] || 0) + 1;
  const logs = r.logs.map((l) => { const t0 = l.topics[0]; topicsSeen[t0] = (topicsSeen[t0] || 0) + 1;
    if (t0 === TRANSFER && l.topics.length === 3) return [0, A(l.address), A(addr(l.topics[1])), A(addr(l.topics[2])), BigInt(l.data === "0x" ? 0 : l.data.slice(0, 66)).toString()];
    if ((t0 === WDEP || t0 === WOUT) && low(l.address) === low(WETH)) return [t0 === WDEP ? 1 : 2, A(addr(l.topics[1])), BigInt(l.data).toString()];
    if (NOISE.has(t0)) return [3, TP(t0), A(l.address)];
    return [4, TP(t0 ?? "0x"), A(l.address), l.topics.slice(1).map((x) => x.replace(/^0x0+/, "0x")), l.data.length > 1400 ? l.data.slice(0, 1400) + "+" : l.data]; });
  rec.set(h, { f: A(r.from), t: r.to ? A(r.to) : -1, g: num(r.gasUsed), g1: num(r.gasUsedForL1 ?? 0), p: num(r.effectiveGasPrice), x: num(r.transactionIndex), ty: num(r.type ?? 0), tb: f, logs });
  if (sampleShown < 1) { sampleShown++; console.log("CHITANTA " + JSON.stringify({ ...r, logsBloom: undefined, logs: r.logs.length })); }
}, LIMIT);
log(`chitante ${rec.size}/${txs.length}`, JSON.stringify(s5.errs), "timeboosted pe servere:", JSON.stringify(tb));
const evBlocks = [...new Set(ev.map((e) => e.b))]; const s5b = await each(evBlocks, 48, async (b) => { await block(b); }, LIMIT);
const px = {}, s5c = await each(ev, 48, async (e) => { const r = await rpc.call("eth_call", [{ to: ORACLE, data: enc("getAssetsPrices", [[e.c, e.d, WETH]]) }, hex(e.b)], { can: deep }); e.p = dec("getAssetsPrices", r)[0].map((x) => Number(x)); }, LIMIT);
log(`blocuri ${s5b.done}, preturi la bloc ${s5c.done}/${ev.length}`, JSON.stringify(s5c.errs));

// ---------- 6. de cand putea fi lichidata pozitia: primul bloc cu factorul de sanatate sub 1 ----------
const hfMemo = new Map(), ONE = 10n ** 18n;
function acct(u, b) { const k = u + b; let p = hfMemo.get(k); if (!p) { p = rpc.call("eth_call", [{ to: POOL, data: enc("getUserAccountData", [u]) }, hex(b)], { can: deep }).then((r) => { const v = dec("getUserAccountData", r); return { hf: v[5], c: Number(v[0]) / 1e8, d: Number(v[1]) / 1e8 }; }); hfMemo.set(k, p); p.catch(() => hfMemo.delete(k)); } return p; }
const pairs = new Map(); for (const e of ev) { const k = e.u + e.b; if (!pairs.has(k)) pairs.set(k, { u: e.u, b: e.b }); }
const order = [...pairs.values()].sort((x, y) => (id(x.u + x.b) < id(y.u + y.b) ? -1 : 1)); // ordine intamplatoare, ca un rezultat partial sa fie nepartinitor
const FLOOR = FROM - 345_600 * 20; let calls = 0;
const s6 = await each(order, 40, async (o) => {
  const under = async (b) => { calls++; return (await acct(o.u, b)).hf < ONE; };
  const before = await acct(o.u, o.b - 1); o.c = Math.round(before.c * 100) / 100; o.d = Math.round(before.d * 100) / 100; o.h = before.hf > 10n ** 30n ? 1e9 : Number(before.hf) / 1e18;
  if (before.hf >= ONE) { o.x = o.b; return; }
  let lo = o.b - 1, step = 1, hi = null; // lo: sub 1
  while (hi === null) { const p = lo - step; if (p < FLOOR) { o.x = -lo; return; } if (await under(p)) { lo = p; step *= step < 64 ? 2 : 4; } else hi = p; }
  while (lo - hi > 1) { const m = Math.floor((lo + hi) / 2); if (await under(m)) lo = m; else hi = m; }
  o.x = lo;
}, LIMIT);
log(`praguri gasite ${s6.done}/${order.length}, ramase ${s6.left}, apeluri ${calls}`, JSON.stringify(s6.errs));

// ---------- 7. actualizarea de pret din blocul in care pozitia a trecut pragul ----------
const crossing = [...new Set(order.filter((o) => o.x > 0).map((o) => o.x))], upd = {}, feedNames = {};
const s7 = await each(crossing, 40, async (b) => { const r = await rpc.call("eth_getLogs", [{ topics: [ANSWER], fromBlock: hex(b), toBlock: hex(b) }], { can: (s) => s.range >= 1000 }); upd[b] = r.map((l) => [A(l.address), num(l.transactionIndex), num(l.logIndex), BigInt(l.topics[1]).toString()]); }, LIMIT);
try { const ag = [...new Set(Object.values(upd).flat().map((x) => x[0]))], q = await mc(ag.flatMap((i) => [[addrs[i], enc("description")], [addrs[i], enc("typeAndVersion")]])); ag.forEach((i, k) => (feedNames[i] = [val(q[2 * k], "description"), val(q[2 * k + 1], "typeAndVersion")])); } catch (e) { log("nume feeduri:", e.message); }
await each(crossing, 40, (b) => block(b), LIMIT);
log(`blocuri de prag ${s7.done}/${crossing.length}`, JSON.stringify(s7.errs));

// ---------- 8. cine sunt: cod, tranzactii trimise in perioada ----------
const liqs = [...new Set(ev.map((e) => e.l))], eoas = [...new Set([...rec.values()].map((r) => addrs[r.f]))], who = {};
await each(liqs, 30, async (a) => { who[a] = { code: ((await rpc.call("eth_getCode", [a, hex(REF)], { can: any })).length - 2) / 2 }; }, LIMIT);
await each(eoas, 30, async (a) => { const [n0, n1] = await Promise.all([FROM, REF].map((b) => rpc.call("eth_getTransactionCount", [a, hex(b)], { can: deep }))); (who[a] ??= {}).n = [num(n0), num(n1)]; }, LIMIT);
try { // Timeboost: cand a fost ultima licitatie decontata (contractul licitatiei), cautata inapoi pe bucati
  const z = Math.min(size, 100_000), W = 48; let end = REF, last = null, read = 0;
  while (!last && end > REF - 345_600 * 130 && Date.now() < LIMIT + 60_000) {
    const parts = Array.from({ length: W }, (_, k) => ({ a: end - (k + 1) * z + 1, b: end - k * z })), got = [];
    const st = await each(parts, 24, async (p) => { const r = await rpc.call("eth_getLogs", [{ address: LANE, fromBlock: hex(p.a), toBlock: hex(p.b) }], { can: (s) => s.range >= z, timeout: 30_000, tries: 20 }); read++; if (r.length) got.push(...r.slice(-3)); });
    if (st.bad) { log("licitatii: bucati necitite", st.bad, JSON.stringify(st.errs)); break; }
    if (got.length) last = got.sort((x, y) => num(y.blockNumber) - num(x.blockNumber))[0]; end -= W * z;
  }
  log(`Timeboost, contractul ${LANE}: ${read} bucati de ${z} blocuri citite inapoi de la ${REF}; ` + (last ? `ultimul eveniment la blocul ${num(last.blockNumber)}, ${new Date((await block(num(last.blockNumber)))[0] * 1000).toISOString()}, topic ${last.topics[0]}, tx ${last.transactionHash}` : `niciun eveniment pana la blocul ${end}`));
} catch (e) { log("licitatii:", e.message); }
const names = topicList.map((t) => [t, topicsSeen[t] || 0]);
dump("DAT", { FROM, REF, ev, order, blocks: Object.fromEntries([...blocks]), rec: Object.fromEntries(rec), addrs, topics: names, upd, feedNames, who });
log("cele mai dese evenimente din tranzactii:"); for (const [t, n] of Object.entries(topicsSeen).sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`TOPIC ${t} ${n}`);
log("servere:", JSON.stringify(alive.map((s) => [s.host, s.ok, s.bad, Math.round(s.lat), s.last])));
log("gata");
process.exit(0);
