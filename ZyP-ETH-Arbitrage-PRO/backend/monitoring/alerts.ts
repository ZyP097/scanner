import type { Settings } from "../config/settings.js";
import type { Database } from "../db/database.js";
import type { Bus, SystemEvent } from "../shared/events.js";
import { log } from "../shared/logger.js";
import { errorText, sleep } from "../shared/util.js";

const logger = log("alerte");
const TITLES: Record<string, string> = {
  BOT_STARTED: "Bot pornit", BOT_STOPPED: "Bot oprit", OPPORTUNITY_DETECTED: "Oportunitate detectată", HIGH_PROFIT_OPPORTUNITY: "Oportunitate cu profit mare", TRADE_EXECUTED: "Tranzacție executată", TRADE_FAILED: "Tranzacție eșuată",
  FLASH_LOAN_REPAID: "Flash loan rambursat", LOW_LIQUIDITY: "Lichiditate scăzută", GAS_TOO_EXPENSIVE: "Gas prea scump", RPC_ERROR: "Eroare RPC", SECURITY_ALERT: "Alerta de securitate", EMERGENCY_STOP: "Oprire de urgență", SERVICE_DOWN: "Serviciu indisponibil", SERVICE_RECOVERED: "Serviciu revenit",
};

/** Notificari in dashboard (prin baza de date) si pe Telegram. Aceeasi alerta nu se repeta mai des de o data la 10 minute. */
export class Alerts {
  readonly recent: SystemEvent[] = [];
  telegram: { configured: boolean; lastOk: number | null; lastError: string | null };
  private readonly last = new Map<string, number>();
  private queue: SystemEvent[] = [];
  private busy = false;

  constructor(bus: Bus, private readonly db: Database, private readonly settings: () => Settings, private readonly token?: string, private readonly chat?: string, private readonly api = "https://api.telegram.org") {
    this.telegram = { configured: !!token && !!chat, lastOk: null, lastError: null };
    bus.on("system", (e) => void this.handle(e));
  }

  private async handle(e: SystemEvent) {
    // zece minute de la ultima anuntare, nu de la ultima aparitie: o problema care tot revine este anuntata din nou; doua tranzactii sunt doua vesti
    const key = `${e.type}:${e.message}:${e.data?.hash ?? ""}`; if (e.at - (this.last.get(key) ?? 0) < 600_000) return;
    if (this.last.size > 500) this.last.clear(); this.last.set(key, e.at);
    this.recent.unshift(e); this.recent.length = Math.min(this.recent.length, 200);
    logger[e.severity === "critical" ? "error" : e.severity === "warning" ? "warn" : "info"]({ type: e.type, ...e.data }, e.message);
    if (this.db.ok) await this.db.saveEvent(e).catch((x) => logger.warn(errorText(x)));
    const s = this.settings();
    if (this.telegram.configured && s.notifyTelegram && s.notifyEvents.includes(e.type)) { this.queue.push(e); if (this.queue.length > 50) this.queue.splice(1, 1); /* prima este in curs de trimitere */ void this.flush(); }
  }

  static format(e: SystemEvent): string {
    const lines = [`ZyP | ${TITLES[e.type] ?? e.type}`, e.message];
    for (const [k, v] of Object.entries(e.data ?? {})) if (v !== undefined && v !== null) lines.push(`${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`);
    return lines.join("\n").slice(0, 3_500);
  }
  private async flush() {
    if (this.busy) return;
    this.busy = true; let tries = 0;
    while (this.queue.length) {
      const e = this.queue[0];
      try {
        const r = await fetch(`${this.api}/bot${this.token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: this.chat, text: Alerts.format(e), disable_web_page_preview: true }), signal: AbortSignal.timeout(10_000) });
        if (r.status === 429) { await sleep(5_000); continue; }
        if (!r.ok) { if (r.status < 500) tries = 99; throw new Error(`Telegram a răspuns ${r.status}`); } // o cerere gresita nu are rost repetata
        this.telegram.lastOk = Date.now(); this.telegram.lastError = null;
      } catch (x) { this.telegram.lastError = errorText(x).replace(this.token ?? "\0", "[ascuns]"); logger.warn(`Telegram: ${this.telegram.lastError}`); if (++tries < 6) { await sleep(1_000 * 2 ** (tries - 1)); continue; } }
      tries = 0;
      this.queue.shift(); await sleep(1_100); // limita Telegram: un mesaj pe secunda intr-o conversatie
    }
    this.busy = false;
  }
}
