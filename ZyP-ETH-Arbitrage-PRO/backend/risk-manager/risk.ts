import type { Settings } from "../config/settings.js";
import type { AiAnalysis, CostBreakdown, Mode, PoolState, RiskAssessment, RiskCheck, Route } from "../shared/types.js";
import { clamp } from "../shared/util.js";

export interface RiskContext {
  mode: Mode; settings: Settings; route: Route; costs: CostBreakdown; ai: AiAnalysis; loanUsd: number; ageMs: number; simulation: { ok: boolean; reason: string | null };
  deviationsBps: number[]; sequencerUp: boolean | null; emergencyStop: boolean; breakerOpen: boolean;
  today: { gasUsd: number; exposureUsd: number }; failedInARow: number; pending: number; states: Map<string, PoolState>;
}
const usd = (v: number) => `${v.toFixed(2)} $`, bps = (v: number) => `${v.toFixed(0)} bps`;

/** Toate limitele, verificate de fiecare data. O singura verificare picata respinge oportunitatea. */
export function assess(c: RiskContext): RiskAssessment {
  const s = c.settings, { costs, route } = c, liquidity = Math.min(...route.legs.map((l) => l.pool.liquidityUsd)), deviation = Math.max(0, ...c.deviationsBps.map(Math.abs)), gwei = Number(costs.gasPriceWei) / 1e9;
  const symbols = [...new Set(route.legs.flatMap((l) => [l.tokenIn.symbol, l.tokenOut.symbol]))], dexes = [...new Set(route.legs.map((l) => l.pool.dex))];
  const p = c.ai.executionProbability;

  // Scor 0-100, suma unor puncte pe care oricine le poate reface
  const factors = [
    { name: "Abatere fata de Chainlink", points: clamp((deviation / s.maxOracleDeviationBps) * 20, 0, 20), detail: bps(deviation) },
    { name: "Impact asupra pretului", points: clamp((costs.priceImpactBps / s.maxPriceImpactBps) * 15, 0, 15), detail: bps(costs.priceImpactBps) },
    { name: "Lichiditate", points: clamp((1 - Math.log10(Math.max(1, liquidity / s.minPoolLiquidityUsd)) / 3) * 15, 0, 15), detail: usd(liquidity) },
    { name: "Volatilitate", points: c.ai.volatilityBpsPerMin === null ? 8 : clamp((c.ai.volatilityBpsPerMin / 20) * 15, 0, 15), detail: c.ai.volatilityBpsPerMin === null ? "necunoscuta inca" : `${c.ai.volatilityBpsPerMin.toFixed(1)} bps/min` },
    { name: "Sansa de executie", points: p === null ? 12 : (1 - p) * 20, detail: p === null ? "necunoscuta inca" : `${(p * 100).toFixed(0)}%` },
    { name: "Lungimea traseului", points: clamp((route.legs.length - 2) * 5, 0, 10), detail: `${route.legs.length} schimburi` },
    { name: "Vechimea datelor", points: clamp((c.ageMs / s.opportunityTtlMs) * 5, 0, 5), detail: `${c.ageMs} ms` },
  ].map((f) => ({ ...f, points: Math.round(f.points * 10) / 10 }));
  const score = Math.round(factors.reduce((a, f) => a + f.points, 0));

  const checks: RiskCheck[] = [
    { id: "emergency", label: "Oprirea de urgenta", ok: !c.emergencyStop, value: c.emergencyStop ? "activa" : "inactiva", limit: "inactiva" },
    { id: "breaker", label: "Siguranta automata", ok: !c.breakerOpen, value: c.breakerOpen ? "declansata" : "normala", limit: "normala" },
    { id: "tokens", label: "Tokenuri aprobate", ok: symbols.every((x) => s.tokenWhitelist.includes(x)), value: symbols.join(", "), limit: s.tokenWhitelist.join(", ") },
    { id: "dexes", label: "DEX-uri aprobate", ok: dexes.every((x) => s.dexWhitelist.includes(x)), value: dexes.join(", "), limit: s.dexWhitelist.join(", ") },
    { id: "simulation", label: "Simularea contractului", ok: c.simulation.ok, value: c.simulation.ok ? "reusita" : c.simulation.reason ?? "esuata", limit: "reusita" },
    { id: "profit", label: "Profit net minim", ok: costs.netProfitUsd >= s.minNetProfitUsd, value: usd(costs.netProfitUsd), limit: `minimum ${usd(s.minNetProfitUsd)}` },
    { id: "loan", label: "Imprumut maxim", ok: c.loanUsd <= s.maxLoanUsd, value: usd(c.loanUsd), limit: `maximum ${usd(s.maxLoanUsd)}` },
    { id: "impact", label: "Impact asupra pretului", ok: costs.priceImpactBps <= s.maxPriceImpactBps, value: bps(costs.priceImpactBps), limit: `maximum ${bps(s.maxPriceImpactBps)}` },
    { id: "liquidity", label: "Lichiditatea celui mai mic fond", ok: liquidity >= s.minPoolLiquidityUsd, value: usd(liquidity), limit: `minimum ${usd(s.minPoolLiquidityUsd)}` },
    { id: "oracle", label: "Abatere fata de Chainlink", ok: deviation <= s.maxOracleDeviationBps, value: bps(deviation), limit: `maximum ${bps(s.maxOracleDeviationBps)}` },
    { id: "sequencer", label: "Sequencer Arbitrum", ok: c.sequencerUp === true, value: c.sequencerUp === null ? "necunoscut" : c.sequencerUp ? "functioneaza" : "oprit", limit: "functioneaza" },
    { id: "gasPrice", label: "Pretul gasului", ok: gwei <= s.maxGasPriceGwei, value: `${gwei.toFixed(4)} gwei`, limit: `maximum ${s.maxGasPriceGwei} gwei` },
    { id: "gasBudget", label: "Buget zilnic de gas", ok: c.today.gasUsd + costs.gasCostUsd <= s.maxDailyGasUsd, value: usd(c.today.gasUsd + costs.gasCostUsd), limit: `maximum ${usd(s.maxDailyGasUsd)}` },
    { id: "exposure", label: "Expunere zilnica", ok: c.today.exposureUsd + c.loanUsd <= s.maxDailyExposureUsd, value: usd(c.today.exposureUsd + c.loanUsd), limit: `maximum ${usd(s.maxDailyExposureUsd)}` },
    { id: "failures", label: "Esecuri la rand", ok: c.failedInARow < s.maxFailedTransactions, value: String(c.failedInARow), limit: `sub ${s.maxFailedTransactions}` },
    { id: "pending", label: "Tranzactii in asteptare", ok: c.pending < s.maxPendingTransactions, value: String(c.pending), limit: `sub ${s.maxPendingTransactions}` },
    { id: "age", label: "Oportunitate proaspata", ok: c.ageMs <= s.opportunityTtlMs, value: `${c.ageMs} ms`, limit: `maximum ${s.opportunityTtlMs} ms` },
    { id: "score", label: "Scor de risc", ok: score <= s.maxRiskScore, value: String(score), limit: `maximum ${s.maxRiskScore}` },
    // fara date nu blocam simularea, dar in LIVE lipsa datelor inseamna nu
    { id: "probability", label: "Sansa de executie", ok: p === null ? c.mode !== "LIVE" : p >= s.minExecutionProbability, value: p === null ? "date insuficiente" : `${(p * 100).toFixed(0)}%`, limit: `minimum ${(s.minExecutionProbability * 100).toFixed(0)}%` },
    { id: "anomaly", label: "Fara anomalii de pret", ok: c.ai.anomalies.length === 0, value: c.ai.anomalies.length ? c.ai.anomalies.join("; ") : "niciuna", limit: "niciuna" },
  ];
  const reasons = checks.filter((x) => !x.ok).map((x) => `${x.label}: ${x.value} (${x.limit})`);
  return { approved: reasons.length === 0, score, factors, checks, reasons };
}
