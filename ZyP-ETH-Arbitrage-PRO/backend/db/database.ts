import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import type { GapEvent } from "../ai-analyzer/analyzer.js";
import type { SystemEvent } from "../shared/events.js";
import type { Opportunity, Pool, Token } from "../shared/types.js";
import { toJson } from "../shared/util.js";

export interface TransactionRow {
  hash: string; opportunityId: string; mode: "TEST" | "LIVE"; network: string; submittedAt: number; confirmedAt?: number; blockNumber?: number; nonce: number;
  /** DROPPED = trimisa, dar negasita in retea. CANCELLED = oprita inainte sa plece. */
  status: "PENDING" | "SUCCESS" | "REVERTED" | "REPLACED" | "DROPPED" | "CANCELLED"; asset: string; path: string; amount: bigint; loanFee?: bigint; gasUsed?: bigint; gasPrice?: bigint; profit?: bigint;
  /** Oferta pentru ordine: pe unitatea de gas, cum a fost semnata, si cat s-a platit cu adevarat. gasUsd le cuprinde pe amandoua. */
  priorityFeeWei?: bigint; priorityFeeUsd?: number;
  grossProfitUsd?: number; netProfitUsd?: number; gasUsd?: number; loanUsd: number; balanceVerified?: boolean; error?: string;
}
const ts = (ms?: number) => (ms === undefined ? null : new Date(ms));

