/** Tipurile comune tuturor modulelor. Sumele exacte sunt bigint in unitatile tokenului; estimarile sunt number in unitati omenesti. */
export type Mode = "SIMULATION" | "TEST" | "LIVE";
export type Dex = "UNISWAP_V3" | "CAMELOT_V2" | "CAMELOT_V3" | "CAMELOT_V4";
export type Strategy = "DIRECT" | "REVERSE" | "TRIANGULAR" | "MULTI_HOP" | "MULTI_POOL";

export interface Token { symbol: string; address: string; decimals: number; feed: string; heartbeat: number }

export interface Pool {
  id: string; // adresa fondului, cu litere mici
  dex: Dex;
  label: string; // de ex. "Uniswap V3 0,05%"
  feeTier?: number; // doar Uniswap
  token0: Token;
  token1: Token;
  liquidityUsd: number; // valoarea tokenurilor din fond, la pretul Chainlink
}

/** Starea unui fond ca schimb cu produs constant in jurul pretului curent: iesire = g·rOut·x / (rIn + g·x). */
export interface PoolState { x: number; y: number; feeXY: number; feeYX: number } // x = rezerva virtuala token0, y = token1

export interface Leg { pool: Pool; tokenIn: Token; tokenOut: Token }
export interface Route { id: string; asset: Token; legs: Leg[]; strategy: Strategy }

export interface RouteEstimate {
  route: Route;
  marginBps: number; // castigul marginal dupa taxele DEX, inainte de comisionul Aave si de gas
  optimalAmount: number; // in tokenul imprumutat
  grossProfit: number; // la suma optima, dupa taxele DEX
  netAfterLoanFee: number;
}

export interface CostBreakdown {
  loanAmount: bigint;
  finalAmount: bigint;
  flashLoanFee: bigint;
  flashLoanFeeBps: number;
  dexFeesUsd: number;
  priceImpactBps: number;
  slippageReserveUsd: number; // cat am pierde daca fiecare schimb ar iesi la minimul acceptat
  gasUnits: bigint;
  gasPriceWei: bigint;
  gasCostEth: number;
  gasCostUsd: number; // pretul de baza al retelei
  priorityFeeWei: bigint; // oferta la licitatia pentru ordine, pe unitatea de gas
  priorityFeeUsd: number; // aceeasi oferta, in total
  infrastructureUsd: number;
  mevExposureUsd: number;
  grossProfitUsd: number; // dupa taxele DEX, inainte de comisionul Aave si de gas
  netProfitUsd: number; // estimat, dupa toate costurile
  netProfitAsset: bigint; // dupa comisionul Aave, inainte de gas, in tokenul imprumutat
  priceSource: string;
}

export type OpportunityStatus =
  | "DETECTED" | "SIMULATED" | "REJECTED" | "APPROVED" | "SUBMITTED" | "CONFIRMED" | "FAILED" | "EXPIRED";

export interface RiskCheck { id: string; label: string; ok: boolean; value: string; limit: string }
export interface RiskAssessment { approved: boolean; score: number; factors: { name: string; points: number; detail: string }[]; checks: RiskCheck[]; reasons: string[] }

export interface AiAnalysis {
  classification: string;
  executionProbability: number | null; // null = nu exista inca destule date
  probabilityInterval: [number, number] | null;
  method: string;
  samples: number;
  recommendation: string;
  anomalies: string[];
  volatilityBpsPerMin: number | null;
  survivalMs: { median: number | null; samples: number };
}

export interface Opportunity {
  id: string; // bytes32, folosit si in contract
  detectedAt: number;
  blockNumber: number;
  route: Route;
  strategy: Strategy;
  asset: Token;
  amount: bigint;
  outs: bigint[]; // cotatia exacta a fiecarui schimb
  costs: CostBreakdown;
  risk: RiskAssessment;
  ai: AiAnalysis;
  status: OpportunityStatus;
  mode: Mode;
  timeline: { step: string; at: number; ok: boolean; detail: string }[];
  txHash?: string;
}

export interface MarketRow {
  routeId: string; pair: string; path: string; strategy: Strategy; dexA: string; dexB: string; dexes: string[];
  buyPrice: number | null; sellPrice: number | null; differenceBps: number; liquidityUsd: number; volumeUsd: number | null;
  amount: number; assetSymbol: string; priceImpactBps: number | null; estimatedGasUsd: number | null; priorityFeeUsd: number; flashLoanFeeUsd: number; infrastructureUsd: number;
  grossProfitUsd: number; netProfitUsd: number; netBps: number; exact: boolean; riskScore: number | null; status: string; updatedAt: number;
}
