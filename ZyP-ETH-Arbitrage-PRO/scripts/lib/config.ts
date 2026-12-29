import { readFileSync } from "node:fs";

export interface TokenEntry { address: string; decimals: number; feed: string; feedDescription: string; heartbeat: number }
export interface NetworkConfig {
  name: string; chainId: number; explorer: string; nativeSymbol: string; sequencerEndpoint: string; multicall3: string;
  aave: { addressesProvider: string; pool: string; dataProvider: string };
  chainlink: { sequencerUptimeFeed: string };
  uniswapV3: { factory: string; router: string; feeTiers: number[] };
  camelot: Record<"v2" | "v3" | "v4", { factory: string; router: string }>;
  tokens: Record<string, TokenEntry>;
  loanAssets: Record<string, { maxLoan: string; maxDailyVolume: string; minProfit: string }>;
  limits: { maxSlippageBps: number; maxPriceDeviationBps: number; adminDelaySeconds: number };
  sources: Record<string, string>;
}

/** Sursa unica a adreselor: aceleasi valori sunt folosite de deployment, de teste si de backend. NETWORK_FILE: alta retea, numai pentru probe locale. */
export const arbitrum: NetworkConfig = JSON.parse(readFileSync(process.env.NETWORK_FILE ?? new URL("../../config/arbitrum.json", import.meta.url), "utf8"));
