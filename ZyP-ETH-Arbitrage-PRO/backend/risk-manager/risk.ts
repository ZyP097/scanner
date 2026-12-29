import type { Settings } from "../config/settings.js";
import type { AiAnalysis, CostBreakdown, Mode, PoolState, RiskAssessment, RiskCheck, Route } from "../shared/types.js";
import { clamp, dollars, human, percent, toNumber } from "../shared/util.js";

export interface RiskContext {
  mode: Mode; settings: Settings; route: Route; costs: CostBreakdown; contractMinProfit: bigint; ai: AiAnalysis; loanUsd: number; ageMs: number; simulation: { ok: boolean; reason: string | null };
  /** Abaterea fiecarui fond fata de Chainlink; null = necunoscuta. */
  deviationsBps: (number | null)[]; sequencerUp: boolean | null; emergencyStop: boolean; breakerOpen: boolean;
  today: { gasUsd: number; exposureUsd: number }; failedInARow: number; pending: number; states: Map<string, PoolState>;
}
/** O incercare pierduta se opreste inainte de imprumut: in testele cu fondurile originale a consumat 7% din gasul unei tranzactii reusite. Socotim 20%. */
const LOST_SHARE = 0.2;
const usd = dollars, bps = (v: number) => percent(v), ms = (v: number) => `${human(v, 0)} ms`;
const signed = (v: bigint, decimals: number) => (v < 0n ? -toNumber(-v, decimals) : toNumber(v, decimals));

