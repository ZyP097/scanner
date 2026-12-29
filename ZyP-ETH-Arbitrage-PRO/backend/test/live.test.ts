// Modul LIVE, repetat pe reteaua locala de proba. Acelasi scenariu ruleaza si pe o copie a retelei Arbitrum One, in test/fork.
import assert from "node:assert/strict";
import { after, before, describe } from "node:test";
import { parseEther } from "ethers";
import { Cache } from "../cache/redis.js";
import { loadNetwork } from "../config/network.js";
import { Database } from "../db/database.js";
import { liveRehearsal, type Stage } from "./live-rehearsal.js";
import { type Chain, emptyDatabase, startChain, trade, until } from "./support.js";

const DB = process.env.TEST_DATABASE_URL, REDIS = process.env.TEST_REDIS_URL, PORT = Number(process.env.TEST_RPC_PORT ?? 18545);

describe("Repetitia modului LIVE, cu bani de proba", { timeout: 300_000 }, () => {
  let chain: Chain, db: Database, cache: Cache, stage: Stage;
  before(async () => {
    assert.ok(DB && REDIS, "seteaza TEST_DATABASE_URL si TEST_REDIS_URL"); await emptyDatabase(DB); chain = await startChain("scripts/local-world.ts", PORT);
    db = new Database(DB); await db.migrate(); cache = new Cache(REDIS); assert.ok(await cache.connect()); await cache.client.flushdb();
    const network = loadNetwork("local", chain.file.replace(".json", ".network.json")), trader = await chain.rpc.getSigner(6);
    stage = { chain, network, db, cache, scanMs: 150, patience: 40_000, settings: {}, openGap: async (what, seen) => { await trade(chain, trader, network.tokens.WETH.address, network.tokens.USDC.address, parseEther("2.5")); await until(what, seen, 40_000); } }; // ~1% mai ieftin pe Camelot
  });
  after(async () => { await cache?.close(); await db?.close(); chain?.stop(); });
  liveRehearsal(() => stage);
});
