import { pino } from "pino";

/** Cheile si adresele RPC nu ajung niciodata in loguri. */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "zyp-backend" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: { paths: ["privateKey", "*.privateKey", "token", "*.token", "authorization", "*.authorization", "headers.authorization", "req.headers.authorization"], censor: "[ascuns]" },
});
export const log = (module: string) => logger.child({ module });
