import { readFileSync } from "node:fs";
import { z } from "zod";

const list = z.string().transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean));
const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const optional = z.string().trim().transform((v) => v || undefined).optional();
// mesajele de eroare ajung in loguri, deci spun ce este gresit fara sa repete valoarea
const urls = (scheme: RegExp, example: string) => (list: string[], c: z.RefinementCtx) => list.forEach((u, i) => { if (!scheme.test(u) || !URL.canParse(u)) c.addIssue({ code: "custom", message: `adresa nr. ${i + 1} trebuie să înceapă cu ${example}` }); });
const address = optional.refine((v) => !v || /^0x[0-9a-fA-F]{40}$/.test(v), "nu are forma unei adrese (0x și 40 de cifre hexazecimale)");

const schema = z.object({
  NETWORK: z.string().default("arbitrum"),
  EXECUTION_MODE: z.enum(["SIMULATION", "TEST", "LIVE"]).default("SIMULATION"),
  RPC_URLS: list.superRefine(urls(/^https?:\/\//, "https://")).default(["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org", "https://arbitrum-one.public.blastapi.io", "https://arbitrum-one-public.nodies.app"]),
  WS_RPC_URL: optional.superRefine((v, c) => { if (v) urls(/^wss?:\/\//, "wss://")([v], c); }),
  TEST_RPC_URL: z.string().default("http://127.0.0.1:8545"),
  DATABASE_URL: z.string().default("postgres://zyp:zyp@127.0.0.1:5432/zyp"),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().int().default(4000),
  CORS_ORIGINS: list.default(["http://localhost:3000"]),
  ADMIN_TOKEN: optional, // fara el, dashboardul este doar pentru citire
  CONTRACT_ADDRESS: address,
  TREASURY_ADDRESS: address, // unde trebuie sa ajunga profitul; in LIVE contractul trebuie sa spuna acelasi lucru
  EXECUTOR_PRIVATE_KEY: optional.refine((v) => !v || /^(0x)?[0-9a-fA-F]{64}$/.test(v), "nu are forma unei chei (0x și 64 de cifre hexazecimale); valoarea nu este afișată"), // numai pe server, numai pentru TEST sau LIVE
  LIVE_TRADING_ALLOWED: flag.default(false), // al doilea lacat, pus de cine administreaza serverul
  AUDIT_REPORT_URL: optional,
  AUDIT_CODEHASH: optional, // codul exact care a fost auditat
  USE_SEQUENCER_ENDPOINT: flag.default(true),
  TELEGRAM_BOT_TOKEN: optional,
  TELEGRAM_CHAT_ID: optional,
  SCAN_INTERVAL_MS: z.coerce.number().int().min(100).default(400),
  INFRASTRUCTURE_USD_PER_MONTH: z.coerce.number().min(0).default(0),
  RUN_FOR_SECONDS: z.coerce.number().int().min(0).default(0), // 0 = permanent
});
export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const clean: Record<string, string | undefined> = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  // secretele pot veni si din fisiere (Docker secrets): EXECUTOR_PRIVATE_KEY_FILE=/run/secrets/... in loc de EXECUTOR_PRIVATE_KEY
  for (const name of Object.keys(schema.shape)) { const file = clean[`${name}_FILE`]; if (file && !clean[name]) { const v = readFileSync(file, "utf8").trim(); if (v) clean[name] = v; } }
  const r = schema.safeParse(clean);
  if (!r.success) throw new Error("Configurare greșită:\n" + r.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n"));
  const e = r.data;
  if (e.ADMIN_TOKEN && e.ADMIN_TOKEN.length < 32) throw new Error("ADMIN_TOKEN trebuie să aibă cel puțin 32 de caractere");
  if (e.EXECUTION_MODE === "LIVE") throw new Error("Modul LIVE nu se pornește din configurare. Pornește în SIMULATION și activează-l din dashboard, după verificări.");
  return e;
}
