import { Redis } from "ioredis";
import { toJson } from "../shared/util.js";

/** Redis: ultima stare a pietei, lacatul impotriva executiilor duplicate si comunicarea intre servicii. */
export class Cache {
  readonly client: Redis;
  ok = false;

  constructor(url: string) {
    this.client = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 5_000, commandTimeout: 2_000, /* un Redis care tace, cu conexiunea deschisa, inseamna tot "nu" */ retryStrategy: (n) => Math.min(10_000, 250 * 2 ** n) });
    this.client.on("ready", () => { this.ok = true; });
    this.client.on("close", () => { this.ok = false; });
    this.client.on("error", () => { this.ok = false; });
  }
  async connect() { try { await this.client.connect(); this.ok = true; } catch { this.ok = false; } return this.ok; }
  async ping() { try { this.ok = (await this.client.ping()) === "PONG"; } catch { this.ok = false; } return this.ok; }
  async close() { try { await this.client.quit(); } catch { this.client.disconnect(); } }

  async put(key: string, value: unknown, ttlSeconds: number) { if (this.ok) await this.client.set(`zyp:${key}`, toJson(value), "EX", ttlSeconds).catch(() => {}); }
  async get<T>(key: string): Promise<T | null> { try { const v = await this.client.get(`zyp:${key}`); return v ? JSON.parse(v) : null; } catch { return null; } }
  async publish(channel: string, value: unknown) { if (this.ok) await this.client.publish(`zyp:${channel}`, toJson(value)).catch(() => {}); }

  /** Un singur proces poate lua o oportunitate. Fara Redis raspunsul este nu: mai bine pierdem ocazia decat o executam de doua ori. */
  async claim(opportunityId: string, ttlSeconds = 900): Promise<boolean> {
    try { return (await this.client.set(`zyp:claim:${opportunityId}`, String(process.pid), "EX", ttlSeconds, "NX")) === "OK"; } catch { return false; }
  }
}
