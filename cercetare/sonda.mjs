// Runda 2: cat de departe in urma si cat de repede dau serverele evenimentele, si o mostra bruta de blocuri intregi pentru probe locale. Numai citire.
import { server, send, each, ask, dump, log, hex, num, sleep, TOPICS, TOPIC } from "./lib.mjs";
const why = (e) => String(e.message).replace(/\s+/g, " ").slice(0, 90);
const arb1 = server("https://arb1.arbitrum.io/rpc"), day = server("https://arbitrum.daybreak-rpc.network"), tw = server("https://42161.rpc.thirdweb.com"), tw2 = server("https://arbitrum.rpc.thirdweb.com");
const good = ["https://arbitrum.drpc.org", "https://arbitrum-one-rpc.publicnode.com", "https://arbitrum-one.rpc.sentio.xyz", "https://arbitrum.daybreak-rpc.network"].map(server);
const H = num(await ask(good, "eth_blockNumber", [])) - 400; log("bloc de referinta", H);
const D = 345_600;
await Promise.all([
  (async () => { // serverul oficial: intervale mari, tot mai vechi
    for (const [d, n] of [[0, 10000], [0.05, 10000], [0.1, 10000], [0.15, 10000], [0.2, 10000], [0.5, 10000], [1, 10000], [1.5, 10000], [2, 10000], [3, 10000], [4, 10000], [5, 10000], [7, 10000], [7, 2000], [10, 10000], [10, 2000], [14, 2000], [21, 2000], [30, 2000], [60, 2000]]) {
      const b = H - Math.round(d * D), t = Date.now(); let r; try { r = (await send(arb1, "eth_getLogs", [{ fromBlock: hex(b - n), toBlock: hex(b - 1), topics: TOPICS }], 30_000)).length; } catch (e) { r = why(e); }
      console.log("ARB1 zile", d, "blocuri", n, "->", r, Date.now() - t, "ms"); await sleep(/Too Many/.test(String(r)) ? 8000 : 700);
    }
  })(),
  (async () => { for (const [s, n] of [[day, 2000], [tw, 1000], [tw2, 1000]]) for (const d of [0.3, 1, 3, 7, 14, 30]) { const b = H - Math.round(d * D), t = Date.now(); let r; try { r = (await send(s, "eth_getLogs", [{ fromBlock: hex(b - n), toBlock: hex(b - 1), topics: TOPICS }], 30_000)).length; } catch (e) { r = why(e); } console.log("LOGS", s.host, "zile", d, "blocuri", n, "->", r, Date.now() - t, "ms"); await sleep(400); } })(),
  (async () => { // mostra bruta
    for (const s of good) { s.max = 5; s.gap = 30; }
    const list = []; for (const [start, n] of [[H - 1400, 1400], [H - 6 * 14_400, 200], [H - 14 * 14_400, 200], [H - 6 * D, 200]]) for (let i = 0; i < n; i++) list.push(start + i);
    const out = new Map(), topicCount = {};
    const st = await each(list, 18, async (b) => {
      const [B, R] = await Promise.all([ask(good, "eth_getBlockByNumber", [hex(b), true]), ask(good, "eth_getBlockReceipts", [hex(b)])]);
      if (B.transactions.length !== R.length) throw new Error("bloc nepotrivit");
      for (const r of R) for (const l of r.logs) { const o = (topicCount[l.topics[0]] ??= [0, l.address, r.transactionHash]); o[0]++; }
      out.set(b, { b, t: num(B.timestamp), bf: num(B.baseFeePerGas), x: B.transactions.map((t, i) => { const r = R[i]; return [t.hash, num(t.type), t.from, t.to, num(t.gasPrice ?? 0), num(t.maxFeePerGas ?? 0), num(t.maxPriorityFeePerGas ?? 0), num(t.nonce), num(r.status), num(r.gasUsed), num(r.gasUsedForL1 ?? 0), num(r.effectiveGasPrice), r.timeboosted ?? null, t.input.slice(0, 10), t.input.length / 2 - 1, r.logs.map((l) => [l.address, l.topics, l.data.length > 1400 ? l.data.slice(0, 1400) : l.data, num(l.logIndex)]), t.value]; }) });
    }, Date.now() + 200_000);
    log("mostra", JSON.stringify(st), "blocuri", out.size);
    console.log("TOPICURI", JSON.stringify(Object.entries(topicCount).sort((a, b) => b[1][0] - a[1][0]).slice(0, 110).map(([k, v]) => [TOPIC.get(k) ?? k, ...v])));
    dump("mostra", [...out.values()].sort((a, b) => a.b - b.b));
  })(),
]);
const fh = await ask(good, "eth_feeHistory", [hex(1024), hex(H), []]).catch((e) => ({ err: why(e) })); log("feeHistory", fh.err ?? [num(fh.oldestBlock), fh.baseFeePerGas.length, num(fh.baseFeePerGas[0]), num(fh.baseFeePerGas.at(-1))].join(" "));
for (const s of [arb1, day, tw, tw2, ...good]) log(s.host, "ok", s.ok, "esuate", s.bad, "MB", (s.bytes / 1e6).toFixed(0), s.last);
log("gata");
