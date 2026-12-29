// Runda 1: ce poate fiecare server public si o mostra bruta de blocuri intregi (pentru regulile licitatiei si pentru probe locale). Numai citire.
import { serverList, send, each, ask, dump, log, hex, num, TOPICS, TOPIC, secs } from "./lib.mjs";
const S = await serverList(); log("servere de incercat", S.length);
const why = (e) => String(e.message).replace(/\s+/g, " ").slice(0, 70);
await each(S, 60, async (s) => { const t = Date.now(); try { if (num(await send(s, "eth_chainId", [], 8000)) !== 42161) throw new Error("alta retea"); s.head = num(await send(s, "eth_blockNumber", [], 8000)); s.ms = (Date.now() - t) / 2; } catch (e) { s.dead = why(e); } });
const heads = S.filter((s) => !s.dead).map((s) => s.head).sort((a, b) => a - b), H = heads[heads.length >> 1] - 400; log("bloc de referinta", H, "vii", heads.length);
const live = S.filter((s) => !s.dead && Math.abs(s.head - H) < 20_000);
await each(live, 60, async (s) => {
  s.logs = {}; for (const n of [20, 100, 300, 1000, 2000, 5000, 10000]) { const t = Date.now(), b0 = s.bytes; try { const r = await send(s, "eth_getLogs", [{ fromBlock: hex(H - n), toBlock: hex(H - 1), topics: TOPICS }], 40_000); s.logs[n] = [r.length, Date.now() - t, Math.round((s.bytes - b0) / 1024)]; s.sum ??= {}; if (n === 100) s.sig = r.map((l) => l.transactionHash.slice(2, 8) + num(l.logIndex)).join("").length + ":" + r.length; if (n === 1000 && !globalThis.sample) globalThis.sample = r; } catch (e) { s.logs[n] = why(e); if (!/timeout|429/i.test(e.message)) break; else break; } }
  for (const [k, d] of [["old7", 7], ["old90", 90]]) try { const b = H - d * 345_600, r = await send(s, "eth_getLogs", [{ fromBlock: hex(b - 20), toBlock: hex(b - 1), topics: TOPICS }], 20_000); s[k] = r.length; } catch (e) { s[k] = why(e); }
  try { const t = Date.now(), r = await send(s, "eth_getBlockReceipts", [hex(H)], 15_000); s.br = r.length + "/" + (Date.now() - t) + "ms"; s.brOk = r.length; } catch (e) { s.br = why(e); }
  try { const t = Date.now(), r = await send(s, "eth_getBlockByNumber", [hex(H - 7 * 345_600), true], 15_000); s.full = r.transactions.length + "/" + (Date.now() - t) + "ms"; globalThis.txs = r.transactions.map((x) => x.hash); } catch (e) { s.full = why(e); }
  for (const n of [10, 40, 100]) try { const c = Array.from({ length: n }, (_, i) => ["eth_getBlockByNumber", [hex(H - 1000 - i), false]]), t = Date.now(), r = await send(s, c, null, 20_000); const g = r.filter(Boolean).length; s.batch = `${g}/${n} ${Date.now() - t}ms`; if (g < n) { s.batch += " " + String(r.err).slice(0, 40); break; } } catch (e) { s.batch = (s.batch ? s.batch + " apoi " : "") + n + ": " + why(e); break; }
  for (const d of [0.02, 1, 8]) try { await send(s, "eth_getBalance", ["0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", hex(H - Math.round(d * 345_600))], 10_000); s.arch = d; } catch (e) { s.archErr = why(e); break; }
});
console.log("SERVER | ms | getLogs bloc:[evenimente,ms,KB] | acum 7 zile | acum 90 zile | blockReceipts | bloc intreg acum 7 zile | grupat | arhiva zile");
for (const s of live.sort((a, b) => Object.keys(b.logs).length - Object.keys(a.logs).length)) console.log("S", s.url, "|", Math.round(s.ms), "|", JSON.stringify(s.logs), "|", s.old7, "|", s.old90, "|", s.br, "|", s.full, "|", s.batch, "|", s.arch, s.archErr ?? "");
for (const s of S) if (!live.includes(s)) console.log("x", s.url, s.dead ?? "in urma " + s.head);
if (globalThis.sample) { const c = {}; for (const l of globalThis.sample) { const k = TOPIC.get(l.topics[0]); c[k] = (c[k] || 0) + 1; } console.log("EVENIMENTE in 1000 de blocuri:", JSON.stringify(c)); }

