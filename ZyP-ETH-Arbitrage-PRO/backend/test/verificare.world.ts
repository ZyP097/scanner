// Lumea locala a testelor de verificare: aceeasi retea ca in integration.test.ts, cu posibilitatea de a porni motorul in orice mod,
// cu toate conditiile pentru LIVE indeplinite. Fiecare proba porneste de la o retea, o baza de date si un Redis curate.
import assert from "node:assert/strict";
import { createServer as http } from "node:http";
import type { AddressInfo } from "node:net";
import { Cache } from "../cache/redis.js";
import { loadEnv } from "../config/env.js";
import { loadNetwork } from "../config/network.js";
import { Database } from "../db/database.js";
import { Engine } from "../engine.js";
import { CONFIRMATION_PHRASE } from "../executor/live-gate.js";
import { ADMIN, emptyDatabase, erc20, EXECUTOR, startChain, trade, until } from "./support.js";

export { ADMIN, until }; export const DB = process.env.TEST_DATABASE_URL!, REDIS = process.env.TEST_REDIS_URL!, PORT = Number(process.env.TEST_RPC_PORT ?? 18545), PHRASE = CONFIRMATION_PHRASE;

export async function openWorld() {
  assert.ok(DB && REDIS, "seteaza TEST_DATABASE_URL si TEST_REDIS_URL"); await emptyDatabase(DB); const chain = await startChain("scripts/local-world.ts", PORT), { world, rpc } = chain, trader = await rpc.getSigner(6);
  // un "sequencer" care noteaza ce primeste
  const received: string[] = [], seq = http(async (q, r) => { let d = ""; for await (const c of q) d += c; const b = JSON.parse(d); if (b.params[0] !== "0x") received.push(b.params[0]); r.end(JSON.stringify({ jsonrpc: "2.0", id: b.id, error: { code: -32000, message: "sequencer de proba" } })); });
  await new Promise<void>((f) => seq.listen(0, "127.0.0.1", f)); const sequencer = `http://127.0.0.1:${(seq.address() as AddressInfo).port}`;
  const db = new Database(DB); await db.migrate(); const cache = new Cache(REDIS); assert.ok(await cache.connect()); await cache.client.flushdb();
  /** Motorul; mode = EXECUTION_MODE din .env */
  const engine = (mode: "TEST" | "SIMULATION", extra: Record<string, string> = {}, database: Database = db) => {
    const env = loadEnv({ EXECUTION_MODE: mode, TEST_RPC_URL: world.rpc, RPC_URLS: world.rpc, DATABASE_URL: DB, REDIS_URL: REDIS, CONTRACT_ADDRESS: world.contract, TREASURY_ADDRESS: world.treasury, EXECUTOR_PRIVATE_KEY: EXECUTOR, ADMIN_TOKEN: ADMIN, SCAN_INTERVAL_MS: "150", LIVE_TRADING_ALLOWED: "true", AUDIT_REPORT_URL: "https://exemplu.invalid/nu-este-un-audit-doar-un-test", ...extra });
    const net = loadNetwork("local", chain.file.replace(".json", ".network.json")); net.sequencerEndpoint = sequencer; const e = new Engine(env, net, database, cache);
    if (mode === "SIMULATION") { const p = e.provider as any, send = p.send, each = p.askEach, VERSION = "nitro/v3/linux-amd64"; p.send = function (m: string, a: any[]) { return m === "web3_clientVersion" ? Promise.resolve(VERSION) : send.call(this, m, a); }; p.askEach = function (m: string, a: any[]) { return m === "web3_clientVersion" ? Promise.resolve([VERSION]) : each.call(this, m, a); }; } // ca un server public
    return e;
  };
  /** Analizatorul are deja istoric, ca in LIVE dupa o luna de simulare. */
  const teach = (e: Engine) => e.analyzer.load(Array.from({ length: 60 }, (_, i) => ({ id: `invatat-${i}-${Math.random()}`, startedAt: i, routeId: "r", dexes: "CAMELOT_V3+UNISWAP_V3", features: [3, 5, 2, 0, 1, 0, 3, 3], marginBps: 20, lifetimeMs: i % 10 ? 5_000 : 100, survived: i % 10 !== 0, worthUsd: 0.5, horizonMs: e.settings.executionLatencyMs })));
  const ready = async (e: Engine) => { await e.start(); await e.updateSettings({ minNetProfitUsd: 0.5, maxRiskScore: 90, minExecutionProbability: 0 }, "test"); teach(e); await until("piata", () => e.scans > 3 && e.estimates.length > 0 && e.addressChecks); await e.gas.gasPrice(0); (e.env as any).AUDIT_CODEHASH = e.executor.contractState!.codehash; return e; };
  /** Retea, baza de date si Redis curate si un motor nou: probele nu depind una de alta. */
  let snapshot = await rpc.send("evm_snapshot", []), current: Engine | undefined;
  const fresh = async (mode: "TEST" | "SIMULATION", extra: Record<string, string> = {}, database: Database = db) => {
    if (current && !(current as any).stopping) await current.stop(); await rpc.send("evm_setAutomine", [true]); await rpc.send("evm_revert", [snapshot]); snapshot = await rpc.send("evm_snapshot", []);
    await db.pool.query("TRUNCATE transactions, ai_analysis, opportunities, settings, security_logs, system_events CASCADE"); await cache.client.flushdb(); received.length = 0; return (current = await ready(engine(mode, extra, database)));
  };
  /** LIVE pe reteaua locala: toate verificarile sunt verzi, deci orice refuz este o problema a probei. */
  const live = async (e: Engine) => { await e.gas.gasPrice(0); const items = await e.activateLive(PHRASE, "administrator"); assert.equal(e.mode, "LIVE", JSON.stringify(items.filter((i) => !i.ok))); return e; };
  const use = (e: Engine) => (current = e), T = world.network.tokens, move = (tokenIn: string, tokenOut: string, amount: bigint) => trade(chain, trader, tokenIn, tokenOut, amount);
  const close = async () => { if (current && !(current as any).stopping) await current.stop(); await cache.close(); await db.close(); seq.close(); seq.closeAllConnections(); chain.stop(); };
  return { world, T, rpc, trader, erc20: (a: string, by: any = rpc) => erc20(a, by), trade: move, db, cache, engine, ready, teach, fresh, live, use, received, close, transactions: () => db.transactions(100), /** ~1% mai ieftin pe Camelot: motorul are ce sa inchida */ gap: () => move(T.WETH.address, T.USDC.address, 2_500_000_000_000_000_000n) };
}
