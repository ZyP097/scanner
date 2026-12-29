// Repetitia modului LIVE, cap-coada, cu bani de proba. Motorul porneste in SIMULATION pe un server RPC care se poarta ca unul public,
// deci trece prin exact aceleasi verificari, activare si trimitere ca pe reteaua adevarata. Nimic nu pleaca de pe acest calculator:
// si serverul RPC, si sequencerul sunt pe 127.0.0.1, iar testul refuza sa inceapa altfel.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { Contract, keccak256 } from "ethers";
import { createServer } from "../api/server.js";
import type { Cache } from "../cache/redis.js";
import { loadEnv } from "../config/env.js";
import type { NetworkConfig } from "../config/network.js";
import type { Settings } from "../config/settings.js";
import type { Database } from "../db/database.js";
import { Engine } from "../engine.js";
import { CONFIRMATION_PHRASE } from "../executor/live-gate.js";
import { Alerts } from "../monitoring/alerts.js";
import { sleep } from "../shared/util.js";
import { ADMIN, AUTH, type Chain, erc20, EXECUTOR, publicRpc, until } from "./support.js";

export interface Stage { chain: Chain; network: NetworkConfig; db: Database; cache: Cache; settings: Partial<Settings>; scanMs: number; patience: number; /** Muta pretul pana cand motorul vede ce asteapta testul. */ openGap: (what: string, seen: () => Promise<unknown> | unknown) => Promise<void> }