// cat duce fiecare server in ritm sustinut: 60 de cereri eth_getBlockReceipts, 6 deodata
const br = live.filter((s) => s.brOk > 0), want = Math.max(0, ...br.map((s) => s.brOk)); let base = H - 20_000;
await each(br.filter((s) => s.brOk === want), 60, async (s) => { const from = base; base -= 60; const t = Date.now(); let ok = 0, err = ""; await each(Array.from({ length: 60 }, (_, i) => from - i), 6, async (b) => { try { await send(s, "eth_getBlockReceipts", [hex(b)], 15_000); ok++; } catch (e) { err = why(e); } }); s.rate = (ok / (Date.now() - t) * 1000).toFixed(1); console.log("RITM", s.host, ok + "/60", s.rate + "/s", err); });

// mostra bruta: blocuri intregi la rand, cu tranzactii si chitante
const good = br.filter((s) => s.brOk === want && Number(s.rate) > 2); for (const s of good) { s.max = 5; s.gap = 40; s.off = 0; s.next = 0; }
log("servere pentru mostra", good.map((s) => s.host).join(", "));
const list = []; for (const [start, n] of [[H - 320, 320], [H - 6 * 14_400, 120], [H - 14 * 14_400, 120]]) for (let i = 0; i < n; i++) list.push(start + i);
const out = new Map(), topicCount = {};
const st = await each(list, 24, async (b) => {
  const [B, R] = await Promise.all([ask(good, "eth_getBlockByNumber", [hex(b), true]), ask(good, "eth_getBlockReceipts", [hex(b)])]);
  if (B.transactions.length !== R.length) throw new Error("bloc nepotrivit");
  for (const r of R) for (const l of r.logs) { const o = (topicCount[l.topics[0]] ??= [0, l.address, r.transactionHash]); o[0]++; }
  out.set(b, { b, t: num(B.timestamp), bf: num(B.baseFeePerGas), l1: num(B.l1BlockNumber ?? 0), x: B.transactions.map((t, i) => { const r = R[i]; return [t.hash, num(t.type), t.from, t.to, num(t.gasPrice ?? 0), num(t.maxFeePerGas ?? 0), num(t.maxPriorityFeePerGas ?? 0), num(t.nonce), num(r.status), num(r.gasUsed), num(r.gasUsedForL1 ?? 0), num(r.effectiveGasPrice), r.timeboosted ?? null, t.input.slice(0, 10), t.input.length / 2 - 1, r.logs.map((l) => [l.address, l.topics, l.data.length > 1400 ? l.data.slice(0, 1400) : l.data, num(l.logIndex)]), t.value]; }) });
}, Date.now() + 240_000);
log("mostra", JSON.stringify(st), "blocuri", out.size);
console.log("TOPICURI", JSON.stringify(Object.entries(topicCount).sort((a, b) => b[1][0] - a[1][0]).slice(0, 90).map(([k, v]) => [TOPIC.get(k) ?? k, ...v])));
// verificare directa: soldul expeditorului scade exact cu gasUsed * effectiveGasPrice la tranzactiile esuate (starea este inca disponibila pentru blocuri recente)
const arch = live.filter((s) => s.arch >= 0.02); const tests = [];
for (const o of [...out.values()].filter((o) => o.b > H - 320)) { const cnt = {}; for (const x of o.x) cnt[x[2]] = (cnt[x[2]] || 0) + 1; for (const x of o.x) if (x[1] !== 106 && x[11] > o.bf && cnt[x[2]] === 1 && (x[8] === 0)) tests.push([o.b, x]); }
await each(tests.slice(0, 40), 6, async ([b, x]) => { const q = (n) => ask(arch, "eth_getBalance", [x[2], hex(n)]), [p, a] = [BigInt(await q(b - 1)), BigInt(await q(b))]; const paid = p - a, exp = BigInt(x[9]) * BigInt(x[11]); console.log("SOLD", b, x[0], "status", x[8], "platit", String(paid), "gasUsed*effectiveGasPrice", String(exp), paid === exp ? "EGAL" : "diferit"); });
dump("mostra", [...out.values()].sort((a, b) => a.b - b.b));
log("gata"); process.exit(0);
