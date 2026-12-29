// Ce servere publice pot citi stari vechi, ca sa putem repeta masuratoarea pe ore mai agitate. Numai citire.
import { Interface } from "ethers";
import { loadNetwork } from "../ZyP-ETH-Arbitrage-PRO/backend/config/network.js";
import { artifact, CALLER, hex, LENS, PUBLIC } from "./comun.js";
const net = loadNetwork(), code = artifact("FreeLens").deployedBytecode, free = new Interface(artifact("FreeLens").abi), W = net.tokens.WETH.address, POOL = "0xc6962004f452be9203591991d15f6b388e09e8d0"; // Uniswap V3 WETH/USDC 0,05%
const extra = ["https://arb-one.api.pocket.network", "https://api.zan.top/arb-one", "https://arbitrum.meowrpc.com", "https://1rpc.io/arb", "https://arbitrum.gateway.tenderly.co", "https://arbitrum.rpc.subquery.network/public"];
async function call(url: string, method: string, params: unknown[]) { const t = performance.now(); try { const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12_000) }), j: any = JSON.parse(await r.text()); return { v: j.result, e: j.error ? String(j.error.message ?? j.error.code).slice(0, 70) : j.result === undefined ? `HTTP ${r.status}` : "", ms: performance.now() - t }; } catch (e: any) { return { v: undefined, e: String(e.message).slice(0, 50), ms: performance.now() - t }; } }
const head = Number((await call(PUBLIC[1], "eth_blockNumber", [])).v), data = free.encodeFunctionData("probe", [{ kind: 1, target: "0x6c247b1F6182318877311737BaC0844bAa518F5e", extra: 0n, asset: W, amount: 10n ** 16n, uni: LENS, cam: LENS, hops: [] }, net.uniswapV3.router, [net.camelot.v4.router, net.camelot.v3.router, net.camelot.v2.router], 0n]);
console.log(`\n=== STARI VECHI, bloc ${head} ===`);
await Promise.all([...PUBLIC, ...extra].map(async (url) => {
  const out: string[] = [];
  for (const [name, back] of [["1 min", 240], ["1 h", 14_000], ["1 zi", 340_000], ["7 zile", 2_400_000]] as const) { const b = hex(head - back), s = await call(url, "eth_call", [{ to: POOL, data: "0x3850c7bd" }, b]), o = await call(url, "eth_call", [{ from: CALLER, to: LENS, data, gas: "0x2faf080" }, b, { [LENS]: { code, balance: "0x3635c9adc5dea00000" } }]); out.push(`${name}: stare ${s.v && s.v !== "0x" ? "da" : `nu (${s.e})`}, lens ${o.v && o.v !== "0x" ? "da" : `nu (${o.e || "gol"})`}`); }
  for (const range of [1_000, 10_000]) { const l = await call(url, "eth_getLogs", [{ address: [POOL], fromBlock: hex(head - 20_000 - range), toBlock: hex(head - 20_001) }]); out.push(`loguri ${range} blocuri: ${Array.isArray(l.v) ? `${l.v.length} in ${l.ms.toFixed(0)} ms` : l.e}`); }
  const t = Date.now(); let ok = 0, bad = 0; await Promise.all(Array.from({ length: 8 }, async (_, w) => { for (let k = 0; k < 10; k++) { const r = await call(url, "eth_call", [{ to: POOL, data: "0x3850c7bd" }, hex(head - 14_000 - w * 10 - k)]); if (r.v && r.v !== "0x") ok++; else bad++; } })); out.push(`80 de citiri vechi, 8 deodata: ${ok} reusite in ${((Date.now() - t) / 1000).toFixed(1)} s`); void bad;
  console.log(`${new URL(url).host}: ${out.join(" | ")}`);
}));
process.exit(0);
