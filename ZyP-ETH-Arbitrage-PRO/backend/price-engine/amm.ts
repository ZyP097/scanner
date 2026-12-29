import type { Leg, PoolState } from "../shared/types.js";

/**
 * Un schimb, sau mai multe la rand, ca functie de suma: iesire = a·x / (b + c·x).
 * Exact pentru produs constant (V2); pentru lichiditate concentrata (V3, V4) este exact cat timp pretul ramane in
 * intervalul curent. De aceea formula doar propune marimea, iar decizia se ia pe simularea contractului real.
 */
export interface Curve { a: number; b: number; c: number }

export function legCurve(leg: Leg, s: PoolState): Curve {
  const forward = leg.tokenIn.address === leg.pool.token0.address;
  const keep = 1 - (forward ? s.feeXY : s.feeYX), [rIn, rOut] = forward ? [s.x, s.y] : [s.y, s.x];
  return { a: keep * rOut, b: rIn, c: keep };
}
export const chain = (l: Curve, m: Curve): Curve => ({ a: l.a * m.a, b: l.b * m.b, c: m.b * l.c + m.c * l.a });
export const output = (t: Curve, x: number) => (t.a * x) / (t.b + t.c * x);
/** Pretul marginal dupa taxe: cat iese pentru prima unitate. */
export const marginal = (t: Curve) => t.a / t.b;
export const marginBps = (t: Curve) => (t.a / t.b - 1) * 10_000;
/** Suma care maximizeaza iesire(x) - x·(1 + comision). Zero daca nici prima unitate nu acopera comisionul. */
export function optimalInput(t: Curve, loanFee: number): number {
  const x = (Math.sqrt((t.a * t.b) / (1 + loanFee)) - t.b) / t.c;
  return Number.isFinite(x) && x > 0 ? x : 0;
}
/** Cat se strica pretul la suma x fata de prima unitate, in puncte de baza. */
export const impactBps = (t: Curve, x: number) => (1 - output(t, x) / (x * marginal(t))) * 10_000;

/** Rezerve virtuale din radicalul pretului si lichiditate (Uniswap V3, Algebra). */
export function virtualReserves(sqrtPriceX96: bigint, liquidity: bigint, decimals0: number, decimals1: number): { x: number; y: number } | null {
  const s = Number(sqrtPriceX96) / 2 ** 96, l = Number(liquidity);
  if (!(s > 0) || !(l > 0)) return null;
  return { x: l / s / 10 ** decimals0, y: (l * s) / 10 ** decimals1 };
}
