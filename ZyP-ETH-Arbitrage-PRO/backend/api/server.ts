import { createHash, timingSafeEqual } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import type { Engine } from "../engine.js";
import { CONFIRMATION_PHRASE } from "../executor/live-gate.js";
import type { Alerts } from "../monitoring/alerts.js";
import { log } from "../shared/logger.js";
import { errorText } from "../shared/util.js";
import { opportunityRow, opportunityView, overview, transactionRow } from "./views.js";

const sameHost = (origin: string, host: string | undefined) => { try { return new URL(origin).host === host; } catch { return false; } };
const logger = log("api"), digest = (v: string) => createHash("sha256").update(v).digest();

/** Citirea este libera; orice actiune cere tokenul de administrator. Cheia portofelului nu este expusa nicaieri. */
export async function createServer(e: Engine, alerts: Alerts): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 32_768, trustProxy: ["loopback", "uniquelocal"] /* proxy-ul din Docker; asa vedem adresa adevarata a vizitatorului */ }), decimals = (s: string) => e.net.tokens[s]?.decimals ?? 18;
  await app.register(cors, { origin: e.env.CORS_ORIGINS, methods: ["GET", "PUT", "POST"] });
  // x-admin-token: pentru dashboardul aflat in spatele unei parole de site, care ocupa antetul Authorization
  const known = (r: FastifyRequest) => { const other = r.headers["x-admin-token"], given = (typeof other === "string" ? other : "") || /^Bearer (.+)$/.exec(r.headers.authorization ?? "")?.[1] || ""; return !!e.env.ADMIN_TOKEN && !!given && timingSafeEqual(digest(given), digest(e.env.ADMIN_TOKEN)); };
  // administratorul are numaratoarea lui: cererile altora nu-i pot bloca oprirea de urgenta, nici de la aceeasi adresa
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute", keyGenerator: (r) => (known(r) ? "administrator" : r.ip) });
  await app.register(websocket, { options: { maxPayload: 1_024 } });
  app.addHook("onSend", async (_r, reply) => { reply.header("x-content-type-options", "nosniff").header("referrer-policy", "no-referrer").header("cache-control", "no-store"); });
  app.setErrorHandler((err, _r, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "Date invalide", issues: err.issues.map((i) => ({ field: i.path.join("."), message: i.message })) });
    const status = (err as any).statusCode ?? 500; if (status >= 500) logger.error(errorText(err));
    return reply.code(status).send({ error: status >= 500 ? "Eroare internă" : errorText(err) });
  });

  const admin = async (r: FastifyRequest, reply: FastifyReply) => {
    if (known(r)) return; const expected = !!e.env.ADMIN_TOKEN;
    if (e.db.ok) void e.db.security(r.ip, `${r.method} ${r.url.split("?")[0]}`, false, { motiv: expected ? "token greșit" : "administrare dezactivată" }).catch(() => {});
    return reply.code(expected ? 401 : 403).send({ error: expected ? "Token de administrator greșit" : "Administrarea este dezactivată: lipsește ADMIN_TOKEN pe server" });
  };
  const guarded = { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, needDb = () => { if (!e.db.ok) throw Object.assign(new Error("Baza de date nu răspunde"), { statusCode: 503 }); };
  const page = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100), before: z.coerce.number().int().optional() });

  app.get("/health", async (_r, reply) => { const ok = e.running && Date.now() - e.lastScanAt < 30_000; return reply.code(ok ? 200 : 503).send({ ok, database: e.db.ok, redis: e.cache.ok, mode: e.mode }); });
  app.get("/metrics", async (_r, reply) => reply.type("text/plain; version=0.0.4").send(e.metrics.text()));
  app.get("/api/overview", async () => overview(e, alerts));
  app.get("/api/market", async () => ({ updatedAt: Math.max(0, ...e.marketRows().map((r) => r.updatedAt)), rows: e.marketRows() }));
  app.get("/api/opportunities", async (r) => { const q = page.parse(r.query); if (!e.db.ok) return e.recent.slice(0, q.limit).map(opportunityView); return (await e.db.opportunities(q.limit, q.before ? new Date(q.before) : undefined)).map((o) => opportunityRow(o, decimals)); });
  app.get("/api/transactions", async (r) => { needDb(); return (await e.db.transactions(page.parse(r.query).limit)).map((t) => transactionRow(t, decimals, e.net.explorer)); });
  app.get("/api/analytics", async () => { needDb(); return e.db.analytics(); });
  app.get("/api/ai", async () => ({ ...e.analyzer.report(), anomalies: e.currentAnomalies(), latest: e.recent.slice(0, 20).map((o) => ({ id: o.id, detectedAt: o.detectedAt, path: opportunityView(o).path, ai: o.ai, risk: { score: o.risk.score, factors: o.risk.factors } })) }));
  app.get("/api/pools", async () => e.pools.map((p) => ({ address: p.id, label: p.label, dex: p.dex, pair: `${p.token0.symbol}/${p.token1.symbol}`, liquidityUsd: p.liquidityUsd, volumeUsd: e.volumes.get(p.id) ?? null, deviationBps: e.deviation(p) })));
  app.get("/api/events", async (r) => (e.db.ok ? (await e.db.events(page.parse(r.query).limit)).map((x) => ({ at: +x.at, type: x.type, severity: x.severity, message: x.message, data: x.data })) : alerts.recent));
  app.get("/api/settings", async () => ({ settings: e.settings, mode: e.mode, adminEnabled: !!e.env.ADMIN_TOKEN, telegram: alerts.telegram, rpcHosts: e.provider.endpoints.map((x) => x.host), contract: e.executor.contractState?.address ?? null }));
  app.get("/api/live/checklist", async () => ({ phrase: CONFIRMATION_PHRASE, items: await e.currentChecklist() }));

  app.put("/api/settings", guarded, async (r) => { try { return await e.updateSettings(r.body, r.ip); } catch (x) { if (x instanceof ZodError) throw x; throw Object.assign(new Error(errorText(x)), { statusCode: 409 }); } });
  app.post("/api/emergency-stop", guarded, async (r) => { e.emergencyStop(r.ip); return { ok: true, breaker: e.breaker.state() }; });
  app.post("/api/resume", guarded, async (r) => { e.resume(r.ip); return { ok: true, breaker: e.breaker.state() }; });
  app.post("/api/live/simulate", guarded, async () => e.finalSimulation());
  app.post("/api/live/activate", guarded, async (r, reply) => { const { phrase } = z.object({ phrase: z.string().max(100) }).parse(r.body), items = await e.activateLive(phrase, r.ip); return reply.code(e.mode === "LIVE" ? 200 : 409).send({ mode: e.mode, items }); });
  app.post("/api/live/deactivate", guarded, async (r) => { e.deactivateLive(r.ip); return { mode: e.mode }; });
  app.get("/api/security-logs", guarded, async (r) => { needDb(); return (await e.db.securityLogs(page.parse(r.query).limit)).map((x) => ({ at: +x.at, actor: x.actor, action: x.action, ok: x.ok, detail: x.detail })); });

  // starea completa la fiecare 2 secunde, numai cat timp se uita cineva
  const clients = new Set<any>();
  app.get("/ws", { websocket: true }, (socket, r) => {
    // acceptam paginile din lista si pe cele servite de la aceeasi adresa cu motorul (dashboardul din spatele aceluiasi proxy)
    const origin = r.headers.origin; if (origin && !e.env.CORS_ORIGINS.includes(origin) && !sameHost(origin, r.headers.host)) { socket.close(1008, "origine nepermisă"); return; }
    if (clients.size >= 50) { socket.close(1013, "prea multe conexiuni"); return; }
    clients.add(socket); socket.on("close", () => clients.delete(socket)); socket.on("error", () => clients.delete(socket)); socket.send(frame());
  });
  const frame = () => JSON.stringify({ type: "state", overview: overview(e, alerts), market: e.marketRows(), opportunities: e.recent.slice(0, 20).map(opportunityView) });
  const timer = setInterval(() => { if (!clients.size) return; const f = frame(); for (const c of clients) if (c.readyState === 1) c.send(f); }, 2_000);
  app.addHook("onClose", async () => { clearInterval(timer); for (const c of clients) c.close(1001); });
  return app;
}
