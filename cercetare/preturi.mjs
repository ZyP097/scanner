// A treia masuratoare: preturile oracolului Aave la fiecare bloc cu lichidari, si tranzactiile robotilor in primele blocuri dupa fiecare declansare. Numai citire.
// intrare3.json.gz vine din masuratoarea a doua: pairs = [utilizator, blocul lichidarii, blocul pragului], days = blocurile de la amiaza, bots, assets, scanned.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ethers, Rpc, serverList, each, dump, log, hex, num, sleep, T0, GAP } from "./lib.mjs";
const J = JSON.parse(gunzipSync(readFileSync(new URL("./intrare3.json.gz", import.meta.url)))), MIN = Number(process.env.MINUTES ?? 25), at = (m) => T0 + m * 60_000, AFTER = 12;
const ORACLE = "0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7", MC3 = "0xcA11bde05977b3631167028862bE2a173976CA11", LIQ = ethers.id("LiquidationCall(address,address,address,uint256,uint256,address,bool)"), low = (a) => (a ?? "").toLowerCase();
const I = new ethers.Interface(["function getAssetPrice(address) view returns(uint256)", "function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns((bool success,bytes returnData)[])"]);
const rpc = new Rpc(await serverList());
await each(rpc.all, 60, async (s) => { try { if (num(await rpc.send(s, "eth_chainId", [], 7000)) !== 42161) throw new Error("alta retea"); await rpc.send(s, "eth_blockNumber", [], 7000); } catch { s.dead = true; } });
const alive = rpc.all.filter((s) => !s.dead), CALL = { to: MC3, data: I.encodeFunctionData("aggregate3", [J.assets.map((a) => ({ target: ORACLE, allowFailure: true, callData: I.encodeFunctionData("getAssetPrice", [a]) }))]) };
const read = (r) => I.decodeFunctionResult("aggregate3", r)[0].map((x) => (x.success && x.returnData.length === 66 ? Number(BigInt(x.returnData)) : null));
await each(alive, 60, async (s) => { for (let k = 0; k < 2; k++) { try { if (read(await rpc.send(s, "eth_call", [CALL, hex(J.px[0])], 10_000))[0]) s.arch = 1; return; } catch { await sleep(900); } } });
for (const s of alive) { s.fails = 0; s.off = 0; s.gap = GAP; }
log("arhiva:", alive.filter((s) => s.arch).map((s) => s.host).join(", "));
async function prices() {
  const px = {}, st = await each([...J.px, ...J.days], 30, async (b) => { px[b] = read(await rpc.call("eth_call", [CALL, hex(b)], { can: (s) => s.arch === 1 })); }, at(MIN - 2));
  log(`preturi ${st.done}/${J.px.length + J.days.length}, incomplete ${Object.values(px).filter((v) => v.some((x) => x === null)).length}`, st.errs); dump("PRICE", { assets: J.assets, px });
}
async function attempts() {
  const bots = new Set(J.bots), won = new Set(J.won), done = new Set(J.scanned), near = new Map(), addrs = [], ai = new Map(), A = (a) => { a = low(a); let i = ai.get(a); if (i === undefined) { i = addrs.length; addrs.push(a); ai.set(a, i); } return i; };
  for (const [u, , x] of J.pairs) if (x > 0) for (let b = x; b <= x + AFTER; b++) if (!done.has(b)) { if (!near.has(b)) near.set(b, new Set()); near.get(b).add(u.slice(2)); }
  const list = [...near.keys()].sort((x, y) => (ethers.id("" + x) < ethers.id("" + y) ? -1 : 1)), out = [], heads = {}; let slow = (s) => !s.arch;
  const lite = async (m, p) => { try { return await rpc.call(m, p, { can: slow, tries: 7, timeout: 25_000 }); } catch { return rpc.call(m, p, { timeout: 25_000 }); } };
  const st = await each(list, 26, async (b) => {
    const q = hex(b), [full, rc] = await Promise.all([lite("eth_getBlockByNumber", [q, true]), lite("eth_getBlockReceipts", [q])]), us = near.get(b), bf = num(full.baseFeePerGas ?? 0), by = new Map(rc.map((r) => [r.transactionHash, r])); heads[b] = [num(full.timestamp), bf, full.transactions.length];
    for (const t of full.transactions) { const r = by.get(t.hash); if (!r || won.has(t.hash)) continue; const d = low(t.input), to = low(t.to); let u = 0; if (d.length > 74) for (const x of us) if (d.includes(x)) { u = 1; break; }
      if (u || bots.has(to)) out.push([b, num(r.transactionIndex), A(t.from), A(to), num(r.status), num(r.gasUsed), num(r.effectiveGasPrice), u, r.logs.length, d.slice(0, 10), bf, r.logs.some((l) => l.topics[0] === LIQ) ? 1 : 0]); }
  }, at(MIN - 2));
  log(`blocuri dupa declansare ${st.done}/${list.length}, tranzactii gasite ${out.length}`, st.errs); dump("ATTB", { out, addrs, heads });
}
const res = await Promise.allSettled([prices(), attempts()]); res.forEach((r, i) => { if (r.status === "rejected") log("EROARE", i, String(r.reason?.stack ?? r.reason).slice(0, 400)); });
log("servere:", alive.map((s) => [s.host, s.ok, s.bad, Math.round(s.lat)])); log("gata"); process.exit(0);
