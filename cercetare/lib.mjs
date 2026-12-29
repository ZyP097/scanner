// Unelte comune: un client RPC peste mai multe servere publice Arbitrum. Numai citire: nicio cheie, nicio semnatura, nicio tranzactie.
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { writeSync } from "node:fs";
const require = createRequire(new URL("../ZyP-ETH-Arbitrage-PRO/package.json", import.meta.url));
export const { ethers } = require("ethers");
export const T0 = Date.now(), GAP = Number(process.env.GAP ?? 25); // pauza de pornire intre doua cereri catre acelasi server, ms
export const sleep = (ms) => new Promise((f) => setTimeout(f, ms));
// scriere sincrona: la iesirea procesului, ce mai era in coada spre jurnal se pierdea
export function print(text) { const b = Buffer.from(text + "\n"); let o = 0; while (o < b.length) { try { o += writeSync(1, b, o, b.length - o); } catch (e) { if (e.code !== "EAGAIN") throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15); } } }
export const log = (...a) => print(`${((Date.now() - T0) / 1000).toFixed(0).padStart(4)}s ${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}`);
export const hex = (n) => "0x" + BigInt(n).toString(16);
export const num = (h) => Number(BigInt(h));
const READ = new Set(["eth_chainId", "eth_blockNumber", "eth_getLogs", "eth_call", "eth_getBlockByNumber", "eth_getTransactionReceipt", "eth_getBlockReceipts", "eth_getTransactionCount", "eth_getCode", "eth_getBalance", "eth_getTransactionByHash"]);
const REVERT = /revert|invalid opcode|out of gas/i, NOSTATE = /missing|trie|state|archive|pruned|history|historical|not available|ancient|header not found|unknown block/i;

