// Modurile TEST si LIVE pe o copie locala a retelei Arbitrum One, cu Aave, Uniswap, Camelot si Chainlink adevarate si toate fondurile
// pe care le urmareste motorul. Are nevoie de ARBITRUM_FORK_RPC_URL, TEST_DATABASE_URL si TEST_REDIS_URL. Nicio tranzactie nu ajunge pe reteaua reala.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { formatEther, parseEther } from "ethers";
import { Cache } from "../../cache/redis.js";
import { loadEnv } from "../../config/env.js";
import { loadNetwork } from "../../config/network.js";
import { Database } from "../../db/database.js";
import { Engine } from "../../engine.js";
import { Alerts } from "../../monitoring/alerts.js";
import { sleep } from "../../shared/util.js";
import { liveRehearsal, type Stage } from "../live-rehearsal.js";
import { type Chain, emptyDatabase, erc20, EXECUTOR, startChain, trade, until } from "../support.js";

const DB = process.env.TEST_DATABASE_URL, REDIS = process.env.TEST_REDIS_URL, PORT = Number(process.env.TEST_RPC_PORT ?? 18546);
let chain: Chain, trader: any, db: Database, cache: Cache;

/** Un trader vinde WETH in Camelot V3, din ce in ce mai mult, pana cand motorul face ce asteapta testul. Intoarce cat a vandut. */
async function sellUntil(what: string, seen: () => Promise<unknown> | unknown): Promise<number> {
  const T = chain.world.network.tokens; let sold = 0;
  for (const size of ["0.3", "0.7", "1", "1.5", "2", "3", "4"]) {
    await trade(chain, trader, T.WETH.address, T.USDC.address, parseEther(size), false); sold += Number(size);
    for (const end = Date.now() + 60_000; Date.now() < end; await sleep(500)) if (await seen()) return sold;
  }
  return assert.fail(`${what}: nimic dupa ${sold} WETH vanduti`);
}

describe("Pe o copie a retelei Arbitrum One", { timeout: 1_500_000 }, () => {
  before(async () => {
    assert.ok(process.env.ARBITRUM_FORK_RPC_URL && DB && REDIS, "seteaza ARBITRUM_FORK_RPC_URL, TEST_DATABASE_URL si TEST_REDIS_URL");
    await emptyDatabase(DB); chain = await startChain("scripts/fork-world.ts", PORT, 420_000); trader = await chain.rpc.getSigner(6);
    await (await erc20(chain.world.network.tokens.WETH.address, trader).deposit({ value: parseEther("200") })).wait();
    db = new Database(DB); await db.migrate(); cache = new Cache(REDIS); await cache.connect(); await cache.client.flushdb();
  });
  after(async () => { await cache?.close(); await db?.close(); chain?.stop(); });

  describe("Modul TEST", () => {
    let engine: Engine; const wins = async () => (await db.transactions(50)).filter((t) => t.status === "SUCCESS");
    before(async () => {
      const env = loadEnv({ EXECUTION_MODE: "TEST", TEST_RPC_URL: chain.world.rpc, DATABASE_URL: DB, REDIS_URL: REDIS, CONTRACT_ADDRESS: chain.world.contract, EXECUTOR_PRIVATE_KEY: EXECUTOR, SCAN_INTERVAL_MS: "500" });
      engine = new Engine(env, loadNetwork("arbitrum"), db, cache); new Alerts(engine.bus, db, () => engine.settings); await engine.start(); await engine.updateSettings({ minNetProfitUsd: 0.1, maxRiskScore: 95, minExecutionProbability: 0 }, "test");
    });
    after(() => engine?.stop());

    it("citeste fondurile adevarate si compara trasee cu schimburi exacte", async () => {
      await until("tabelul pietei", () => engine.marketRows().length >= 5, 420_000); assert.equal(engine.mode, "TEST"); assert.ok(engine.pools.length > 40, `${engine.pools.length} fonduri`);
      console.log(`      ${engine.pools.length} fonduri, ${engine.estimates.length} trasee; cel mai bun acum: ${engine.marketRows()[0].path}, ${engine.marketRows()[0].netProfitUsd.toFixed(3)} $`);
      const c = await engine.executor.refreshContract(); assert.ok(c?.codeMatches && c.paused === false && c.executorAuthorized && c.adapters.uniswap && c.adapters.camelot);
    });

    it("dupa schimburile unui trader in Camelot V3, gaseste singur diferenta, imprumuta de la Aave si castiga", async () => {
      const T = chain.world.network.tokens, weth = erc20(T.WETH.address, chain.rpc), usdc = erc20(T.USDC.address, chain.rpc), before = [await weth.balanceOf(chain.world.treasury), await usdc.balanceOf(chain.world.treasury)];
      const sold = await sellUntil("tranzactie TEST", async () => (await wins()).length), [tx] = await wins(); assert.equal(tx.mode, "TEST"); assert.equal(tx.balance_verified, true); assert.ok(tx.net_profit_usd > 0);
      const gained = tx.asset === "WETH" ? (await weth.balanceOf(chain.world.treasury)) - before[0] : (await usdc.balanceOf(chain.world.treasury)) - before[1]; assert.ok(gained >= BigInt(tx.profit));
      const r = await chain.rpc.getTransactionReceipt(tx.hash); assert.equal(r!.status, 1);
      console.log(`      dupa ${sold} WETH vanduti de un trader: ${tx.path}, imprumut ${tx.asset === "WETH" ? formatEther(tx.amount) : Number(tx.amount) / 1e6} ${tx.asset}, profit net ${tx.net_profit_usd.toFixed(2)} $, ${tx.gas_used} gas`);
      assert.equal((await db.analytics()).live.realizedProfitUsd, 0); // bani de proba: nu apar ca profit realizat
    });
  });

  describe("Repetitia modului LIVE, cu bani de proba", () => {
    let stage: Stage;
    before(async () => { await db.pool.query("DELETE FROM settings; DELETE FROM market_gaps"); stage = { chain, network: loadNetwork("arbitrum"), db, cache, scanMs: 500, patience: 240_000, settings: {}, openGap: async (what, seen) => { await sellUntil(what, seen); } }; });
    liveRehearsal(() => stage);
  });
});