export function liveRehearsal(stage: () => Stage) {
  let s: Stage, rpc: Awaited<ReturnType<typeof publicRpc>>, sequencer: typeof rpc, network: NetworkConfig, codehash: string, engine: Engine, api: Awaited<ReturnType<typeof createServer>>;
  const make = (extra: Record<string, string> = {}) => new Engine(loadEnv({ EXECUTION_MODE: "SIMULATION", RPC_URLS: rpc.url, CONTRACT_ADDRESS: s.chain.world.contract, TREASURY_ADDRESS: s.chain.world.treasury, EXECUTOR_PRIVATE_KEY: EXECUTOR, ADMIN_TOKEN: ADMIN, LIVE_TRADING_ALLOWED: "true", AUDIT_REPORT_URL: "https://exemplu.invalid/nu-este-un-audit-doar-un-test", AUDIT_CODEHASH: codehash, SCAN_INTERVAL_MS: String(s.scanMs), ...extra }), network, s.db, s.cache);
  const boot = async () => { engine = make(); (engine.provider as any).timeoutMs = 60_000; api = await createServer(engine, new Alerts(engine.bus, s.db, () => engine.settings)); await engine.start(); };
  const post = (url: string, payload?: object, headers: Record<string, string> = AUTH) => api.inject({ method: "POST", url, headers, payload }), activate = (phrase = CONFIRMATION_PHRASE, headers: Record<string, string> = AUTH) => post("/api/live/activate", { phrase }, headers);
  const all = () => s.db.transactions(200), live = async () => (await all()).filter((t) => t.mode === "LIVE"), wins = async () => (await live()).filter((t) => t.status === "SUCCESS"), nonce = () => s.chain.rpc.getTransactionCount(s.chain.world.executor);
  const treasury = async () => Object.fromEntries(await Promise.all(Object.keys(network.loanAssets).map(async (k) => [k, BigInt(await erc20(network.tokens[k].address, s.chain.rpc).balanceOf(s.chain.world.treasury))]))) as Record<string, bigint>;
  const refused = (r: any) => r.json().items.filter((i: any) => !i.ok).map((i: any) => i.id).sort(), pauser = async (signer: number) => new Contract(s.chain.world.contract, ["function pause()", "function unpause()"], await s.chain.rpc.getSigner(signer)) as any;
  /** Daca nu se intampla ce asteptam, spune de ce a refuzat motorul. */
  const explained = async (wait: Promise<unknown>) => { try { await wait; } catch (e) { throw new Error(`${(e as Error).message}; ultimele oportunitati: ${JSON.stringify((await s.db.opportunities(4)).map((o) => [o.mode, o.status, o.path, o.net_profit_usd, o.reasons, o.timeline.at(-1)?.detail]))}`); } };
  /** O diferenta noua, respectiv cea ramasa deschisa: pe reteaua de proba nu o ia nimeni altcineva. */
  const gap = (what: string, seen: () => Promise<unknown> | unknown) => explained(s.openGap(what, seen)), remaining = (what: string, seen: () => Promise<unknown> | unknown) => explained(until(what, seen, s.patience));
  const simulated = async (since: number) => (await s.db.opportunities(50)).filter((o) => o.mode === "SIMULATION" && o.status === "SIMULATED" && +o.detected_at >= since);

  before(async () => {
    s = stage(); rpc = await publicRpc(s.chain.world.rpc); sequencer = await publicRpc(s.chain.world.rpc, "eth_sendRawTransaction"); network = { ...s.network, sequencerEndpoint: sequencer.url };
    for (const u of [rpc.url, network.sequencerEndpoint, s.chain.world.rpc]) assert.match(u, /^http:\/\/127\.0\.0\.1:\d+$/); // nimic nu are voie sa ajunga pe o retea adevarata
    codehash = keccak256(await s.chain.rpc.getCode(s.chain.world.contract)); await boot(); await engine.updateSettings(s.settings, "test");
  });
  after(async () => { await engine?.stop(); await api?.close(); rpc?.close(); sequencer?.close(); });

  it("porneste in SIMULATION: gaseste diferenta, dar nu trimite nimic", async () => {
    assert.equal(engine.mode, "SIMULATION"); const t = Date.now(), n = await nonce(); await until("piata", () => engine.marketRows().length > 0, s.patience);
    await gap("oportunitate simulata", async () => (await simulated(t)).length); assert.equal((await live()).length, 0); assert.equal(rpc.sent.length + sequencer.sent.length, 0); assert.equal(await nonce(), n);
  });

  it("LIVE ramane oprit fara token, cu fraza gresita sau cu o singura verificare picata", async () => {
    assert.equal((await activate(CONFIRMATION_PHRASE, {})).statusCode, 401); assert.equal((await activate("activez live")).statusCode, 409); assert.equal(engine.mode, "SIMULATION");
    await (await (await pauser(2)).pause()).wait(); const r = await activate(); assert.equal(r.statusCode, 409); assert.deepEqual(refused(r), ["analyzer", "simulation", "unpaused"]); assert.equal(engine.mode, "SIMULATION"); await (await (await pauser(0)).unpause()).wait();
    const bad = async (id: string, extra: Record<string, string>) => { const e = make(extra), i = (await e.checklist()).find((x) => x.id === id)!; assert.equal(i.ok, false, `${id}: ${i.detail}`); };
    await bad("audit", { AUDIT_CODEHASH: "0x" + "11".repeat(32) }); await bad("audit", { AUDIT_REPORT_URL: "" }); await bad("server", { LIVE_TRADING_ALLOWED: "false" }); await bad("treasury", { TREASURY_ADDRESS: "" }); await bad("treasury", { TREASURY_ADDRESS: s.chain.world.executor }); await bad("wallet", { EXECUTOR_PRIVATE_KEY: "0x" + "22".repeat(32) }); await bad("gas", { EXECUTOR_PRIVATE_KEY: "0x" + "22".repeat(32) });
    await bad("network", { RPC_URLS: s.chain.world.rpc }); assert.equal((await live()).length, 0);
  });

  it("fara destule observatii ale pietei LIVE nu porneste: sansa de executie nu se poate estima", async () => {
    assert.deepEqual(refused(await activate()), ["analyzer"]); // restul listei este gata
    // 25 de diferente observate, ca si cum simularea ar fi mers o vreme; 20 dintre ele au tinut mai mult de 500 ms
    await s.db.pool.query("INSERT INTO market_gaps (id, started_at, route_id, dexes, margin_bps, features, horizon_ms, worth_usd, lifetime_ms, survived) SELECT 'proba-' || i, now() - make_interval(mins => i), 'proba', 'CAMELOT_V3+UNISWAP_V3', 8, ARRAY[2, 5, 2, 0, 1, 0, 3, 3], 500, 0.5, CASE WHEN i % 5 = 0 THEN 200 ELSE 900 END, i % 5 <> 0 FROM generate_series(1, 25) i");
    engine.analyzer.load(await s.db.loadGaps()); assert.ok(engine.analyzer.observations >= 25);
  });

  it("cu toate verificarile trecute si fraza corecta, LIVE porneste si executa diferenta", async () => {
    const before = await treasury(), n = await nonce(), r = await activate(); assert.equal(r.statusCode, 200, JSON.stringify(r.json().items.filter((i: any) => !i.ok))); assert.equal(r.json().mode, "LIVE"); assert.ok(r.json().items.length >= 16 && r.json().items.every((i: any) => i.ok));
    await remaining("diferenta aprobata in simulare", async () => (await wins()).length); const [t] = await wins(), after = await treasury(); assert.equal(t.balance_verified, true); assert.ok(t.net_profit_usd >= engine.settings.minNetProfitUsd); assert.ok(after[t.asset] - before[t.asset] >= BigInt(t.profit) && BigInt(t.profit) > 0n);
    const receipt = await s.chain.rpc.getTransactionReceipt(t.hash); assert.equal(receipt!.status, 1); assert.equal(await nonce(), n + (await live()).length); // un nonce pentru fiecare tranzactie, nimic in plus
    const hashes = (list: string[]) => new Set(list.map((x) => keccak256(x))); assert.ok(hashes(rpc.sent).has(t.hash) && hashes(sequencer.sent).has(t.hash), "aceeasi tranzactie semnata, la serverul RPC si la sequencer");
    const a = (await api.inject({ url: "/api/analytics" })).json(), sum = (await wins()).reduce((v, x) => v + x.net_profit_usd, 0); assert.ok(Math.abs(a.live.realizedProfitUsd - sum) < 1e-9 && a.live.successful >= 1 && a.live.dailyUsd > 0); assert.equal((await api.inject({ url: "/api/overview" })).json().status.live, "ACTIV");
    console.log(`      LIVE, ${network.name}, copie de proba: ${t.path}, profit net ${t.net_profit_usd.toFixed(2)} $ in bani de proba, ${t.gas_used} gas`);
  });

  it("in LIVE limitele pot fi doar inasprite", async () => {
    const put = (payload: object) => api.inject({ method: "PUT", url: "/api/settings", headers: AUTH, payload }), now = engine.settings;
    for (const p of [{ maxLoanUsd: now.maxLoanUsd + 1 }, { minNetProfitUsd: now.minNetProfitUsd / 2 }, { minPoolLiquidityUsd: now.minPoolLiquidityUsd - 1 }, { txDeadlineSeconds: now.txDeadlineSeconds + 1 }, { opportunityTtlMs: now.opportunityTtlMs + 1 }, { maxPendingTransactions: now.maxPendingTransactions + 1 }, { tokenWhitelist: [...now.tokenWhitelist, "NOU"] }]) { const r = await put(p); assert.equal(r.statusCode, 409, JSON.stringify(p)); assert.match(r.json().error, new RegExp(Object.keys(p)[0])); }
    assert.deepEqual(engine.settings, now); assert.equal((await put({ maxLoanUsd: now.maxLoanUsd - 1 })).statusCode, 200); assert.equal(engine.settings.maxLoanUsd, now.maxLoanUsd - 1);
  });

  it("oprirea de urgenta apasata in ultima clipa castiga: tranzactia semnata nu mai pleaca", async () => {
    const db = s.db as any, save = db.saveTransaction, n = await nonce(), count = (await live()).length, sent = rpc.sent.length + sequencer.sent.length; let pressed = false;
    db.saveTransaction = async function (t: any) { await save.call(this, t); if (t.status === "PENDING" && !pressed) { pressed = true; assert.equal((await post("/api/emergency-stop")).statusCode, 200); } };
    try { await gap("oprirea", () => pressed); await until("randul inchis", async () => (await live()).length > count && (await live())[0].status !== "PENDING", s.patience); } finally { db.saveTransaction = save; }
    const [t] = await live(); assert.equal(t.status, "CANCELLED"); await sleep(1_500); assert.equal(rpc.sent.length + sequencer.sent.length, sent); assert.equal(await nonce(), n); assert.equal(engine.mode, "SIMULATION"); assert.equal((await live()).length, count + 1);
  });

  it("dupa oprire LIVE nu revine singur; dupa o noua activare ia diferenta ramasa", async () => {
    assert.deepEqual(refused(await activate()), ["breaker"]); assert.equal(engine.mode, "SIMULATION"); const count = (await wins()).length; await post("/api/resume"); assert.equal(engine.mode, "SIMULATION"); await sleep(4_000); assert.equal((await wins()).length, count);
    const r = await activate(); assert.equal(r.statusCode, 200, JSON.stringify(r.json().items.filter((i: any) => !i.ok)));
    await s.chain.rpc.send("evm_mine", []); // pe Arbitrum vine alt bloc la 250 ms; copia sta pe loc, iar motorul nu incearca de doua ori aceeasi oportunitate din acelasi bloc
    await remaining("diferenta ramasa", async () => (await wins()).length > count);
  });

  it("siguranta automata inchide si ea modul LIVE", async () => {
    assert.equal(engine.mode, "LIVE"); engine.breaker.trip("proba"); assert.equal(engine.mode, "SIMULATION"); await post("/api/resume"); assert.equal(engine.mode, "SIMULATION");
    assert.equal((await activate()).statusCode, 200); assert.equal((await post("/api/live/deactivate")).json().mode, "SIMULATION"); assert.equal(engine.mode, "SIMULATION");
  });

  it("o repornire nu pastreaza LIVE si regaseste rezultatul unei tranzactii ramase fara raspuns", async () => {
    assert.equal((await activate()).statusCode, 200); assert.equal(engine.mode, "LIVE"); await engine.stop(); await api.close();
    const [t] = await wins(); await s.db.pool.query("UPDATE transactions SET status='PENDING', confirmed_at=NULL, block_number=NULL, gas_used=NULL, gas_price=NULL, gas_usd=NULL, profit=NULL, loan_fee=NULL, gross_profit_usd=NULL, net_profit_usd=NULL, priority_fee_usd=NULL, balance_verified=NULL WHERE hash=$1", [t.hash]); // ca si cum procesul ar fi cazut dupa trimitere
    const n = await nonce(); await boot(); assert.equal(engine.mode, "SIMULATION"); const again = await until("rezultatul regasit", async () => (await wins()).find((x) => x.hash === t.hash), s.patience);
    assert.equal(again.profit, t.profit); assert.equal(again.gas_used, t.gas_used); assert.ok(t.priority_fee_usd > 0 && Math.abs(again.priority_fee_usd / t.priority_fee_usd - 1) < 0.05); assert.equal(again.balance_verified, true); assert.equal(await nonce(), n); // oferta, la pretul ETH de acum
  });
}
