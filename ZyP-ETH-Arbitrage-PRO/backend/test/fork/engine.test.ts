// Modul TEST, asa cum il cere planul: motorul intreg pe o copie locala a retelei Arbitrum One, cu Aave, Uniswap, Camelot si Chainlink
// adevarate si toate fondurile pe care le urmareste. Are nevoie de ARBITRUM_FORK_RPC_URL, TEST_DATABASE_URL si TEST_REDIS_URL.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Contract, formatEther, JsonRpcProvider, parseEther } from "ethers";
import pg from "pg";
import { Cache } from "../../cache/redis.js";
import { loadEnv } from "../../config/env.js";
import { loadNetwork } from "../../config/network.js";
import { Database } from "../../db/database.js";
import { Engine } from "../../engine.js";
import { Alerts } from "../../monitoring/alerts.js";
import { sleep } from "../../shared/util.js";

const DB = process.env.TEST_DATABASE_URL, REDIS = process.env.TEST_REDIS_URL, PORT = Number(process.env.TEST_RPC_PORT ?? 18546);
const EXECUTOR = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"; // cheia publica de test nr. 1 din Hardhat
const root = fileURLToPath(new URL("../../../", import.meta.url)), file = join(mkdtempSync(join(tmpdir(), "zyp-")), "world.json");
let node: ChildProcess, world: any, rpc: JsonRpcProvider, trader: any, db: Database, cache: Cache, engine: Engine;
const until = async (what: string, f: () => Promise<any> | any, ms: number) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) return assert.fail(`${what}: nu s-a intamplat in ${ms} ms`); await sleep(500); } };
const wins = async () => (await db.transactions(50)).filter((t) => t.status === "SUCCESS");

describe("Modul TEST pe o copie a retelei Arbitrum One", { timeout: 1_200_000 }, () => {
  before(async () => {
    assert.ok(process.env.ARBITRUM_FORK_RPC_URL && DB && REDIS, "seteaza ARBITRUM_FORK_RPC_URL, TEST_DATABASE_URL si TEST_REDIS_URL");
    const admin = new pg.Client({ connectionString: DB }); await admin.connect(); await admin.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public"); await admin.end();
    node = spawn("npx", ["hardhat", "run", "scripts/fork-world.ts"], { cwd: root, env: { ...process.env, LOCAL_RPC_PORT: String(PORT), LOCAL_WORLD_FILE: file }, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let out = ""; for (const s of [node.stdout!, node.stderr!]) s.on("data", (d) => (out += d)); await until("copia retelei", () => { if (node.exitCode !== null) assert.fail(out.slice(-2_000)); return out.includes("READY"); }, 420_000);
    world = JSON.parse(readFileSync(file, "utf8")); rpc = new JsonRpcProvider(world.rpc, 42161, { staticNetwork: true, cacheTimeout: -1 }); trader = await rpc.getSigner(6);
    db = new Database(DB!); await db.migrate(); cache = new Cache(REDIS!); await cache.connect(); await cache.client.flushdb();
    const env = loadEnv({ EXECUTION_MODE: "TEST", TEST_RPC_URL: world.rpc, DATABASE_URL: DB, REDIS_URL: REDIS, CONTRACT_ADDRESS: world.contract, EXECUTOR_PRIVATE_KEY: EXECUTOR, SCAN_INTERVAL_MS: "500" });
    engine = new Engine(env, loadNetwork("arbitrum"), db, cache); new Alerts(engine.bus, db, () => engine.settings); await engine.start(); await engine.updateSettings({ minNetProfitUsd: 0.1, maxRiskScore: 95, minExecutionProbability: 0 }, "test");
  });
  after(async () => { await engine?.stop(); await cache?.close(); await db?.close(); rpc?.destroy(); if (node?.pid) try { process.kill(-node.pid); } catch { /* deja oprit */ } });

  it("citeste fondurile adevarate si compara trasee cu schimburi exacte", async () => {
    await until("tabelul pietei", () => engine.marketRows().length >= 5, 420_000); assert.equal(engine.mode, "TEST"); assert.ok(engine.pools.length > 40, `${engine.pools.length} fonduri`);
    console.log(`      ${engine.pools.length} fonduri, ${engine.estimates.length} trasee; cel mai bun acum: ${engine.marketRows()[0].path}, ${engine.marketRows()[0].netProfitUsd.toFixed(3)} $`);
    const c = await engine.executor.refreshContract(); assert.ok(c?.codeMatches && c.paused === false && c.executorAuthorized && c.adapters.uniswap && c.adapters.camelot);
  });

  it("dupa schimburile unui trader in Camelot V3, gaseste singur diferenta, imprumuta de la Aave si castiga", async () => {
    const T = world.network.tokens, router = world.network.camelot.v3.router, weth = new Contract(T.WETH.address, ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"], trader) as any, usdc = new Contract(T.USDC.address, ["function balanceOf(address) view returns (uint256)"], rpc) as any;
    await (await trader.sendTransaction({ to: T.WETH.address, value: parseEther("60"), data: "0xd0e30db0" })).wait(); await (await weth.approve(router, parseEther("60"))).wait();
    const swap = new Contract(router, ["function exactInputSingle((address,address,address,uint256,uint256,uint256,uint160)) returns (uint256)"], trader) as any, before = [await weth.balanceOf(world.treasury), await usdc.balanceOf(world.treasury)]; let sold = 0;
    for (const size of ["0.3", "0.7", "1.5", "2", "3", "4"]) {
      await (await swap.exactInputSingle([T.WETH.address, T.USDC.address, trader.address, 2n ** 40n, parseEther(size), 0n, 0n])).wait(); sold += Number(size);
      const end = Date.now() + 90_000; while (Date.now() < end && !(await wins()).length) await sleep(500); if ((await wins()).length) break;
    }
    const [tx] = await wins(); assert.ok(tx, `nicio tranzactie dupa ${sold} WETH vanduti; ultimele oportunitati: ${JSON.stringify((await db.opportunities(3)).map((o) => [o.status, o.path, o.reasons]))}`);
    assert.equal(tx.mode, "TEST"); assert.equal(tx.balance_verified, true); assert.ok(tx.net_profit_usd > 0);
    const gained = tx.asset === "WETH" ? (await weth.balanceOf(world.treasury)) - before[0] : (await usdc.balanceOf(world.treasury)) - before[1]; assert.ok(gained >= BigInt(tx.profit));
    const r = await rpc.getTransactionReceipt(tx.hash); assert.equal(r!.status, 1);
    console.log(`      dupa ${sold} WETH vanduti de un trader: ${tx.path}, imprumut ${tx.asset === "WETH" ? formatEther(tx.amount) : Number(tx.amount) / 1e6} ${tx.asset}, profit net ${tx.net_profit_usd.toFixed(2)} $, ${tx.gas_used} gas`);
    assert.equal((await db.analytics()).live.realizedProfitUsd, 0); // bani de proba: nu apar ca profit realizat
  });
});