export class Rpc {
  id = 0;
  constructor(urls) {
    this.all = urls.map((url) => ({ url, host: new URL(url).host + (new URL(url).pathname.length > 1 ? new URL(url).pathname.slice(0, 14) : ""), in: 0, max: 8, gap: GAP, next: 0, off: 0, fails: 0, ok: 0, bad: 0, lat: 300, range: 0, arch: 0, last: "", dead: false, no: {}, good: {} }));
  }
  async send(s, method, params, timeout = 15_000) {
    if (!READ.has(method)) throw new Error("metoda nepermisa: " + method); // numai citire
    s.in++; const t = Date.now();
    try {
      const r = await fetch(s.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }), signal: AbortSignal.timeout(timeout) });
      const text = await r.text(); let j;
      try { j = JSON.parse(text); } catch { throw new Error(`HTTP ${r.status} ${text.slice(0, 80).replace(/\s+/g, " ")}`); }
      if (j.error) { const e = new Error(String(j.error.message ?? JSON.stringify(j.error)).slice(0, 220)); e.rpc = true; throw e; }
      if (j.result === undefined) throw new Error(`HTTP ${r.status} fara rezultat ${text.slice(0, 80)}`);
      s.ok++; s.fails = 0; s.good[method] = (s.good[method] ?? 0) + 1; s.lat = 0.9 * s.lat + 0.1 * (Date.now() - t); s.gap = Math.max(Math.min(12, GAP), s.gap * 0.985);
      return j.result;
    } catch (e) { s.bad++; s.last = String(e.message).slice(0, 120); throw e; } finally { s.in--; }
  }
  async pick(can, skip) {
    for (;;) {
      const c = this.all.filter((s) => !s.dead && can(s) && !skip.has(s));
      if (!c.length) { if (!skip.size) return null; skip.clear(); await sleep(500); if (!this.all.some((s) => !s.dead && can(s))) return null; continue; }
      const now = Date.now(); let best = null, score = Infinity, wait = 60;
      for (const s of c) {
        if (s.in >= s.max) continue;
        const at = Math.max(s.off, s.next);
        if (at > now) { wait = Math.min(wait, at - now); continue; }
        const v = (s.in + 1) * s.lat; if (v < score) { score = v; best = s; }
      }
      if (best) { best.next = now + best.gap; return best; }
      await sleep(Math.max(4, wait));
    }
  }
  slow(s, e) { s.fails++; if (/429|rate|limit|too many|capacity|exceed|quota|throttl|busy|credit/i.test(e.message)) s.gap = Math.min(1500, s.gap * 1.5 + 15); s.off = Date.now() + Math.min(20_000, 250 * 2 ** Math.min(s.fails, 7)); }
  // can: ce server este potrivit; not: servere de evitat; intoarce {r, s}
  async callOn(method, params, { can = () => true, tries = 12, timeout, nullok = false, not = [] } = {}) {
    let last; const skip = new Set(not);
    for (let i = 0; i < tries; i++) {
      const s = await this.pick((x) => can(x) && !not.includes(x) && !x.no[method], skip); if (!s) break;
      try {
        const r = await this.send(s, method, params, timeout);
        if (r === null && !nullok) { last = new Error("null de la " + s.host); skip.add(s); continue; }
        return { r, s };
      } catch (e) {
        if (e.rpc && REVERT.test(e.message) && !NOSTATE.test(e.message)) throw e; // raspunsul contractului, nu o problema de server
        const k = method + (NOSTATE.test(e.message) ? " stare" : " refuz"); if (/method|not (supported|available|allowed)|unsupported|upgrade|paid|free plan|personal token|api key/i.test(e.message) || NOSTATE.test(e.message)) { s.bads ??= {}; s.bads[k] = (s.bads[k] ?? 0) + 1; if (s.bads[k] >= 6 && s.bads[k] > (s.good[method] ?? 0)) s.no[method] = e.message.slice(0, 60); } // serverul nu da metoda aceasta
        if (e.rpc && NOSTATE.test(e.message)) { s.noState = (s.noState ?? 0) + 1; } else this.slow(s, e);
        last = e; skip.add(s);
      }
    }
    throw last ?? new Error("niciun server potrivit");
  }
  async call(method, params, o) { return (await this.callOn(method, params, o)).r; }
}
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
// datele se tiparesc comprimate in jurnal, fiindca fisierele atasate nu pot fi descarcate
export function dump(name, obj) {
  const b = gzipSync(Buffer.from(JSON.stringify(obj)), { level: 9 }).toString("base64"), W = 4000, n = Math.ceil(b.length / W);
  for (let i = 0; i < n; i++) print(`@@${name} ${i}/${n} ${b.slice(i * W, (i + 1) * W)}`);
  log(`date ${name}: ${(b.length / 1024).toFixed(0)} KB in ${n} randuri`);
}
export const PUBLIC = ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org", "https://1rpc.io/arb", "https://arbitrum.gateway.tenderly.co", "https://gateway.tenderly.co/public/arbitrum", "https://arbitrum.meowrpc.com", "https://arbitrum-one.public.blastapi.io", "https://arbitrum-one.rpc.sentio.xyz", "https://rpc.sentio.xyz/arbitrum-one", "https://arbitrum-one-public.nodies.app", "https://arb-pokt.nodies.app", "https://public-arb-mainnet.fastnode.io", "https://arbitrum.api.onfinality.io/public", "https://arbitrum.rpc.subquery.network/public", "https://api.zan.top/arb-one", "https://arbitrum.public.blockpi.network/v1/rpc/public", "https://rpc.arb1.arbitrum.gateway.fm", "https://endpoints.omniatech.io/v1/arbitrum/one/public", "https://arbitrum.therpc.io", "https://arb1.lava.build", "https://arbitrum-mainnet.gateway.tatum.io", "https://arbitrum.rpc.thirdweb.com", "https://42161.rpc.thirdweb.com", "https://arbitrum-one-mainnet.gateway.tatum.io"];
export async function serverList() {
  if (process.env.RPC_URLS) return process.env.RPC_URLS.split(","); // pentru incercari locale
  const urls = [...PUBLIC];
  try {
    const j = await (await fetch("https://chainlist.org/rpcs.json", { signal: AbortSignal.timeout(20_000) })).json();
    for (const r of j.find((c) => c.chainId === 42161)?.rpc ?? []) { const u = typeof r === "string" ? r : r.url; if (/^https:\/\//.test(u) && !/\$\{|API_?KEY|YOUR/i.test(u)) urls.push(u); }
    log("chainlist citit");
  } catch (e) { log("chainlist indisponibil:", e.message); }
  const seen = new Set();
  return urls.map((u) => u.replace(/\/+$/, "")).filter((u) => !seen.has(u) && seen.add(u));
}
