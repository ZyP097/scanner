import { z } from "zod";

/** Setarile care se pot schimba din dashboard. Maximele de aici nu pot fi depasite de nimeni, nici cu tokenul de administrator. */
export const settingsSchema = z.object({
  minNetProfitUsd: z.number().min(0.01).max(1_000).default(0.5),
  maxLoanUsd: z.number().min(10).max(250_000).default(25_000),
  maxSlippageBps: z.number().int().min(1).max(200).default(50),
  maxPriceImpactBps: z.number().int().min(1).max(300).default(100),
  minPoolLiquidityUsd: z.number().min(100).max(10_000_000).default(10_000),
  maxDailyGasUsd: z.number().min(0.1).max(1_000).default(5),
  maxDailyExposureUsd: z.number().min(10).max(5_000_000).default(250_000),
  maxFailedTransactions: z.number().int().min(1).max(20).default(3), // la rand, apoi se opreste singur
  maxPendingTransactions: z.number().int().min(1).max(3).default(1),
  maxGasPriceGwei: z.number().min(0.001).max(10).default(0.5),
  priorityFeeShareBps: z.number().int().min(0).max(9_500).default(5_000), // cat din castigul peste profitul minim oferim la licitatia pentru ordine
  maxPriorityFeeUsd: z.number().min(0).max(100).default(2), // plafonul ofertei; o parte din ea se pierde daca tranzactia se anuleaza
  maxOracleDeviationBps: z.number().int().min(10).max(500).default(200),
  opportunityTtlMs: z.number().int().min(250).max(30_000).default(2_000),
  txDeadlineSeconds: z.number().int().min(5).max(300).default(30),
  maxRiskScore: z.number().int().min(1).max(100).default(60),
  minExecutionProbability: z.number().min(0).max(1).default(0.5),
  executionLatencyMs: z.number().int().min(50).max(10_000).default(500),
  tokenWhitelist: z.array(z.string()).default(["WETH", "USDC", "USDC.e", "USDT", "WBTC", "ARB", "LINK", "DAI"]),
  dexWhitelist: z.array(z.enum(["UNISWAP_V3", "CAMELOT_V2", "CAMELOT_V3", "CAMELOT_V4"])).default(["UNISWAP_V3", "CAMELOT_V2", "CAMELOT_V3", "CAMELOT_V4"]),
  highProfitUsd: z.number().min(0.1).max(10_000).default(10),
  notifyTelegram: z.boolean().default(true),
  notifyEvents: z.array(z.string()).default(["BOT_STARTED", "BOT_STOPPED", "HIGH_PROFIT_OPPORTUNITY", "TRADE_EXECUTED", "TRADE_FAILED", "RPC_ERROR", "SECURITY_ALERT", "EMERGENCY_STOP", "SERVICE_DOWN", "SERVICE_RECOVERED"]),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings = (): Settings => settingsSchema.parse({});

const CEILINGS = ["maxLoanUsd", "maxSlippageBps", "maxPriceImpactBps", "maxDailyGasUsd", "maxDailyExposureUsd", "maxFailedTransactions", "maxPendingTransactions", "maxGasPriceGwei", "priorityFeeShareBps", "maxPriorityFeeUsd", "maxOracleDeviationBps", "opportunityTtlMs", "txDeadlineSeconds", "maxRiskScore"] as const;
const FLOORS = ["minNetProfitUsd", "minPoolLiquidityUsd", "minExecutionProbability", "executionLatencyMs"] as const;
const LISTS = ["tokenWhitelist", "dexWhitelist"] as const;
/** Setarile care ar fi mai permisive decat cele de acum: un maxim mai mare, un minim mai mic sau ceva nou intr-o lista. */
export function looserThan(next: Settings, now: Settings): string[] {
  return [...CEILINGS.filter((k) => next[k] > now[k]), ...FLOORS.filter((k) => next[k] < now[k]), ...LISTS.filter((k) => (next[k] as string[]).some((x) => !(now[k] as string[]).includes(x)))];
}
