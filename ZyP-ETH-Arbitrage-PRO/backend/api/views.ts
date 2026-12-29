import type { Engine } from "../engine.js";
import type { Alerts } from "../monitoring/alerts.js";
import { pathText } from "../scanner/routes.js";
import type { Opportunity } from "../shared/types.js";
import { plain, toNumber } from "../shared/util.js";

/** Ce vede dashboardul. Orice cifra estimata poarta eticheta de simulare; profit realizat inseamna numai tranzactii LIVE confirmate. */
export function overview(e: Engine, alerts: Alerts) {
  const now = Date.now(), rpc = e.provider.status(), scanOk = e.running && now - e.lastScanAt < 15_000, dexOk = (prefix: string) => e.pools.some((p) => p.dex.startsWith(prefix) && e.states.has(p.id));
  const ai = e.analyzer.report(), checks = e.addressChecks;
  return plain({
    product: "ZyP ETH Arbitrage PRO", mode: e.mode, network: { name: e.net.name, chainId: e.net.chainId, explorer: e.net.explorer }, now, startedAt: e.startedAt, uptimeSeconds: e.running ? Math.round((now - e.startedAt) / 1000) : 0,
    status: {
      bot: e.running ? (e.breaker.blocked ? "OPRIT DE SIGURANTA" : "ONLINE") : "OFFLINE", network: e.oracle.sequencerUp === null ? "NECUNOSCUT" : e.oracle.sequencerUp ? "ONLINE" : "OPRIT", aave: Object.values(e.aaveLiquidity).some((v) => v > 0) ? "ONLINE" : "NECUNOSCUT",
      uniswap: dexOk("UNISWAP") ? "ONLINE" : "FARA DATE", camelot: dexOk("CAMELOT") ? "ONLINE" : "FARA DATE", rpc: rpc.some((r) => r.ok) ? "ONLINE" : "OFFLINE", ai: ai.status, scanner: scanOk ? "ONLINE" : "OFFLINE", live: e.mode === "LIVE" ? "ACTIV" : "DEZACTIVAT",
      database: e.db.ok ? "ONLINE" : "OFFLINE", redis: e.cache.ok ? "ONLINE" : "OFFLINE", telegram: alerts.telegram.configured ? (alerts.telegram.lastError ? "EROARE" : "CONFIGURAT") : "NECONFIGURAT",
    },
    addresses: checks ? { confirmed: checks.filter((c) => c.ok).length, total: checks.length, bad: checks.filter((c) => !c.ok) } : null, breaker: e.breaker.state(),
    scanner: { scans: e.scans, changes: e.changes, lastScanAt: e.lastScanAt, scanMs: Math.round(e.scanMs), block: e.lastBlock, pools: e.pools.length, activePools: e.states.size, routes: e.estimates.length, candidates: e.metrics.value("zyp_candidates_total"), opportunities: e.recent.length, quoteFailures: e.quoteFailures },
    aaveLiquidity: e.aaveLiquidity, prices: e.oracle.all(), gas: { gwei: Number(e.gas.lastPriceWei) / 1e9 }, rpc: rpc.map((r) => ({ ...r, latencyMs: r.latencyMs === null ? null : Math.round(r.latencyMs) })), sequencerEndpoint: e.sequencerEndpoint, headStream: e.heads ? { connected: e.heads.connected, blocks: e.heads.blocks, lastError: e.heads.lastError } : null,
    contract: e.executor.contractState ? { address: e.executor.contractState.address, codeMatches: e.executor.contractState.codeMatches, paused: e.executor.contractState.paused } : null, anomalies: e.currentAnomalies(),
  });
}

export function opportunityView(o: Opportunity) {
  const d = o.asset.decimals;
  return plain({
    id: o.id, detectedAt: o.detectedAt, blockNumber: o.blockNumber, mode: o.mode, strategy: o.strategy, path: pathText(o.route), asset: o.asset.symbol, amount: toNumber(o.amount, d), status: o.status, txHash: o.txHash ?? null,
    costs: { ...o.costs, loanAmount: toNumber(o.costs.loanAmount, d), finalAmount: toNumber(o.costs.finalAmount, d), flashLoanFee: toNumber(o.costs.flashLoanFee, d), gasUnits: Number(o.costs.gasUnits), gasPriceGwei: Number(o.costs.gasPriceWei) / 1e9, netProfitAsset: (o.costs.netProfitAsset < 0n ? -1 : 1) * toNumber(o.costs.netProfitAsset < 0n ? -o.costs.netProfitAsset : o.costs.netProfitAsset, d) },
    legs: o.route.legs.map((l) => ({ pool: l.pool.id, label: l.pool.label, tokenIn: l.tokenIn.symbol, tokenOut: l.tokenOut.symbol, liquidityUsd: l.pool.liquidityUsd })), risk: o.risk, ai: o.ai, timeline: o.timeline,
  });
}
/** Un rand din baza de date, in aceeasi forma ca unul din memorie. */
export function opportunityRow(r: any, decimals: (symbol: string) => number) {
  const d = decimals(r.asset), n = (v: any) => (v === undefined || v === null ? 0 : (String(v).startsWith("-") ? -1 : 1) * toNumber(BigInt(String(v).replace("-", "")), d));
  return {
    id: r.id, detectedAt: +r.detected_at, blockNumber: Number(r.block_number), mode: r.mode, strategy: r.strategy, path: r.path, asset: r.asset, amount: n(r.amount), status: r.status, txHash: null,
    costs: { ...r.costs, loanAmount: n(r.costs.loanAmount), finalAmount: n(r.costs.finalAmount), flashLoanFee: n(r.costs.flashLoanFee), gasUnits: Number(r.costs.gasUnits), gasPriceGwei: Number(r.costs.gasPriceWei) / 1e9, netProfitAsset: n(r.costs.netProfitAsset) },
    legs: r.route, risk: r.risk, ai: r.ai, timeline: r.timeline,
  };
}
export function transactionRow(r: any, decimals: (symbol: string) => number, explorer: string) {
  const d = decimals(r.asset), n = (v: any) => (v === null ? null : toNumber(BigInt(v), d));
  return {
    hash: r.hash, submittedAt: +r.submitted_at, confirmedAt: r.confirmed_at ? +r.confirmed_at : null, mode: r.mode, network: r.network, path: r.path, asset: r.asset, amount: n(r.amount), loanFee: n(r.loan_fee), gasUsed: r.gas_used === null ? null : Number(r.gas_used), gasPriceGwei: r.gas_price === null ? null : Number(r.gas_price) / 1e9,
    gasUsd: r.gas_usd, priorityFeeUsd: r.priority_fee_usd, grossProfitUsd: r.gross_profit_usd, netProfitUsd: r.net_profit_usd, status: r.status, blockNumber: r.block_number === null ? null : Number(r.block_number), balanceVerified: r.balance_verified, error: r.error, link: r.mode === "LIVE" ? `${explorer}/tx/${r.hash}` : null,
  };
}