/** Toate limitele, verificate de fiecare data. O singura verificare picata respinge oportunitatea. */
export function assess(c: RiskContext): RiskAssessment {
  const s = c.settings, { costs, route } = c, liquidity = Math.min(...route.legs.map((l) => l.pool.liquidityUsd)), known = c.deviationsBps.filter((d): d is number => d !== null), blind = known.length < c.deviationsBps.length, deviation = Math.max(0, ...known.map(Math.abs)), gwei = Number(costs.gasPriceWei) / 1e9;
  const symbols = [...new Set(route.legs.flatMap((l) => [l.tokenIn.symbol, l.tokenOut.symbol]))], dexes = [...new Set(route.legs.map((l) => l.pool.dex))];
  const asset = (v: bigint) => `${human(signed(v, route.asset.decimals), 6, 0)} ${route.asset.symbol}`;
  const p = c.ai.executionProbability, spent = costs.gasCostUsd + costs.priorityFeeUsd, expected = p === null ? null : p * costs.netProfitUsd - (1 - p) * spent * LOST_SHARE;

  // Scor 0-100, suma unor puncte pe care oricine le poate reface
  const factors = [
    { name: "Abatere față de Chainlink", points: clamp((deviation / s.maxOracleDeviationBps) * 20, 0, 20), detail: bps(deviation) },
    { name: "Impact asupra prețului", points: clamp((costs.priceImpactBps / s.maxPriceImpactBps) * 15, 0, 15), detail: bps(costs.priceImpactBps) },
    { name: "Lichiditate", points: clamp((1 - Math.log10(Math.max(1, liquidity / s.minPoolLiquidityUsd)) / 3) * 15, 0, 15), detail: usd(liquidity) },
    { name: "Volatilitate", points: c.ai.volatilityBpsPerMin === null ? 8 : clamp((c.ai.volatilityBpsPerMin / 20) * 15, 0, 15), detail: c.ai.volatilityBpsPerMin === null ? "necunoscută încă" : `${percent(c.ai.volatilityBpsPerMin, 3)} pe minut` },
    { name: "Șansa de execuție", points: p === null ? 12 : (1 - p) * 20, detail: p === null ? "necunoscută încă" : percent(p * 10_000, 0) },
    { name: "Lungimea traseului", points: clamp((route.legs.length - 2) * 5, 0, 10), detail: `${route.legs.length} schimburi` },
    { name: "Vechimea datelor", points: clamp((c.ageMs / s.opportunityTtlMs) * 5, 0, 5), detail: ms(c.ageMs) },
  ].map((f) => ({ ...f, points: Math.round(f.points * 10) / 10 }));
  const score = Math.round(factors.reduce((a, f) => a + f.points, 0));

  const checks: RiskCheck[] = [
    { id: "emergency", label: "Oprirea de urgență", ok: !c.emergencyStop, value: c.emergencyStop ? "activă" : "inactivă", limit: "inactivă" },
    { id: "breaker", label: "Siguranța automată", ok: !c.breakerOpen, value: c.breakerOpen ? "declanșată" : "normală", limit: "normală" },
    { id: "tokens", label: "Tokenuri aprobate", ok: symbols.every((x) => s.tokenWhitelist.includes(x)), value: symbols.join(", "), limit: s.tokenWhitelist.join(", ") },
    { id: "dexes", label: "DEX-uri aprobate", ok: dexes.every((x) => s.dexWhitelist.includes(x)), value: dexes.join(", "), limit: s.dexWhitelist.join(", ") },
    { id: "simulation", label: "Simularea contractului", ok: c.simulation.ok, value: c.simulation.ok ? "reușită" : c.simulation.reason ?? "eșuată", limit: "reușită" },
    { id: "profit", label: "Profit net minim", ok: costs.netProfitUsd >= s.minNetProfitUsd, value: usd(costs.netProfitUsd), limit: `minimum ${usd(s.minNetProfitUsd)}` },
    { id: "contractMinimum", label: "Câștigul minim cerut de contract", ok: costs.netProfitAsset >= c.contractMinProfit, value: `${asset(costs.netProfitAsset)}, înainte de gas`, limit: `minimum ${asset(c.contractMinProfit)}` },
    { id: "loan", label: "Împrumut maxim", ok: c.loanUsd <= s.maxLoanUsd, value: usd(c.loanUsd), limit: `maximum ${usd(s.maxLoanUsd)}` },
    { id: "impact", label: "Impact asupra prețului", ok: costs.priceImpactBps <= s.maxPriceImpactBps, value: bps(costs.priceImpactBps), limit: `maximum ${bps(s.maxPriceImpactBps)}` },
    { id: "liquidity", label: "Lichiditatea celui mai mic fond", ok: liquidity >= s.minPoolLiquidityUsd, value: usd(liquidity), limit: `minimum ${usd(s.minPoolLiquidityUsd)}` },
    { id: "oracle", label: "Abatere față de Chainlink", ok: !blind && deviation <= s.maxOracleDeviationBps, value: blind ? "necunoscută" : bps(deviation), limit: `maximum ${bps(s.maxOracleDeviationBps)}` },
    { id: "sequencer", label: "Sequencer Arbitrum", ok: c.sequencerUp === true, value: c.sequencerUp === null ? "necunoscut" : c.sequencerUp ? "funcționează" : "oprit", limit: "funcționează" },
    { id: "gasPrice", label: "Prețul gasului", ok: gwei <= s.maxGasPriceGwei, value: `${human(gwei, 4)} gwei`, limit: `maximum ${human(s.maxGasPriceGwei, 3, 0)} gwei` },
    { id: "gasBudget", label: "Buget zilnic de gas", ok: c.today.gasUsd + spent <= s.maxDailyGasUsd, value: usd(c.today.gasUsd + spent), limit: `maximum ${usd(s.maxDailyGasUsd)}` },
    { id: "exposure", label: "Expunere zilnică", ok: c.today.exposureUsd + c.loanUsd <= s.maxDailyExposureUsd, value: usd(c.today.exposureUsd + c.loanUsd), limit: `maximum ${usd(s.maxDailyExposureUsd)}` },
    { id: "failures", label: "Eșecuri la rând", ok: c.failedInARow < s.maxFailedTransactions, value: String(c.failedInARow), limit: `sub ${s.maxFailedTransactions}` },
    { id: "pending", label: "Tranzacții în așteptare", ok: c.pending < s.maxPendingTransactions, value: String(c.pending), limit: `sub ${s.maxPendingTransactions}` },
    { id: "age", label: "Oportunitate proaspătă", ok: c.ageMs <= s.opportunityTtlMs, value: ms(c.ageMs), limit: `maximum ${ms(s.opportunityTtlMs)}` },
    { id: "score", label: "Scor de risc", ok: score <= s.maxRiskScore, value: String(score), limit: `maximum ${s.maxRiskScore}` },
    // fara date nu blocam simularea, dar in LIVE lipsa datelor inseamna nu
    { id: "probability", label: "Șansa de execuție", ok: p === null ? c.mode !== "LIVE" : p >= s.minExecutionProbability, value: p === null ? "date insuficiente" : percent(p * 10_000, 0), limit: `minimum ${percent(s.minExecutionProbability * 10_000, 0)}` },
    // gasul si oferta se platesc si cand alt bot ajunge primul; castigul trebuie sa merite incercarile pierdute
    { id: "expected", label: "Câștig mediu pe încercare", ok: expected === null ? c.mode !== "LIVE" : expected > 0, value: expected === null ? "date insuficiente" : usd(expected), limit: "peste zero" },
    { id: "anomaly", label: "Fără anomalii de preț", ok: c.ai.anomalies.length === 0, value: c.ai.anomalies.length ? c.ai.anomalies.join("; ") : "niciuna", limit: "niciuna" },
  ];
  const reasons = checks.filter((x) => !x.ok).map((x) => `${x.label}: ${x.value} (${x.limit})`);
  return { approved: reasons.length === 0, score, factors, checks, reasons };
}
