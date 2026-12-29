import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "./api/server.js";
import { Cache } from "./cache/redis.js";
import { loadEnv } from "./config/env.js";
import { loadNetwork } from "./config/network.js";
import { Database } from "./db/database.js";
import { Engine } from "./engine.js";
import { Alerts } from "./monitoring/alerts.js";
import { log } from "./shared/logger.js";
import { errorText, sleep } from "./shared/util.js";

const logger = log("pornire");

async function main() {
  const env = loadEnv(), net = loadNetwork(env.NETWORK), db = new Database(env.DATABASE_URL), cache = new Cache(env.REDIS_URL);
  for (let k = 0; k < 15 && !db.ok; k++) try { const done = await db.migrate(); if (done.length) logger.info({ done }, "migrari aplicate"); } catch (e) { logger.warn(`PostgreSQL: ${errorText(e)}`); await sleep(2_000); }
  if (!db.ok) logger.error("PostgreSQL nu raspunde: continui numai in simulare, fara istoric");
  for (let k = 0; k < 5 && !(await cache.connect()); k++) await sleep(1_000);

  const engine = new Engine(env, net, db, cache), alerts = new Alerts(engine.bus, db, () => engine.settings, env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID), api = await createServer(engine, alerts);
  await api.listen({ host: env.API_HOST, port: env.API_PORT });
  logger.info(`API pe http://${env.API_HOST}:${env.API_PORT}, administrare ${env.ADMIN_TOKEN ? "activa" : "dezactivata"}`);

  let closing = false;
  const close = async (why: string, code = 0) => {
    if (closing) return; closing = true; logger.info(`oprire: ${why}`);
    if (process.env.SNAPSHOT_DIR) await snapshot(process.env.SNAPSHOT_DIR).catch((e) => logger.warn(errorText(e)));
    await engine.stop(); await api.close(); await cache.close(); await db.close(); process.exit(code);
  };
  /** Raspunsurile API salvate ca fisiere, pentru dashboardul public care doar citeste. */
  async function snapshot(dir: string) {
    mkdirSync(dir, { recursive: true });
    for (const [name, url] of Object.entries({ overview: "/api/overview", market: "/api/market", opportunities: "/api/opportunities?limit=200", transactions: "/api/transactions", analytics: "/api/analytics", ai: "/api/ai", pools: "/api/pools", events: "/api/events", settings: "/api/settings", checklist: "/api/live/checklist" })) {
      const r = await api.inject({ url }); if (r.statusCode === 200) writeFileSync(join(dir, `${name}.json`), r.body);
    }
  }
  process.on("SIGTERM", () => void close("SIGTERM")); process.on("SIGINT", () => void close("SIGINT"));
  process.on("unhandledRejection", (e) => logger.error(`promisiune fara tratare: ${errorText(e)}`));
  process.on("uncaughtException", (e) => { logger.fatal(errorText(e)); void close("eroare neasteptata", 1); });
  if (env.RUN_FOR_SECONDS) setTimeout(() => void close("timpul cerut a trecut"), env.RUN_FOR_SECONDS * 1_000);
  try { await engine.start(); } catch (e) { logger.fatal(errorText(e)); await close("pornirea a esuat", 1); }
  if (process.env.SNAPSHOT_DIR) setInterval(() => void snapshot(process.env.SNAPSHOT_DIR!).catch(() => {}), 60_000);
}
void main();
