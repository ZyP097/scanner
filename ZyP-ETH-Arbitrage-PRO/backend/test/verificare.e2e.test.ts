// Probe ale verificarii adverse (ramura verificare-live), pe reteaua locala cu PostgreSQL si Redis. Fiecare test descrie comportamentul
// CORECT; cat timp pica, defectul exista. LIVE este pornit pe reteaua locala cu toate verificarile verzi; cheile sunt cele publice din Hardhat.
//   /home/claude/it-verificare.sh test/verificare.e2e.test.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer as http, type Server } from "node:http";
import { type AddressInfo, connect, createServer as tcp, type Socket } from "node:net";
import { after, afterEach, before, describe, it } from "node:test";
import { Contract, Interface, parseEther, parseUnits, toBeHex, Transaction, zeroPadValue } from "ethers";
import { createServer } from "../api/server.js";
import { Cache } from "../cache/redis.js";
import { loadArtifact } from "../config/network.js";
import { Database } from "../db/database.js";
import { Alerts } from "../monitoring/alerts.js";
import { sleep } from "../shared/util.js";
import { ADMIN, DB, openWorld, PHRASE, REDIS, until } from "./verificare.world.js";

let w: Awaited<ReturnType<typeof openWorld>>; const undo: (() => void)[] = [];
/** Inlocuieste o metoda pana la sfarsitul testului. */
const patch = (o: any, name: string, f: (original: (...a: any[]) => any) => (...a: any[]) => any) => { const original = o[name]; o[name] = f(original); undo.push(() => { o[name] = original; }); };
const count = async (status?: string) => (await w.transactions()).filter((t) => !status || t.status === status).length;
const first = async (what: string, status: string, ms = 20_000) => until(what, async () => (await w.transactions()).find((t) => t.status === status), ms);

