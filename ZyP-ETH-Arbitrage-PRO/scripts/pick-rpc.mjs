// Alege un server public Arbitrum care poate servi un fork (stare la un bloc anume). Afiseaza adresa lui.
const urls = (process.env.ARBITRUM_RPC_URLS ?? "https://arb1.arbitrum.io/rpc,https://arbitrum-one-public.nodies.app,https://arbitrum-one.public.blastapi.io,https://arbitrum.drpc.org,https://arbitrum-one-rpc.publicnode.com,https://arbitrum-one.rpc.sentio.xyz").split(",");
const call = async (u, method, params) => {
  const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(8000) });
  const j = await r.json(); if (j.error || j.result == null) throw new Error(JSON.stringify(j.error)); return j.result;
};
const results = await Promise.all(urls.map(async (u) => {
  try {
    const t = Date.now(), n = Number(await call(u, "eth_blockNumber", [])), at = "0x" + (n - 40).toString(16), pool = "0xc6962004f452be9203591991d15f6b388e09e8d0";
    if (Number(await call(u, "eth_chainId", [])) !== 42161) return null;
    await call(u, "eth_getStorageAt", [pool, "0x0", at]); await call(u, "eth_getTransactionCount", [pool, at]); await call(u, "eth_getBlockByNumber", [at, false]);
    const burst = await Promise.allSettled(Array.from({ length: 25 }, (_, i) => call(u, "eth_getStorageAt", [pool, "0x" + i.toString(16), at])));
    return { u, ms: Date.now() - t, ok: burst.filter((b) => b.status === "fulfilled").length };
  } catch { return null; }
}));
const good = results.filter((r) => r && r.ok >= 24).sort((a, b) => a.ms - b.ms);
console.error(results.map((r, i) => `${new URL(urls[i]).host}: ${r ? `${r.ms} ms, ${r.ok}/25` : "nu"}`).join("\n"));
if (!good.length) { console.error("Niciun server potrivit"); process.exit(1); }
console.log(good[0].u);
