// Unelte comune: un client RPC peste mai multe servere publice Arbitrum. Numai citire: nicio cheie, nicio semnatura, nicio tranzactie.
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { appendFileSync } from "node:fs";
const require = createRequire(new URL("../ZyP-ETH-Arbitrage-PRO/package.json", import.meta.url));
export const { ethers } = require("ethers");
export const T0 = Date.now();
export const sleep = (ms) => new Promise((f) => setTimeout(f, ms));
export const secs = () => (Date.now() - T0) / 1000;
export const log = (...a) => console.log(`${secs().toFixed(0).padStart(4)}s`, ...a);
export const hex = (n) => "0x" + BigInt(n).toString(16);
export const num = (h) => Number(h);
const READ = new Set(["eth_chainId", "eth_blockNumber", "eth_getLogs", "eth_call", "eth_getBlockByNumber", "eth_getTransactionReceipt", "eth_getBlockReceipts", "eth_getTransactionCount", "eth_getCode", "eth_getBalance", "eth_getTransactionByHash", "eth_getTransactionByBlockNumberAndIndex", "eth_feeHistory"]);

export const PUBLIC = ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org", "https://1rpc.io/arb", "https://arbitrum.gateway.tenderly.co", "https://gateway.tenderly.co/public/arbitrum", "https://arbitrum.meowrpc.com", "https://arbitrum-one.public.blastapi.io", "https://arbitrum-one.rpc.sentio.xyz", "https://rpc.sentio.xyz/arbitrum-one", "https://arbitrum-one-public.nodies.app", "https://public-arb-mainnet.fastnode.io", "https://arbitrum.api.onfinality.io/public", "https://arbitrum.rpc.subquery.network/public", "https://api.zan.top/arb-one", "https://arbitrum.public.blockpi.network/v1/rpc/public", "https://endpoints.omniatech.io/v1/arbitrum/one/public", "https://arbitrum.therpc.io", "https://arb1.lava.build", "https://arbitrum.rpc.thirdweb.com", "https://42161.rpc.thirdweb.com", "https://rpc-arbitrum.blockmachine.io", "https://arbitrum-one-rpc.blockreq.com/v1/rpc/public"];
export async function serverList() {
  const urls = [...PUBLIC];
  try {
    const j = await (await fetch("https://chainlist.org/rpcs.json", { signal: AbortSignal.timeout(20_000) })).json();
    for (const r of j.find((c) => c.chainId === 42161)?.rpc ?? []) { const u = typeof r === "string" ? r : r.url; if (/^https:\/\//.test(u) && !/\$\{|API_?KEY|YOUR/i.test(u)) urls.push(u); }
    log("chainlist citit");
  } catch (e) { log("chainlist indisponibil:", e.message); }
  const seen = new Set();
  return urls.map((u) => u.replace(/\/+$/, "")).filter((u) => !seen.has(u) && seen.add(u)).map(server);
}
export const server = (url) => ({ url, host: new URL(url).host + (new URL(url).pathname.length > 1 ? new URL(url).pathname.slice(0, 16) : ""), in: 0, max: 4, gap: 30, next: 0, off: 0, fails: 0, ok: 0, bad: 0, bytes: 0, last: "" });
let ids = 0;
/** O cerere catre un server; arunca eroare daca raspunsul nu este bun. body poate fi o lista (cerere grupata). */
export async function send(s, method, params, timeout = 20_000) {
  const batch = Array.isArray(method), calls = batch ? method : [[method, params]];
  for (const [m] of calls) if (!READ.has(m)) throw new Error("metoda nepermisa: " + m); // numai citire
  const body = calls.map(([m, p]) => ({ jsonrpc: "2.0", id: ++ids, method: m, params: p })), first = body[0].id;
  s.in++;
  try {
    const r = await fetch(s.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(batch ? body : body[0]), signal: AbortSignal.timeout(timeout) });
    const text = await r.text(); s.bytes += text.length; let j;
    try { j = JSON.parse(text); } catch { throw new Error(`HTTP ${r.status} ${text.slice(0, 80).replace(/\s+/g, " ")}`); }
    if (batch) {
      if (!Array.isArray(j)) throw new Error(String(j.error?.message ?? `HTTP ${r.status} raspuns negrupat`).slice(0, 200));
      const out = Array(calls.length).fill(null); let err;
      for (const x of j) if (x && x.result !== undefined && x.result !== null) out[x.id - first] = x.result; else if (x?.error) err = x.error.message;
      s.ok++; s.fails = 0; out.err = err; return out;
    }
    if (j.error) { const e = new Error(String(j.error.message ?? JSON.stringify(j.error)).slice(0, 200)); e.rpc = true; throw e; }
    if (j.result === undefined) throw new Error(`HTTP ${r.status} fara rezultat ${text.slice(0, 80)}`);
    s.ok++; s.fails = 0; return j.result;
  } catch (e) { s.bad++; s.last = String(e.message).slice(0, 120); throw e; } finally { s.in--; }
}
export const slow = (s, e) => { s.fails++; if (/429|rate|limit|too many|capacity|exceed|quota|throttl|busy|credit/i.test(e.message)) s.gap = Math.min(2000, s.gap * 1.5 + 20); s.off = Date.now() + Math.min(20_000, 300 * 2 ** Math.min(s.fails, 7)); };
/** Ruleaza fn pe toate elementele, cu n deodata. */
export async function each(items, n, fn, until = Infinity) {
  let i = 0, done = 0, bad = 0; const errs = {};
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length && Date.now() < until) {
      const k = i++;
      try { await fn(items[k], k); done++; } catch (e) { bad++; const m = String(e.message).slice(0, 90); errs[m] = (errs[m] || 0) + 1; }
    }
  }));
  return { done, bad, left: items.length - done - bad, errs };
}
/** Cererea merge la serverul liber cel mai putin incarcat; la eroare trece la urmatorul. */
export async function ask(list, method, params, { tries = 12, timeout = 20_000, ok = (r) => r !== null } = {}) {
  let last = new Error("niciun server");
  for (let i = 0, spins = 0; i < tries;) {
    const now = Date.now(); let best = null;
    for (const s of list) if (s.in < s.max && s.off <= now && s.next <= now && (!best || s.in / s.max < best.in / best.max || (s.in / s.max === best.in / best.max && s.next < best.next))) best = s;
    if (!best) { await sleep(15); if (++spins > 8000) throw last; continue; }
    best.next = now + best.gap; i++;
    try { const r = await send(best, method, params, timeout); if (!ok(r)) { last = new Error("gol de la " + best.host); best.off = Date.now() + 200; continue; } best.gap = Math.max(best.floor ?? 12, best.gap * 0.985); return r; }
    catch (e) { last = e; if (e.rpc && /execution reverted|invalid opcode/i.test(e.message)) throw e; slow(best, e); }
  }
  throw last;
}
// datele se tiparesc comprimate in jurnal, fiindca fisierele atasate nu pot fi descarcate
export function dump(name, obj) {
  const b = gzipSync(Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj)), { level: 9 }).toString("base64"), W = 16_000, n = Math.ceil(b.length / W);
  let t = ""; for (let i = 0; i < n; i++) t += `@@${name} ${i}/${n} ${b.slice(i * W, (i + 1) * W)}\n`;
  appendFileSync(process.env.OUT || "/tmp/date.txt", t); // run.sh il tipareste la sfarsit, ca sa nu se piarda randuri la iesire
  log(`date ${name}: ${(b.length / 1024).toFixed(0)} KB in ${n} randuri`);
}

