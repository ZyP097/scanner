import type { GasEstimate } from "../gas-engine/gas.js";
import type { Bid } from "../mev-protection/auction.js";
import type { Oracle } from "../price-engine/oracle.js";
import { chain, impactBps, legCurve } from "../price-engine/amm.js";
import type { CostBreakdown, PoolState, Route } from "../shared/types.js";
import { toNumber } from "../shared/util.js";

export const minOut = (quoted: bigint, slippageBps: number) => (quoted * BigInt(10_000 - slippageBps) + 9_999n) / 10_000n;

/**
 * Profit net = valoarea finala - imprumut - comision Aave - gas - oferta la licitatia pentru ordine - alte costuri.
 * Taxele DEX si impactul asupra pretului sunt deja in valoarea finala, fiindca aceasta vine din schimburi reale;
 * le aratam separat doar ca informatie si nu le scadem a doua oara.
 */
export function computeCosts(input: {
  route: Route; amount: bigint; outs: bigint[]; premium: bigint; gas: GasEstimate; bid: Bid; states: Map<string, PoolState>; oracle: Oracle;
  slippageBps: number; minProfitAsset: bigint; infrastructureUsd: number;
}): CostBreakdown {
  const { route, amount, outs, premium, gas, states, oracle } = input, asset = route.asset, d = asset.decimals;
  const usd = oracle.usd(asset.address), eth = oracle.eth;
  if (usd === null || eth === null) throw new Error(`Lipsește prețul Chainlink pentru ${usd === null ? asset.symbol : "ETH"}`);
  const finalAmount = outs[outs.length - 1], gross = finalAmount - amount, afterLoan = gross - premium;
  let dexFeesUsd = 0, current = amount, slippageReserveUsd = 0;
  route.legs.forEach((l, i) => {
    const s = states.get(l.pool.id), fee = s ? (l.tokenIn.address === l.pool.token0.address ? s.feeXY : s.feeYX) : 0;
    dexFeesUsd += toNumber(current, l.tokenIn.decimals) * (oracle.usd(l.tokenIn.address) ?? 0) * fee;
    slippageReserveUsd += toNumber(outs[i] - minOut(outs[i], input.slippageBps), l.tokenOut.decimals) * (oracle.usd(l.tokenOut.address) ?? 0);
    current = outs[i];
  });
  const curves = route.legs.map((l) => { const s = states.get(l.pool.id); return s ? legCurve(l, s) : null; });
  const priceImpactBps = curves.every((c) => c) ? Math.max(0, impactBps(curves.slice(1).reduce((c, m) => chain(c!, m!), curves[0])!, toNumber(amount, d))) : 0;
  const gasCostEth = toNumber(gas.costWei, 18), gasCostUsd = gasCostEth * eth, inUsd = (v: bigint) => (v < 0n ? -toNumber(-v, d) : toNumber(v, d)) * usd;
  const spare = inUsd(afterLoan - input.minProfitAsset);
  return {
    loanAmount: amount, finalAmount, flashLoanFee: premium, flashLoanFeeBps: Number((premium * 1_000_000n) / amount) / 100,
    dexFeesUsd, priceImpactBps, slippageReserveUsd,
    gasUnits: gas.units, gasPriceWei: gas.priceWei, gasCostEth, gasCostUsd, priorityFeeWei: input.bid.perGasWei, priorityFeeUsd: input.bid.usd,
    infrastructureUsd: input.infrastructureUsd,
    mevExposureUsd: Math.max(0, Math.min(slippageReserveUsd, spare)), // sub profitul minim contractul anuleaza oricum tranzactia
    grossProfitUsd: inUsd(gross), netProfitAsset: afterLoan, netProfitUsd: inUsd(afterLoan) - gasCostUsd - input.bid.usd - input.infrastructureUsd,
    priceSource: `${oracle.price(asset.address)!.description}, actualizat ${new Date(oracle.price(asset.address)!.updatedAt * 1000).toISOString()}`,
  };
}