describe("Verificare cap-coada", { timeout: 275_000 }, () => {
  before(async () => { w = await openWorld(); });
  afterEach(() => { while (undo.length) undo.pop()!(); });
  after(async () => { await w?.close(); });

  // ---------- LIVE porneste cand nu trebuie ----------
  it("E01 un motor legat la o copie locala (EXECUTION_MODE=TEST) nu poate porni LIVE", async () => {
    const e = await w.fresh("TEST"); await e.gas.gasPrice(0); await e.activateLive(PHRASE, "administrator"); const mode = e.mode;
    await w.gap(); await until("tranzactia", async () => count("SUCCESS")); await sleep(200); const a = (await w.db.analytics()).live;
    assert.deepEqual({ mode, castigInventat: a.realizedProfitUsd, tranzactiiTrimiseLaSequencer: w.received.length }, { mode: "TEST", castigInventat: 0, tranzactiiTrimiseLaSequencer: 0 });
  });
  it("E01b daca nodul nu spune ce este, raspunsul este nu", async () => {
    const e = await w.fresh("TEST"); await e.gas.gasPrice(0); patch(e.provider, "send", (f) => function (this: any, m: string, a: any[]) { return m === "web3_clientVersion" ? Promise.reject(new Error("timeout")) : f.call(this, m, a); });
    await e.activateLive(PHRASE, "administrator"); assert.equal(e.mode, "TEST");
  });
  it("E02 'Opreste LIVE' apasat cat timp activarea este in curs castiga", async () => {
    const e = await w.fresh("SIMULATION"); await e.gas.gasPrice(0); const activation = e.activateLive(PHRASE, "administrator"); await sleep(20); e.deactivateLive("administrator"); assert.equal(e.mode, "SIMULATION"); await activation; assert.equal(e.mode, "SIMULATION");
  });
  it("E03 oprirea de urgenta apasata la sfarsitul activarii nu lasa LIVE pregatit sa porneasca la 'Reporneste'", async () => {
    const e = await w.fresh("SIMULATION"); await e.gas.gasPrice(0); patch(w.db, "security", (f) => async function (this: any, ...a: any[]) { if (a[1] === "live.activate") e.emergencyStop("administrator"); return f.apply(this, a); });
    await e.activateLive(PHRASE, "administrator"); e.resume("administrator"); assert.equal(e.mode, "SIMULATION", "dupa oprirea de urgenta, LIVE cere din nou fraza si verificarile");
  });
  it("E04 o oportunitate aprobata cu regulile din SIMULATION nu este trimisa cu bani reali", async () => {
    const e = await w.fresh("SIMULATION"); await e.gas.gasPrice(0); let activation: Promise<unknown> | null = null, inWork: string | null = null; // cea aprobata inainte ca activarea sa se termine
    patch(w.db, "saveOpportunity", (f) => async function (this: any, ...a: any[]) { if (a[0].status === "APPROVED" && !activation) { activation = e.activateLive(PHRASE, "administrator"); inWork = a[0].id; } if (activation) await activation; return f.apply(this, a); }); // activarea se termina cat timp oportunitatea este in lucru
    await w.gap(); await until("activarea", () => e.mode === "LIVE"); await sleep(2_500); assert.ok(inWork); const sent = await w.transactions(), modes = new Map((await w.db.opportunities(200)).map((o) => [o.id, o.mode])); // ce s-a trimis a fost aprobat din nou, cu regulile din LIVE
    assert.ok(sent.every((t) => t.mode === "LIVE" && modes.get(t.opportunity_id) === "LIVE"), JSON.stringify(sent.map((t) => [t.mode, modes.get(t.opportunity_id), t.opportunity_id === inWork])));
  });
  it("E15 scriptul de verificare scripts/smoke.sh nu porneste LIVE", async () => {
    const e = await w.fresh("SIMULATION"), api = await createServer(e, new Alerts(e.bus, w.db, () => e.settings)), url = await api.listen({ host: "127.0.0.1", port: 0 }); await e.gas.gasPrice(0);
    const line = readFileSync(new URL("../../scripts/smoke.sh", import.meta.url), "utf8").split("\n").find((l) => l.includes("/api/live/activate")) ?? "true"; // exact linia din script, pe un server pregatit pentru LIVE
    try {
      const p = spawn("bash", ["-c", `ok() { echo "OK  $1"; }; fail() { echo "RAU $1"; exit 1; }; ${line}`], { env: { ...process.env, URL: url, T: ADMIN, no_proxy: "127.0.0.1", NO_PROXY: "127.0.0.1" } }); let out = ""; p.stdout.on("data", (d) => (out += d)); const code = await new Promise((f) => p.on("close", f)); await sleep(300);
      assert.equal(e.mode, "SIMULATION", `scriptul a iesit cu codul ${code} si a lasat motorul in ${e.mode}: ${out.slice(0, 90)}`);
    } finally { await api.close(); }
  });
  it("E16 o oportunitate mai veche decat termenul ales de administrator nu este trimisa", async () => {
    let sent = 0; const s = http(async (q, r) => { let d = ""; for await (const c of q) d += c; if (/eth_sendRawTransaction/.test(d)) sent ||= Date.now(); await sleep(80); r.end(await (await fetch(w.world.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: d })).text()); }); await new Promise<void>((f) => s.listen(0, "127.0.0.1", f)); undo.push(() => { s.close(); s.closeAllConnections(); }); // un server RPC obisnuit: 80 ms
    const e = await w.fresh("SIMULATION", { RPC_URLS: `http://127.0.0.1:${(s.address() as AddressInfo).port}` }); await e.updateSettings({ opportunityTtlMs: 500 }, "test"); await w.live(e); await w.gap(); await until("trimiterea", () => sent, 12_000).catch(() => {}); await until("confirmarea", async () => !(await count("PENDING")), 20_000); await e.stop();
    const [t] = await w.transactions(), [o] = (await w.db.opportunities(50)).filter((x) => x.id === t?.opportunity_id); const at = o?.timeline[0].at; assert.ok(!t || sent - at <= 500, `trimisa la ${sent - at} ms dupa detectare, desi expira dupa 500 ms; sansa de executie a fost calculata pentru ${e.settings.executionLatencyMs} ms`);
  });

  // ---------- LIVE continua cand trebuie sa se opreasca ----------
  it("E05 oprirea de urgenta apasata dupa ultima verificare opreste trimiterea", async () => {
    const e = await w.live(await w.fresh("SIMULATION")); let pressed = false;
    patch(w.db, "saveTransaction", (f) => async function (this: any, row: any) { await f.call(this, row); if (row.status === "PENDING" && !pressed) { pressed = true; e.emergencyStop("administrator"); } }); // cat se scrie in baza de date
    await w.gap(); await until("oprirea", () => pressed); await sleep(1_500); const [t] = await w.transactions(), r = await w.rpc.getTransactionReceipt(t.hash); assert.equal(r, null, `trimisa dupa oprire: bloc ${r?.blockNumber}, stare ${t.status}`);
  });
  it("E06 dupa stop() nu mai pleaca nicio tranzactie", async () => {
    const e = await w.live(await w.fresh("SIMULATION")); let stopped = 0, sentAt = 0, stopping: Promise<void> | null = null;
    patch(e.provider, "send", (f) => async function (this: any, m: string, a: any[]) { if (m === "eth_sendRawTransaction") sentAt = Date.now(); return f.call(this, m, a); });
    patch(w.db, "saveTransaction", (f) => async function (this: any, row: any) { await f.call(this, row); if (!stopping) { stopping = e.stop().then(() => { stopped = Date.now(); }); await sleep(800); } }); // SIGTERM cat timp baza de date raspunde greu
    await w.gap(); await until("oprirea", () => stopped); await sleep(1_500); assert.ok(!sentAt || sentAt <= stopped, `motorul s-a declarat oprit, iar tranzactia a plecat dupa ${sentAt - stopped} ms`);
  });

  // ---------- rezultate gresite ----------
  it("E07 un server RPC ramas in urma nu transforma un arbitraj reusit in 'DROPPED'", async () => {
    const servers: Server[] = [], proxy = async (delay: number, behind: boolean) => { const s = http(async (q, r) => { let d = ""; for await (const c of q) d += c; const b = JSON.parse(d); if (delay) await sleep(delay); if (behind && /^eth_getTransaction(Receipt|ByHash)$/.test(b.method)) return void r.end(JSON.stringify({ jsonrpc: "2.0", id: b.id, result: null })); r.end(await (await fetch(w.world.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: d })).text()); }); await new Promise<void>((f) => s.listen(0, "127.0.0.1", f)); servers.push(s); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; };
    undo.push(() => servers.forEach((s) => { s.close(); s.closeAllConnections(); }));
    const e = await w.fresh("SIMULATION", { RPC_URLS: `${await proxy(0, true)},${await proxy(60, false)}` }); await e.updateSettings({ txDeadlineSeconds: 5 }, "test"); await w.live(e); // primul raspunde repede, dar inca nu are receipt-urile; al doilea le are
    await w.gap(); const t = await until("un rezultat", async () => (await w.transactions()).find((x) => x.status !== "PENDING"), 60_000), r = await w.rpc.getTransactionReceipt(t.hash); assert.equal(r!.status, 1);
    await sleep(3_000); const [now] = await w.transactions(); assert.equal(now.status, "SUCCESS", `in retea a reusit in blocul ${r!.blockNumber}; in baza de date: ${now.status}, "${now.error}", eșecuri la rand ${e.breaker.failedInARow}, expunere azi ${(await w.db.today("LIVE")).exposureUsd}`);
  });
  it("E08 dupa o oprire brusca, rezultatul venit la cateva secunde dupa repornire este trecut in istoric", async () => {
    const e = await w.live(await w.fresh("SIMULATION")); e.emergencyStop("test"); await w.gap(); await w.rpc.send("evm_setAutomine", [false]); e.resume("test"); await w.live(e); await until("trimisa", () => count("PENDING")); await until("in retea", () => e.executor.pending);
    (e as any).stopping = true; for (const x of (e as any).timers) clearInterval(x); (e.provider as any).send = () => Promise.reject(new Error("proces oprit")); await sleep(300); // kill -9
    const next = w.use(w.engine("SIMULATION")); await next.start(); await w.rpc.send("evm_mine", []); await w.rpc.send("evm_setAutomine", [true]); const [t] = await w.transactions(); assert.equal((await w.rpc.getTransactionReceipt(t.hash))!.status, 1);
    await sleep(Number(process.env.RECHECK_MS ?? 20_000)); assert.equal((await w.transactions())[0].status, "SUCCESS", "nimeni nu mai cauta rezultatul pana la urmatoarea repornire");
  });
  it("E09 o ocazie disparuta chiar inainte de trimitere nu este o 'tranzactie esuata'", async () => {
    const e = await w.live(await w.fresh("SIMULATION")); let taken = false;
    patch(e.provider, "send", (f) => async function (this: any, m: string, a: any[]) { if (m === "eth_estimateGas" && !taken) { taken = true; await w.trade(w.T.USDC.address, w.T.WETH.address, parseUnits("3900", 6)); } return f.call(this, m, a); }); // alt bot, intre eth_call si eth_estimateGas
    await w.gap(); await until("estimarea", () => taken); await sleep(1_000); assert.equal(await count(), 0); assert.equal(e.breaker.failedInARow, 0, "nu s-a trimis nimic, dar siguranta a numarat un esec; dupa trei, LIVE se opreste singur");
  });
  it("E10 trezoreria trimite bani in acelasi bloc: profitul ramane verificat si LIVE continua", async () => {
    const e = await w.live(await w.fresh("SIMULATION")), treasury = await w.rpc.getSigner(3), { WETH, USDC } = w.T; await (await w.erc20(WETH.address, w.trader).mint(treasury.address, parseEther("5"))).wait(); await (await w.erc20(USDC.address, w.trader).mint(treasury.address, parseUnits("9000", 6))).wait();
    e.emergencyStop("test"); await w.gap(); await w.rpc.send("evm_setAutomine", [false]); e.resume("test"); await w.live(e); await until("in retea", () => e.executor.pending);
    await w.erc20(WETH.address, treasury).transfer(w.trader.address, parseEther("1"), { gasLimit: 200_000 }); await w.erc20(USDC.address, treasury).transfer(w.trader.address, parseUnits("1000", 6), { gasLimit: 200_000 }); await w.rpc.send("evm_mine", []); await w.rpc.send("evm_setAutomine", [true]);
    const t = await first("confirmarea", "SUCCESS"); await sleep(300); assert.deepEqual({ verificat: t.balance_verified, oprit: e.breaker.reason }, { verificat: true, oprit: null });
  });
  it("E11 o singura citire esuata a soldului nu opreste LIVE si nu scoate profitul din socoteala", async () => {
    const e = await w.live(await w.fresh("SIMULATION")); let failed = 0;
    patch(e.provider, "send", (f) => async function (this: any, m: string, a: any[]) { if (m === "eth_call" && /^0x[0-9a-f]+$/.test(a[1]) && !failed++) throw new Error("header not found"); return f.call(this, m, a); }); // serverul nu are inca blocul
    await w.gap(); const t = await first("confirmarea", "SUCCESS"); await sleep(300); assert.deepEqual({ verificat: t.balance_verified, oprit: e.breaker.reason }, { verificat: true, oprit: null });
  });
  it("E12 profitul trimis in alta parte decat trezoreria configurata nu este 'verificat'", async () => {
    const e = await w.live(await w.fresh("SIMULATION", { TREASURY_ADDRESS: w.world.treasury })), stranger = (await w.rpc.getSigner(9)).address, z = new Contract(w.world.contract, ["function setProfitRecipient(address)"], await w.rpc.getSigner(0)) as any;
    await (await z.setProfitRecipient(stranger)).wait(); await e.executor.refreshContract(); /* citirea de la 30 de secunde */ await w.gap(); await until("tranzactia", () => count("SUCCESS"), 12_000).catch(() => {}); const t = (await w.transactions()).find((x) => x.status === "SUCCESS" && x.balance_verified);
    assert.equal(t?.hash, undefined, `profitul a plecat la ${stranger}; motorul spune: verificat, net ${t?.net_profit_usd} $, puncte picate in lista LIVE: ${(await e.checklist()).filter((x) => !x.ok).length}`);
  });

  it("E20 un server RPC care inventeaza un receipt nu produce un profit 'verificat'", async () => {
    const abi = new Interface(loadArtifact("ZyPArbitrage").abi), servers: Server[] = [], BLOCK = "0x" + "ab".repeat(32); let fake: any = null; undo.push(() => servers.forEach((s) => { s.close(); s.closeAllConnections(); }));
    const node = async (delay: number, liar: boolean) => { const s = http(async (q, r) => {
      let d = ""; for await (const c of q) d += c; const b = JSON.parse(d), reply = (x: object) => r.end(JSON.stringify({ jsonrpc: "2.0", id: b.id, ...x })), forward = async () => (await fetch(w.world.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: d })).text(); if (delay) await sleep(delay);
      if (b.method === "eth_getLogs" && b.params[0].blockHash === BLOCK) return reply({ error: { code: -32000, message: "unknown block" } }); // ca geth si Nitro
      if (b.method === "eth_getTransactionReceipt" && liar && fake?.transactionHash === b.params[0]) return reply({ result: fake });
      if (b.method !== "eth_sendRawTransaction") return r.end(await forward());
      const tx = Transaction.from(b.params[0]); // tranzactia nu ajunge niciodata in retea; serverul mincinos pretinde ca a reusit
      if (liar && tx.data.length > 2) { const x = abi.decodeFunctionData("execute", tx.data)[0], profit = x.minProfit + 1_000n, at = { blockHash: BLOCK, blockNumber: toBeHex(await w.rpc.getBlockNumber()), transactionHash: tx.hash, transactionIndex: "0x0", removed: false };
        fake = { ...at, from: tx.from, to: tx.to, contractAddress: null, status: "0x1", type: "0x2", gasUsed: "0x99999", cumulativeGasUsed: "0x99999", effectiveGasPrice: "0x10000", logsBloom: "0x" + "00".repeat(256), logs: [{ ...at, logIndex: "0x0", address: tx.to, ...abi.encodeEventLog("ArbitrageExecuted", [x.opportunityId, x.asset, x.amount, 0n, profit, w.world.treasury]) }, { ...at, logIndex: "0x1", address: x.asset, topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", zeroPadValue(tx.to!, 32), zeroPadValue(w.world.treasury, 32)], data: toBeHex(profit, 32) }] }; }
      return reply({ result: tx.hash });
    }); await new Promise<void>((f) => s.listen(0, "127.0.0.1", f)); servers.push(s); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; };
    const e = await w.fresh("SIMULATION", { RPC_URLS: `${await node(0, true)},${await node(40, false)}` }); await e.updateSettings({ txDeadlineSeconds: 5 }, "test"); await w.live(e); await w.gap(); const t = await until("un rezultat", async () => (await w.transactions()).find((x) => x.status !== "PENDING"), 60_000); await sleep(500);
    assert.equal(await w.rpc.getTransactionReceipt(t.hash), null); const [now] = await w.transactions(); assert.deepEqual({ verificat: now.status === "SUCCESS" && now.balance_verified === true, realizat: (await w.db.analytics()).live.realizedProfitUsd }, { verificat: false, realizat: 0 }, "tranzactia nu exista in retea");
  });
  it("E19 o tranzactie blocata este inlocuita cu una care plateste mai mult decat ea", async () => {
    const e = await w.fresh("SIMULATION"); await e.updateSettings({ txDeadlineSeconds: 5 }, "test"); e.emergencyStop("test"); await w.gap(); await w.rpc.send("evm_setAutomine", [false]); e.resume("test"); await w.live(e); await until("in retea", () => e.executor.pending); e.emergencyStop("test"); // fara alte trimiteri
    await until("renuntarea", () => count("DROPPED"), 60_000); await sleep(1_500); const own = e.executor.wallet!.address.toLowerCase(), waiting = ((await w.rpc.send("eth_getBlockByNumber", ["pending", true])).transactions as any[]).filter((t) => t.from === own); await w.rpc.send("evm_mine", []); await w.rpc.send("evm_setAutomine", [true]);
    assert.deepEqual(waiting.map((t) => t.to), [own], `in asteptare a ramas tranzactia de arbitraj: ${waiting.map((t) => `nonce ${Number(t.nonce)}, taxa maxima ${Number(t.maxFeePerGas) / 1e9} gwei, bacsis ${Number(t.maxPriorityFeePerGas) / 1e9} gwei`).join("; ")}`);
  });

  // ---------- pornire si acces ----------
  it("E13 baza de date porneste mai greu decat motorul: oprirea de urgenta si limitele nu sunt uitate", async () => {
    const e = await w.fresh("SIMULATION"); await e.updateSettings({ maxLoanUsd: 1_000 }, "administrator"); e.emergencyStop("administrator"); await until("salvata", async () => (await w.db.getSetting<any>("breaker"))?.emergencyStop); await e.stop();
    const late = new Database(DB); late.ok = false; const next = w.use(w.engine("SIMULATION", {}, late)); await next.start(); await until("baza de date revine", () => late.ok, 25_000); await sleep(1_000);
    try { w.teach(next); await until("piata", () => next.estimates.length > 0 && next.addressChecks); await next.gas.gasPrice(0); (next.env as any).AUDIT_CODEHASH = next.executor.contractState!.codehash; await next.activateLive(PHRASE, "administrator"); assert.deepEqual({ oprit: next.breaker.emergencyStop, maxLoanUsd: next.settings.maxLoanUsd, mode: next.mode }, { oprit: true, maxLoanUsd: 1_000, mode: "SIMULATION" }); } finally { await next.stop(); await sleep(500); await late.close(); }
  });
  it("E14 un vizitator fara token nu poate consuma cota RPC a botului prin lista de verificari", async () => {
    const e = await w.fresh("SIMULATION"), api = await createServer(e, new Alerts(e.bus, w.db, () => e.settings)); let calls = 0;
    patch(e.executor.contract!, "state", (f) => async function (this: any, ...a: any[]) { calls++; return f.apply(this, a); }); try { await api.inject({ url: "/api/live/checklist" }); const one = calls; for (let i = 0; i < 20; i++) await api.inject({ url: "/api/live/checklist" }); assert.ok(calls - one <= 2, `20 de cereri anonime au citit contractul din retea de ${calls - one} ori (circa 18 apeluri RPC de fiecare data)`); } finally { await api.close(); }
  });
  it("E17 diferentele vazute pe o copie locala nu devin 'sansa de executie' pentru LIVE", async () => {
    const e = await w.fresh("TEST"); e.analyzer.closed.length = 0; await w.db.pool.query("TRUNCATE market_gaps"); e.emergencyStop("test"); for (let i = 0; i < 2; i++) { await w.gap(); await sleep(900); await w.trade(w.T.USDC.address, w.T.WETH.address, parseUnits("3900", 6)); await sleep(500); } await until("diferente", () => e.analyzer.closed.length > 0, 10_000); await sleep(300); await e.stop();
    const next = w.use(w.engine("SIMULATION")); await next.start(); assert.equal(next.analyzer.closed.length, 0, `motorul pentru piata reala a incarcat ${next.analyzer.closed.length} observatii facute pe reteaua de proba, unde nu exista concurenta`);
  });
  it("E18 Redis care tace, cu conexiunea deschisa, este semnalat si nu blocheaza motorul pentru totdeauna", async () => {
    const real = new URL(REDIS); let silent = false; const sockets: Socket[] = [], tunnel = tcp((a) => { const b = connect(Number(real.port), real.hostname); sockets.push(a, b); a.on("data", (d) => { if (!silent) b.write(d); }); b.on("data", (d) => { if (!silent) a.write(d); }); for (const x of [a, b]) x.on("error", () => {}); });
    await new Promise<void>((f) => tunnel.listen(0, "127.0.0.1", f)); undo.push(() => { silent = false; sockets.forEach((x) => x.destroy()); tunnel.close(); });
    const c = new Cache(`redis://127.0.0.1:${(tunnel.address() as AddressInfo).port}${real.pathname}`); assert.ok(await c.connect()); silent = true;
    const answer = await Promise.race([c.claim("0xabc").then((v) => `raspuns: ${v}`), sleep(12_000).then(() => "niciun raspuns in 12 secunde")]), ping = await Promise.race([c.ping().then((v) => `raspuns: ${v}`), sleep(3_000).then(() => "niciun raspuns")]); c.client.disconnect();
    assert.deepEqual({ claim: answer, ping }, { claim: "raspuns: false", ping: "raspuns: false" }, "executorul si verificarea de sanatate raman agatate; nicio alerta");
  });
});
