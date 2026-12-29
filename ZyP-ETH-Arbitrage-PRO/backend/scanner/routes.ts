import { chain, legCurve, marginal, marginBps, optimalInput, output, type Curve } from "../price-engine/amm.js";
import type { Leg, Pool, PoolState, Route, RouteEstimate, Strategy, Token } from "../shared/types.js";

const family = (p: Pool) => (p.dex === "UNISWAP_V3" ? "UNISWAP" : "CAMELOT");
export function strategyOf(legs: Leg[]): Strategy {
  if (legs.length === 3) return "TRIANGULAR";
  if (legs.length > 3) return "MULTI_HOP";
  const [a, b] = legs.map((l) => family(l.pool));
  if (a === b) return "MULTI_POOL"; // acelasi DEX, fonduri sau niveluri de taxa diferite
  return a === "UNISWAP" ? "DIRECT" : "REVERSE";
}
export const routeId = (asset: Token, legs: Leg[]) => `${asset.symbol}:${legs.map((l) => `${l.pool.id}${l.tokenIn.address === l.pool.token0.address ? "+" : "-"}`).join(">")}`;
export const pathText = (r: Route) => r.legs[0].tokenIn.symbol + r.legs.map((l) => ` → ${l.tokenOut.symbol} (${l.pool.label})`).join("");

interface Edge { leg: Leg; curve: Curve }

/** Sub aceasta adancime (rezerva virtuala, in dolari) un fond are pret, dar nu are cu ce sa-l sustina: diferenta exista doar pe hartie. */
const MIN_DEPTH_USD = 2_000;
/** Un traseu care ar lasa mai putin de atat dupa comisionul Aave este praf. */
export const MIN_WORTH_USD = 0.005;

/**
 * Toate traseele inchise cu 2, 3 si 4 schimburi care pornesc din tokenurile imprumutate, in ordinea folosului: intai cele
 * care lasa ceva dupa comisionul Aave (dupa suma), apoi cele mai aproape de prag (dupa marja), la urma cele prin fonduri aproape
 * goale sau sub lichiditatea minima ceruta, prin care oricum nu am avea voie sa executam.
 */
export function findRoutes(pools: Pool[], states: Map<string, PoolState>, assets: Token[], loanFee: number, limit = 400, usd: (address: string) => number | null = () => 1, minLiquidityUsd = 0): RouteEstimate[] {
  const out = new Map<string, Map<string, Edge[]>>(), tokens = new Map<string, Token>();
  for (const pool of pools) {
    const s = states.get(pool.id);
    if (!s) continue;
    for (const [tokenIn, tokenOut] of [[pool.token0, pool.token1], [pool.token1, pool.token0]]) {
      tokens.set(tokenIn.address, tokenIn);
      const leg: Leg = { pool, tokenIn, tokenOut }, byOut = out.get(tokenIn.address) ?? new Map<string, Edge[]>();
      out.set(tokenIn.address, byOut);
      byOut.set(tokenOut.address, [...(byOut.get(tokenOut.address) ?? []), { leg, curve: legCurve(leg, s) }]);
    }
  }
  for (const m of out.values()) for (const l of m.values()) l.sort((a, b) => marginal(b.curve) - marginal(a.curve));
  const edges = (a: string, b: string, top = 99) => (out.get(a)?.get(b) ?? []).slice(0, top);
  const results: (RouteEstimate & { tier: number; worth: number })[] = [];
  const depth = new Map(pools.map((p) => { const s = states.get(p.id); return [p.id, s ? Math.max(s.x * (usd(p.token0.address) ?? 0), s.y * (usd(p.token1.address) ?? 0)) : 0] as const; }));
  const add = (asset: Token, path: Edge[]) => {
    const ids = new Set(path.map((e) => e.leg.pool.id));
    if (ids.size !== path.length) return; // un fond nu poate aparea de doua ori
    const t = path.slice(1).reduce((c, e) => chain(c, e.curve), path[0].curve), legs = path.map((e) => e.leg);
    const x = optimalInput(t, loanFee), gross = x ? output(t, x) - x : 0;
    const net = x ? gross - x * loanFee : 0, worth = net * (usd(asset.address) ?? 0), deep = path.every((e) => depth.get(e.leg.pool.id)! >= MIN_DEPTH_USD && e.leg.pool.liquidityUsd >= minLiquidityUsd);
    results.push({ route: { id: routeId(asset, legs), asset, legs, strategy: strategyOf(legs) }, marginBps: marginBps(t), optimalAmount: x, grossProfit: gross, netAfterLoanFee: net, worth, tier: worth >= MIN_WORTH_USD ? 2 : deep ? 1 : 0 });
  };
  for (const asset of assets) {
    const A = asset.address, near = [...(out.get(A)?.keys() ?? [])];
    for (const b of near) {
      for (const e1 of edges(A, b)) for (const e2 of edges(b, A)) add(asset, [e1, e2]);
      for (const c of near) {
        if (c === b) continue;
        for (const e1 of edges(A, b, 3)) for (const e2 of edges(b, c, 3)) for (const e3 of edges(c, A, 3)) add(asset, [e1, e2, e3]);
        for (const d of near) {
          if (d === b || d === c) continue;
          for (const e1 of edges(A, b, 1)) for (const e2 of edges(b, c, 1)) for (const e3 of edges(c, d, 1)) for (const e4 of edges(d, A, 1)) add(asset, [e1, e2, e3, e4]);
        }
      }
    }
  }
  return results.sort((p, q) => q.tier - p.tier || (p.tier === 2 ? q.worth - p.worth : q.marginBps - p.marginBps)).slice(0, limit).map(({ tier: _t, worth: _w, ...e }) => e);
}