// ---------- evenimentele ----------
const id = ethers.id;
/** Schimburile: semnatura -> felul fondului. */
export const SWAPS = {
  v2: "Swap(address,uint256,uint256,uint256,uint256,address)", sol: "Swap(address,address,uint256,uint256,uint256,uint256)",
  v3: "Swap(address,address,int256,int256,uint160,uint128,int24)", cake: "Swap(address,address,int256,int256,uint160,uint128,int24,uint128,uint128)", integral: "Swap(address,address,int256,int256,uint160,uint128,int24,uint24,uint24)",
  v4: "Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)", inf: "Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24,uint16)",
  bal2: "Swap(bytes32,address,address,uint256,uint256)", bal3: "Swap(address,address,address,uint256,uint256,uint256,uint256)",
  curve: "TokenExchange(address,int128,uint256,int128,uint256)", curve2: "TokenExchange(address,uint256,uint256,uint256,uint256)", curve3: "TokenExchange(address,uint256,uint256,uint256,uint256,uint256,uint256)", curveU: "TokenExchangeUnderlying(address,int128,uint256,int128,uint256)",
  lb: "Swap(address,address,uint24,bytes32,bytes32,uint24,bytes32,bytes32)", lb20: "Swap(address,address,uint256,bool,uint256,uint256,uint256,uint256)",
  fluid: "Swap(bool,uint256,uint256,address)", metric: "Swap(address,address,uint256,uint256,uint256)", woo: "WooSwap(address,address,uint256,uint256,address,address,address,uint256,uint256)",
  dodo: "DODOSwap(address,address,uint256,uint256,address,address)", mav: "PoolSwap(address,address,(uint256,bool,bool,int32),uint256,uint256)", mav1: "Swap(address,address,bool,bool,uint256,uint256,int32)",
  wombat: "Swap(address,address,address,uint256,uint256,address)", gmx: "Swap(address,address,address,uint256,uint256,uint256,uint256)", saddle: "TokenSwap(address,uint256,uint256,uint128,uint128)", smardex: "Swap(address,address,int256,int256)", pendle: "Swap(address,address,int256,int256,uint256,uint256)", clipper: "Swapped(address,address,address,uint256,uint256,bytes)",
};
/** Alte schimbari de stare ale fondurilor (lichiditate, rezerve). */
export const CHANGES = {
  sync: "Sync(uint112,uint112)", syncS: "Sync(uint256,uint256)", mint3: "Mint(address,address,int24,int24,uint128,uint256,uint256)", burn3: "Burn(address,int24,int24,uint128,uint256,uint256)", burn3i: "Burn(address,int24,int24,uint128,uint256,uint256,uint24)",
  mod4: "ModifyLiquidity(bytes32,address,int24,int24,int256,bytes32)", lbIn: "DepositedToBins(address,address,uint256[],bytes32[])", lbOut: "WithdrawnFromBins(address,address,uint256[],bytes32[])",
  balCh: "PoolBalanceChanged(bytes32,address,address[],int256[],uint256[])", bal3In: "LiquidityAdded(address,address,uint8,uint256,uint256[],uint256[])", bal3Out: "LiquidityRemoved(address,address,uint8,uint256,uint256[],uint256[])",
  cAdd2: "AddLiquidity(address,uint256[2],uint256[2],uint256,uint256)", cAdd3: "AddLiquidity(address,uint256[3],uint256[3],uint256,uint256)", cAddN: "AddLiquidity(address,uint256[],uint256[],uint256,uint256)",
  cRem2: "RemoveLiquidity(address,uint256[2],uint256[2],uint256)", cRem3: "RemoveLiquidity(address,uint256[3],uint256[3],uint256)", cRemN: "RemoveLiquidity(address,uint256[],uint256[],uint256)", cOne: "RemoveLiquidityOne(address,uint256,uint256,uint256)", cOneN: "RemoveLiquidityOne(address,int128,uint256,uint256,uint256)",
};
export const TOPIC = new Map([...Object.entries(SWAPS), ...Object.entries(CHANGES)].map(([k, t]) => [id(t), k]));
TOPIC.set("0x121cb44ee54098b1a04743c487e7460d8dd429b27f88b1f4d4767396e1a59f79", "v3x"); // vazut pe retea: aceleasi campuri ca la Uniswap V3, semnatura necunoscuta
export const TOPICS = [[...TOPIC.keys()]];
export const SWAPKIND = new Set([...Object.keys(SWAPS), "v3x"]);
