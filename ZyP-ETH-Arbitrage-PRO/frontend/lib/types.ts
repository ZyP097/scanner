export type Mode = "SIMULATION" | "TEST" | "LIVE";
export interface Overview {
  mode: Mode; network: { name: string; chainId: number; explorer: string }; now: number; startedAt: number; uptimeSeconds: number; status: Record<string, string>;
  addresses: { confirmed: number; total: number; bad: { name: string; detail: string }[] } | null; breaker: { open: boolean; reason: string | null; emergencyStop: boolean; failedInARow: number };
  scanner: { scans: number; changes: number; lastScanAt: number; scanMs: number; block: number | null; pools: number; activePools: number; routes: number; candidates: number; opportunities: number };
  aaveLiquidity: Record<string, number>; prices: { symbol: string; usd: number | null; updatedAt: number | null }[]; gas: { gwei: number };
  rpc: { host: string; ok: boolean; latencyMs: number | null; requests: number; lastError: string | null }[]; sequencerEndpoint: { ok: boolean; detail: string } | null; headStream: { connected: boolean; blocks: number; lastError: string | null } | null;
  contract: { address: string; codeMatches: boolean; paused: boolean | null } | null; anomalies: { pool: string; text: string }[];
}
export interface MarketRow {
  routeId: string; pair: string; path: string; strategy: string; dexA: string; dexB: string; dexes: string[]; buyPrice: number | null; sellPrice: number | null; differenceBps: number; liquidityUsd: number; volumeUsd: number | null; amount: number; assetSymbol: string;
  priceImpactBps: number | null; estimatedGasUsd: number | null; priorityFeeUsd?: number; flashLoanFeeUsd: number; infrastructureUsd: number; grossProfitUsd: number; netProfitUsd: number; netBps: number; riskScore: number | null; status: string; updatedAt: number;
}
export interface Factor { name: string; points: number; detail: string }
export interface Ai { classification: string; executionProbability: number | null; probabilityInterval: [number, number] | null; method: string; samples: number; recommendation: string; anomalies: string[]; volatilityBpsPerMin: number | null; survivalMs: { median: number | null; samples: number } }
export interface Opportunity {
  id: string; detectedAt: number; blockNumber: number; mode: Mode; strategy: string; path: string; asset: string; amount: number; status: string; txHash: string | null;
  costs: { grossProfitUsd: number; netProfitUsd: number; infrastructureUsd: number; gasCostUsd: number; priorityFeeUsd?: number; gasUnits: number; gasPriceGwei: number; flashLoanFee: number; dexFeesUsd: number; priceImpactBps: number; slippageReserveUsd: number; mevExposureUsd: number; priceSource: string };
  legs: { label: string; tokenIn: string; tokenOut: string }[]; risk: { score: number; approved: boolean; reasons: string[]; factors: Factor[]; checks: { id: string; label: string; ok: boolean; value: string; limit: string }[] }; ai: Ai | null; timeline: { step: string; at: number; ok: boolean; detail: string }[];
}
export interface Transaction { hash: string; submittedAt: number; confirmedAt: number | null; mode: Mode; network: string; path: string; asset: string; amount: number; loanFee: number | null; gasUsed: number | null; gasPriceGwei: number | null; gasUsd: number | null; priorityFeeUsd?: number | null; grossProfitUsd: number | null; netProfitUsd: number | null; status: string; blockNumber: number | null; balanceVerified: boolean | null; error: string | null; link: string | null }
export interface Analytics {
  live: { realizedProfitUsd: number; dailyUsd: number; weeklyUsd: number; monthlyUsd: number; volumeUsd: number; flashLoans: number; gasUsd: number; bidsUsd?: number; averageNetUsd: number | null; successful: number; failed: number; successRate: number | null };
  test: { successful: number; failed: number }; simulation: { opportunities: number; passedAllChecks: number; rejected: number; bestNetUsd: number | null; estimatedNetUsd: number };
  daily: { day: number; netUsd: number; gasUsd: number; successful: number; failed: number }[]; market: { at: number; ethUsd: number | null; bestNetUsd: number | null; bestNetBps: number | null }[]; gas: { at: number; gwei: number }[];
}
export interface AiReport {
  status: string; horizonMs: number; observations: number; openGaps: number; neededForModel: number; trainedAt: number | null; volatilityBpsPerMin: number | null; weights: { name: string; weight: number }[] | null;
  metrics: { samples: number; positives: number; brier: number; baselineBrier: number; auc: number | null; calibration: { from: number; to: number; predicted: number; observed: number; n: number }[] } | null;
  byDex: { dexes: string; samples: number; survivalRate: number; interval: [number, number]; medianLifetimeMs: number | null; medianMarginBps: number | null }[]; anomalies: { pool: string; text: string }[];
  latest: { id: string; detectedAt: number; path: string; ai: Ai; risk: { score: number; factors: Factor[] } }[];
}
export interface PoolRow { address: string; label: string; dex: string; pair: string; liquidityUsd: number; volumeUsd: number | null; deviationBps: number | null }
export interface EventRow { at: number; type: string; severity: string; message: string; data?: Record<string, unknown> | null }
export interface SettingsView { settings: Record<string, any>; mode: Mode; adminEnabled: boolean; telegram: { configured: boolean; lastOk: number | null; lastError: string | null }; rpcHosts: string[]; contract: string | null }
export interface Checklist { phrase: string; items: { id: string; label: string; ok: boolean; detail: string }[] }
