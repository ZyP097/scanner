import type { Bus } from "../shared/events.js";

/**
 * Siguranta automata si oprirea de urgenta. Odata declansate, raman asa pana cand administratorul reporneste explicit:
 * sistemul nu se repune singur in functiune.
 */
export class CircuitBreaker {
  open = false;
  reason: string | null = null;
  since: number | null = null;
  emergencyStop = false;
  failedInARow = 0;
  onChange?: (s: ReturnType<CircuitBreaker["state"]>) => void;

  constructor(private readonly bus: Bus, private maxFailures: () => number) {}

  state() { return { open: this.open, reason: this.reason, since: this.since, emergencyStop: this.emergencyStop, failedInARow: this.failedInARow }; }
  restore(s: Partial<ReturnType<CircuitBreaker["state"]>>) { this.open = !!s.open; this.reason = s.reason ?? null; this.since = s.since ?? null; this.emergencyStop = !!s.emergencyStop; this.failedInARow = s.failedInARow ?? 0; }
  get blocked() { return this.open || this.emergencyStop; }

  trip(reason: string) {
    if (this.open) return;
    this.open = true; this.reason = reason; this.since = Date.now();
    this.bus.notify("SECURITY_ALERT", "critical", `Siguranta automata a oprit executia: ${reason}`);
    this.onChange?.(this.state());
  }
  stop(by: string) {
    if (this.emergencyStop) return;
    this.emergencyStop = true; this.since = Date.now(); this.reason = `oprire de urgenta (${by})`;
    this.bus.notify("EMERGENCY_STOP", "critical", `Oprire de urgenta activata: ${by}`);
    this.onChange?.(this.state());
  }
  reset(by: string) {
    this.open = false; this.emergencyStop = false; this.reason = null; this.since = null; this.failedInARow = 0;
    this.bus.notify("BOT_STARTED", "info", `Executia poate continua, repornita de ${by}`);
    this.onChange?.(this.state());
  }
  success() { this.failedInARow = 0; this.onChange?.(this.state()); }
  failure(reason: string) {
    this.failedInARow++;
    if (this.failedInARow >= this.maxFailures()) this.trip(`${this.failedInARow} tranzactii esuate la rand, ultima: ${reason}`); else this.onChange?.(this.state());
  }
}