/** PostgreSQL: istoricul complet. Toate interogarile sunt parametrizate. */
export class Database {
  readonly pool: pg.Pool;
  ok = false;

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 4_000, idleTimeoutMillis: 30_000, query_timeout: 10_000 /* o conexiune care tace nu are voie sa blocheze motorul */ });
    this.pool.on("error", () => { this.ok = false; });
  }
  async ping(): Promise<boolean> { try { await this.pool.query("SELECT 1"); this.ok = true; } catch { this.ok = false; } return this.ok; }
  async close() { await this.pool.end(); }

  /** Aplica migrarile noi, in ordine, fiecare in propria tranzactie. */
  async migrate(): Promise<string[]> {
    const dir = new URL("./migrations/", import.meta.url), c = await this.pool.connect(), done: string[] = [];
    try {
      await c.query("SELECT pg_advisory_lock(420042)");
      await c.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
      const have = new Set((await c.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
      for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
        if (have.has(f)) continue;
        await c.query("BEGIN");
        try { await c.query(readFileSync(new URL(f, dir), "utf8")); await c.query("INSERT INTO schema_migrations (name) VALUES ($1)", [f]); await c.query("COMMIT"); done.push(f); }
        catch (e) { await c.query("ROLLBACK"); throw e; }
      }
    } finally { await c.query("SELECT pg_advisory_unlock(420042)").catch(() => {}); c.release(); }
    this.ok = true;
    return done;
  }

  private async q<T extends pg.QueryResultRow = any>(text: string, values: unknown[] = []): Promise<T[]> { return (await this.pool.query<T>(text, values)).rows; }

  async saveTokens(tokens: Token[]) {
    for (const t of tokens) await this.q("INSERT INTO tokens (address, symbol, decimals, feed, heartbeat) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (address) DO UPDATE SET symbol=$2, decimals=$3, feed=$4, heartbeat=$5, updated_at=now()", [t.address, t.symbol, t.decimals, t.feed, t.heartbeat]);
  }
  async savePools(pools: Pool[], volumes: Map<string, number>) {
    for (const p of pools) await this.q("INSERT INTO dex_pools (address, dex, label, token0, token1, fee_tier, liquidity_usd, volume_24h_usd) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (address) DO UPDATE SET liquidity_usd=$7, volume_24h_usd=$8, updated_at=now()", [p.id, p.dex, p.label, p.token0.address, p.token1.address, p.feeTier ?? null, p.liquidityUsd, volumes.get(p.id) ?? null]);
  }
  async saveOpportunity(o: Opportunity, path: string, loanFeeUsd: number) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`INSERT INTO opportunities (id, detected_at, block_number, mode, strategy, path, route, asset, amount, net_profit_usd, gross_profit_usd, gas_usd, loan_fee_usd, risk_score, status, reasons, costs, risk, timeline)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) ON CONFLICT (id) DO UPDATE SET mode=$4, risk_score=$14, status=$15, reasons=$16, costs=$17, risk=$18, timeline=$19, updated_at=now()`,
      [o.id, ts(o.detectedAt), o.blockNumber, o.mode, o.strategy, path, toJson(o.route.legs.map((l) => ({ pool: l.pool.id, label: l.pool.label, tokenIn: l.tokenIn.symbol, tokenOut: l.tokenOut.symbol }))), o.asset.symbol, o.amount.toString(),
        o.costs.netProfitUsd, o.costs.grossProfitUsd, o.costs.gasCostUsd, loanFeeUsd, o.risk.score, o.status, o.risk.reasons, toJson(o.costs), toJson(o.risk), toJson(o.timeline)]);
      await c.query("INSERT INTO ai_analysis (opportunity_id, classification, execution_probability, method, samples, analysis) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (opportunity_id) DO NOTHING", [o.id, o.ai.classification, o.ai.executionProbability, o.ai.method, o.ai.samples, toJson(o.ai)]);
      await c.query("COMMIT");
    } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
  }
  async setOpportunityStatus(id: string, status: string, timeline: unknown) { await this.q("UPDATE opportunities SET status=$2, timeline=$3, updated_at=now() WHERE id=$1", [id, status, toJson(timeline)]); }
  opportunities(limit = 100, before?: Date) {
    return this.q("SELECT o.*, a.analysis AS ai FROM opportunities o LEFT JOIN ai_analysis a ON a.opportunity_id = o.id WHERE ($2::timestamptz IS NULL OR o.detected_at < $2) ORDER BY o.detected_at DESC LIMIT $1", [limit, before ?? null]);
  }

  /** test = vazuta pe o retea de proba; cele doua feluri de date nu se amesteca niciodata. */
  async saveGap(g: GapEvent, test = false) {
    if (g.survived === null || g.lifetimeMs === null) return;
    await this.q("INSERT INTO market_gaps (id, started_at, route_id, dexes, margin_bps, features, horizon_ms, lifetime_ms, survived, test, worth_usd) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING", [g.id, ts(g.startedAt), g.routeId, g.dexes, g.marginBps, g.features, g.horizonMs, Math.round(g.lifetimeMs), g.survived, test, g.worthUsd]);
  }
  /** Randurile fara worth_usd sunt dinainte de regula cu gasul: numara si diferente pe care nu le voia nimeni, deci nu se mai folosesc. */
  async loadGaps(test = false, limit = 5_000): Promise<GapEvent[]> {
    const r = await this.q("SELECT * FROM market_gaps WHERE test=$1 AND worth_usd IS NOT NULL ORDER BY started_at DESC LIMIT $2", [test, limit]);
    return r.reverse().map((g) => ({ id: g.id, startedAt: +g.started_at, routeId: g.route_id, dexes: g.dexes, features: g.features, marginBps: g.margin_bps, horizonMs: g.horizon_ms, lifetimeMs: g.lifetime_ms, survived: g.survived, worthUsd: g.worth_usd }));
  }

  async saveTransaction(t: TransactionRow) {
    await this.q(`INSERT INTO transactions (hash, opportunity_id, mode, network, submitted_at, confirmed_at, block_number, nonce, status, asset, path, amount, loan_fee, gas_used, gas_price, profit, gross_profit_usd, net_profit_usd, gas_usd, loan_usd, balance_verified, error, priority_fee_wei, priority_fee_usd)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
      ON CONFLICT (hash) DO UPDATE SET confirmed_at=$6, block_number=$7, status=$9, loan_fee=$13, gas_used=$14, gas_price=$15, profit=$16, gross_profit_usd=$17, net_profit_usd=$18, gas_usd=$19, balance_verified=$21, error=$22, priority_fee_usd=$24`,
    [t.hash, t.opportunityId, t.mode, t.network, ts(t.submittedAt), ts(t.confirmedAt), t.blockNumber ?? null, t.nonce, t.status, t.asset, t.path, t.amount.toString(), t.loanFee?.toString() ?? null, t.gasUsed?.toString() ?? null, t.gasPrice?.toString() ?? null,
      t.profit?.toString() ?? null, t.grossProfitUsd ?? null, t.netProfitUsd ?? null, t.gasUsd ?? null, t.loanUsd, t.balanceVerified ?? null, t.error ?? null, t.priorityFeeWei?.toString() ?? null, t.priorityFeeUsd ?? null]);
  }
  transactions(limit = 100) { return this.q("SELECT * FROM transactions ORDER BY submitted_at DESC LIMIT $1", [limit]); }
  /** Cele fara rezultat din modul dat (un motor de proba nu se atinge de tranzactiile reale); cu lost = true si cele declarate pierdute in ultima ora, fiindca un raspuns intarziat inca poate veni. */
  pendingTransactions(mode: "TEST" | "LIVE", lost = false) { return this.q("SELECT * FROM transactions WHERE mode=$1 AND (status='PENDING' OR ($2 AND status='DROPPED' AND submitted_at > now() - interval '1 hour')) ORDER BY nonce", [mode, lost]); }
  /**
   * Cat s-a consumat azi (UTC) din bugete, pentru modul dat, si cate tranzactii au reusit in ultimele 30 de zile.
   * In bugetul de gas nu intra oferta unei tranzactii reusite: ea este o parte din castig, nu o cheltuiala. La cele anulate intra tot.
   */
  async today(mode: string): Promise<{ gasUsd: number; exposureUsd: number; trades30: number }> {
    const [r] = await this.q("SELECT coalesce(sum(gas_usd - CASE WHEN status='SUCCESS' THEN coalesce(priority_fee_usd,0) ELSE 0 END),0) AS gas, coalesce(sum(loan_usd) FILTER (WHERE status IN ('PENDING','SUCCESS')),0) AS exposure, (SELECT count(*) FROM transactions WHERE mode=$1 AND status='SUCCESS' AND submitted_at > now() - interval '30 days') AS trades30 FROM transactions WHERE mode=$1 AND submitted_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'", [mode]);
    return { gasUsd: Number(r.gas), exposureUsd: Number(r.exposure), trades30: Number(r.trades30) };
  }

  /** Numai LIVE conteaza ca realizat. Simularile sunt numarate separat, cu eticheta lor. */
  async analytics() {
    const [live] = await this.q(`SELECT count(*) FILTER (WHERE status='SUCCESS')::int AS successful, count(*) FILTER (WHERE status='REVERTED')::int AS failed, coalesce(sum(loan_usd) FILTER (WHERE status='SUCCESS'),0) AS volume, coalesce(sum(gas_usd),0) AS gas, coalesce(sum(priority_fee_usd),0) AS bids,
      coalesce(sum(net_profit_usd) FILTER (WHERE status='SUCCESS' AND balance_verified),0) - coalesce(sum(gas_usd) FILTER (WHERE status='REVERTED'),0) AS net FROM transactions WHERE mode='LIVE'`);
    const period = async (unit: string) => Number((await this.q("SELECT coalesce(sum(net_usd),0) AS v FROM daily_profit WHERE day >= date_trunc($1, now())", [unit]))[0].v);
    const [sim] = await this.q("SELECT count(*)::int AS total, count(*) FILTER (WHERE status='SIMULATED')::int AS passed, count(*) FILTER (WHERE status='REJECTED')::int AS rejected, max(net_profit_usd) AS best, coalesce(sum(net_profit_usd) FILTER (WHERE status='SIMULATED'),0) AS estimated FROM opportunities WHERE mode='SIMULATION'");
    const [test] = await this.q("SELECT count(*) FILTER (WHERE status='SUCCESS')::int AS successful, count(*) FILTER (WHERE status='REVERTED')::int AS failed FROM transactions WHERE mode='TEST'");
    const total = live.successful + live.failed;
    return {
      live: { realizedProfitUsd: Number(live.net), dailyUsd: await period("day"), weeklyUsd: await period("week"), monthlyUsd: await period("month"), volumeUsd: Number(live.volume), flashLoans: live.successful, gasUsd: Number(live.gas), bidsUsd: Number(live.bids), averageNetUsd: live.successful ? Number(live.net) / live.successful : null, successful: live.successful, failed: live.failed, successRate: total ? live.successful / total : null },
      test: { successful: test.successful, failed: test.failed },
      simulation: { opportunities: sim.total, passedAllChecks: sim.passed, rejected: sim.rejected, bestNetUsd: sim.best === null ? null : Number(sim.best), estimatedNetUsd: Number(sim.estimated) },
      daily: (await this.q("SELECT * FROM daily_profit ORDER BY day DESC LIMIT 90")).map((d) => ({ day: +d.day, netUsd: Number(d.net_usd), gasUsd: Number(d.gas_usd), volumeUsd: Number(d.volume_usd), successful: Number(d.successful), failed: Number(d.failed) })).reverse(),
      market: (await this.q("SELECT * FROM (SELECT * FROM market_samples ORDER BY at DESC LIMIT 1440) s ORDER BY at")).map((m) => ({ at: +m.at, ethUsd: m.eth_usd, bestNetUsd: m.best_net_usd, bestNetBps: m.best_net_bps })),
      gas: (await this.q("SELECT * FROM (SELECT * FROM gas_stats ORDER BY at DESC LIMIT 1440) s ORDER BY at")).map((g) => ({ at: +g.at, gwei: g.gwei })),
    };
  }
  async sampleMarket(m: { ethUsd: number | null; bestNetUsd: number | null; bestRoute: string | null; bestNetBps: number | null; pools: number; routes: number; scans: number }) {
    await this.q("INSERT INTO market_samples (at, eth_usd, best_net_usd, best_route, best_net_bps, pools, routes, scans) VALUES (now(),$1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING", [m.ethUsd, m.bestNetUsd, m.bestRoute, m.bestNetBps, m.pools, m.routes, m.scans]);
  }
  async realized() { return Number((await this.q("SELECT coalesce(sum(net_usd),0) AS v FROM daily_profit"))[0].v); }
  async sampleGas(gwei: number, block: number | null) { await this.q("INSERT INTO gas_stats (at, gwei, block_number) VALUES (now(),$1,$2) ON CONFLICT DO NOTHING", [gwei, block]); }

  async saveEvent(e: SystemEvent) { await this.q("INSERT INTO system_events (at, type, severity, message, data) VALUES ($1,$2,$3,$4,$5)", [ts(e.at), e.type, e.severity, e.message, e.data ? toJson(e.data) : null]); }
  events(limit = 100) { return this.q("SELECT * FROM system_events ORDER BY at DESC LIMIT $1", [limit]); }
  async security(actor: string, action: string, ok: boolean, detail?: unknown) { await this.q("INSERT INTO security_logs (actor, action, ok, detail) VALUES ($1,$2,$3,$4)", [actor, action, ok, detail === undefined ? null : toJson(detail)]); }
  securityLogs(limit = 100) { return this.q("SELECT * FROM security_logs ORDER BY at DESC LIMIT $1", [limit]); }
  async getSetting<T>(key: string): Promise<T | null> { return (await this.q("SELECT value FROM settings WHERE key=$1", [key]))[0]?.value ?? null; }
  async putSetting(key: string, value: unknown, by: string) { await this.q("INSERT INTO settings (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value=$2, updated_by=$3, updated_at=now()", [key, toJson(value), by]); }
  /** Datele foarte vechi se sterg, ca baza sa nu creasca la nesfarsit. Tranzactiile si jurnalul de securitate raman. */
  async prune(days = 90) {
    await this.q("DELETE FROM opportunities o WHERE detected_at < now() - make_interval(days => $1) AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.opportunity_id = o.id)", [days]);
    for (const [table, column] of [["market_samples", "at"], ["gas_stats", "at"], ["system_events", "at"], ["market_gaps", "started_at"]]) await this.q(`DELETE FROM ${table} WHERE ${column} < now() - make_interval(days => $1)`, [days]);
  }
}
