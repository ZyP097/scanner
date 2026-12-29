// Un singur RPC local peste mai multe servere publice Arbitrum, cu trecere automata la urmatorul.
// Folosit pentru fork: Hardhat cere mii de citiri, iar un singur server public ne limiteaza repede.
//   node scripts/rpc-proxy.mjs [port]      apoi ARBITRUM_FORK_RPC_URL=http://127.0.0.1:8599
import { createServer } from "node:http";
const port = Number(process.argv[2] ?? 8599);
const urls = (process.env.RPC_URLS || "https://arb1.arbitrum.io/rpc,https://arbitrum-one.rpc.sentio.xyz,https://arbitrum-one-public.nodies.app,https://arbitrum-one.public.blastapi.io,https://arbitrum-one-rpc.publicnode.com,https://arbitrum.drpc.org").split(",").map((u) => u.trim()).filter(Boolean);
const servers = urls.map((url) => ({ url, host: new URL(url).host, off: 0, fails: 0, ok: 0 }));
const FINAL = /revert|out of gas|insufficient funds|nonce too|already known|underpriced|invalid opcode/i; // raspuns valid, nu o problema de server
let turn = 0;
async function one(body) {
  let last = { jsonrpc: "2.0", id: body.id ?? null, error: { code: -32000, message: "niciun server" } };
  for (let round = 0; round < 6; round++) {
    const now = Date.now(), up = servers.filter((s) => s.off < now), list = up.length ? up : servers, start = turn++;
    for (let i = 0; i < list.length; i++) {
      const s = list[(start + i) % list.length];
      try {
        const r = await fetch(s.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
        const j = await r.json();
        if (r.ok && j.result !== undefined) { s.fails = 0; s.ok++; return j; }
        if (j.error && FINAL.test(JSON.stringify(j.error))) return j;
        last = j.error ? j : last; throw new Error(j.error?.message ?? `HTTP ${r.status}`);
      } catch (e) {
        s.fails++; s.off = Date.now() + Math.min(20_000, 250 * 2 ** s.fails); s.last = String(e.message).slice(0, 90);
      }
    }
    await new Promise((f) => setTimeout(f, 300 * (round + 1)));
  }
  return last;
}
createServer((req, res) => {
  let data = "";
  req.on("data", (c) => (data += c));
  req.on("end", async () => {
    if (req.method === "GET") { res.end(JSON.stringify(servers.map(({ host, ok, fails, last }) => ({ host, ok, fails, last })))); return; }
    let out;
    try { const body = JSON.parse(data); out = Array.isArray(body) ? await Promise.all(body.map(one)) : await one(body); } catch (e) { out = { jsonrpc: "2.0", id: null, error: { code: -32700, message: String(e.message) } }; }
    res.setHeader("content-type", "application/json"); res.end(JSON.stringify(out));
  });
}).listen(port, "127.0.0.1", () => console.log(`RPC local pe http://127.0.0.1:${port}, peste ${servers.length} servere`));
