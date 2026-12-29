import type { NetworkConfig } from "../config/network.js";
import { virtualReserves } from "../price-engine/amm.js";
import type { Oracle } from "../price-engine/oracle.js";
import { addressAt, pad, word, type Call, type Multicall } from "../rpc/multicall.js";
import type { Dex, Pool, PoolState, Token } from "../shared/types.js";
import { toNumber } from "../shared/util.js";

const SEL = { getPool: "0x1698ee82", poolByPair: "0xd9a641e1", getPair: "0xe6a43905", slot0: "0x3850c7bd", liquidity: "0x1a686502", globalState: "0xe76c01e4", fee: "0xddca3f43", reserves: "0x0902f1ac", stable: "0x9e548b7f", balanceOf: "0x70a08231" };
const NAMES: Record<Dex, string> = { UNISWAP_V3: "Uniswap V3", CAMELOT_V2: "Camelot V2", CAMELOT_V3: "Camelot V3", CAMELOT_V4: "Camelot V4" };

/** Gaseste toate fondurile dintre tokenurile aprobate, intreband direct fabricile oficiale. */
export async function discoverPools(net: NetworkConfig, multicall: Multicall, oracle: Oracle, minUsd: number): Promise<Pool[]> {
  const tokens = Object.values(net.tokens), wanted: { dex: Dex; a: Token; b: Token; fee?: number; call: Call }[] = [];
  for (let i = 0; i < tokens.length; i++) for (let j = i + 1; j < tokens.length; j++) {
    const [a, b] = BigInt(tokens[i].address) < BigInt(tokens[j].address) ? [tokens[i], tokens[j]] : [tokens[j], tokens[i]], ab = pad(a.address) + pad(b.address);
    for (const fee of net.uniswapV3.feeTiers) wanted.push({ dex: "UNISWAP_V3", a, b, fee, call: { target: net.uniswapV3.factory, data: SEL.getPool + ab + pad(fee) } });
    wanted.push({ dex: "CAMELOT_V2", a, b, call: { target: net.camelot.v2.factory, data: SEL.getPair + ab } });
    wanted.push({ dex: "CAMELOT_V3", a, b, call: { target: net.camelot.v3.factory, data: SEL.poolByPair + ab } });
    wanted.push({ dex: "CAMELOT_V4", a, b, call: { target: net.camelot.v4.factory, data: SEL.poolByPair + ab } });
  }
  const found = await multicall.readMany(wanted.map((w) => w.call)), pools: Pool[] = [];
  wanted.forEach((w, i) => {
    const id = addressAt(found[i]);
    if (id) pools.push({ id, dex: w.dex, feeTier: w.fee, token0: w.a, token1: w.b, liquidityUsd: 0, label: NAMES[w.dex] + (w.fee ? ` ${(w.fee / 10_000).toLocaleString("ro-RO")}%` : "") });
  });
  // perechile "stabile" Camelot V2 folosesc alta formula de pret; le lasam deoparte
  const stable = await multicall.readMany(pools.map((p) => ({ target: p.id, data: p.dex === "CAMELOT_V2" ? SEL.stable : SEL.liquidity })));
  const usable = pools.filter((p, i) => p.dex !== "CAMELOT_V2" || word(stable[i], 0) === 0n);
  await refreshLiquidity(usable, multicall, oracle);
  return usable.filter((p) => p.liquidityUsd >= minUsd).sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}

export async function refreshLiquidity(pools: Pool[], multicall: Multicall, oracle: Oracle): Promise<void> {
  const r = await multicall.readMany(pools.flatMap((p) => [p.token0, p.token1].map((t) => ({ target: t.address, data: SEL.balanceOf + pad(p.id) }))));
  pools.forEach((p, i) => {
    p.liquidityUsd = [p.token0, p.token1].reduce((sum, t, k) => sum + toNumber(word(r[2 * i + k], 0), t.decimals) * (oracle.usd(t.address) ?? 0), 0);
  });
}

export function stateCalls(p: Pool): Call[] {
  switch (p.dex) {
    case "UNISWAP_V3": return [{ target: p.id, data: SEL.slot0 }, { target: p.id, data: SEL.liquidity }];
    case "CAMELOT_V3": return [{ target: p.id, data: SEL.globalState }, { target: p.id, data: SEL.liquidity }];
    case "CAMELOT_V4": return [{ target: p.id, data: SEL.globalState }, { target: p.id, data: SEL.liquidity }, { target: p.id, data: SEL.fee }];
    case "CAMELOT_V2": return [{ target: p.id, data: SEL.reserves }];
  }
}

export function parseState(p: Pool, r: (string | null)[]): PoolState | null {
  if (!r[0]) return null;
  if (p.dex === "CAMELOT_V2") {
    const x = toNumber(word(r[0], 0), p.token0.decimals), y = toNumber(word(r[0], 1), p.token1.decimals);
    return x > 0 && y > 0 ? { x, y, feeXY: Number(word(r[0], 2)) / 1e5, feeYX: Number(word(r[0], 3)) / 1e5 } : null;
  }
  const v = r[1] ? virtualReserves(word(r[0], 0), word(r[1], 0), p.token0.decimals, p.token1.decimals) : null;
  if (!v) return null;
  if (p.dex === "UNISWAP_V3") return { ...v, feeXY: p.feeTier! / 1e6, feeYX: p.feeTier! / 1e6 };
  if (p.dex === "CAMELOT_V3") return { ...v, feeXY: Number(word(r[0], 2)) / 1e6, feeYX: Number(word(r[0], 3)) / 1e6 };
  const fee = Number(r[2] ? word(r[2], 0) : word(r[0], 2)) / 1e6;
  return { ...v, feeXY: fee, feeYX: fee };
}
/** Cat token1 primesti pentru un token0, fara taxa. */
export const spotPrice = (s: PoolState) => s.y / s.x;
