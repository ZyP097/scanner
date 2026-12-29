import { existsSync, readFileSync } from "node:fs";
import type { Token } from "../shared/types.js";

export interface NetworkConfig {
  name: string; chainId: number; explorer: string; nativeSymbol: string; sequencerEndpoint: string; multicall3: string;
  aave: { addressesProvider: string; pool: string; dataProvider: string };
  chainlink: { sequencerUptimeFeed: string };
  uniswapV3: { factory: string; router: string; feeTiers: number[] };
  camelot: Record<"v2" | "v3" | "v4", { factory: string; router: string }>;
  tokens: Record<string, Token>;
  loanAssets: Record<string, { maxLoan: string; maxDailyVolume: string; minProfit: string }>;
  limits: { maxSlippageBps: number; maxPriceDeviationBps: number; adminDelaySeconds: number };
}

/** Aceeasi configurare ca la deployment. Pentru alta retea EVM se adauga alt fisier, cu aceeasi forma. */
export function loadNetwork(name = "arbitrum"): NetworkConfig {
  const candidates = [new URL(`../../config/${name}.json`, import.meta.url), new URL(`../../../config/${name}.json`, import.meta.url)];
  const file = candidates.find((u) => existsSync(u));
  if (!file) throw new Error(`Lipseste config/${name}.json`);
  const raw = JSON.parse(readFileSync(file, "utf8"));
  for (const [symbol, t] of Object.entries<any>(raw.tokens)) t.symbol = symbol;
  return raw;
}

/** Codul contractelor, compilat de Hardhat. */
export function loadArtifact(contract: string): { abi: any[]; bytecode: string; deployedBytecode: string; immutableReferences?: Record<string, { start: number; length: number }[]> } {
  const path = contract === "SimulationLens" ? "lens/SimulationLens.sol/SimulationLens.json" : `${contract}.sol/${contract}.json`;
  for (const base of ["../../artifacts/contracts/", "../../../artifacts/contracts/", "../../contracts-artifacts/"]) {
    const u = new URL(base + path, import.meta.url);
    if (existsSync(u)) return JSON.parse(readFileSync(u, "utf8"));
  }
  throw new Error(`Lipseste codul compilat pentru ${contract}. Ruleaza "npm run build" in radacina proiectului.`);
}
