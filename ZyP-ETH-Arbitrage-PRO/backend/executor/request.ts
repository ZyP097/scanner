import { AbiCoder, keccak256 } from "ethers";
import type { ExecuteRequest, GuardRequest } from "../profit-engine/lens.js";
import { legData } from "../profit-engine/lens.js";
import { minOut } from "../profit-engine/profit.js";
import { word } from "../rpc/multicall.js";
import type { Route } from "../shared/types.js";

/** Acelasi traseu, aceeasi suma si acelasi bloc dau acelasi identificator: a doua executie este respinsa de contract. */
export const opportunityId = (route: Route, amount: bigint, blockNumber: number) => keccak256(AbiCoder.defaultAbiCoder().encode(["string", "uint256", "uint256"], [route.id, amount, blockNumber]));

export function buildRequest(p: { id: string; route: Route; amount: bigint; outs: bigint[]; minProfit: bigint; deadline: number; slippageBps: number; adapters: { uniswap: string; camelot: string }; guards?: GuardRequest[] }): ExecuteRequest {
  return {
    opportunityId: p.id, asset: p.route.asset.address, amount: p.amount, minProfit: p.minProfit, deadline: p.deadline,
    steps: p.route.legs.map((l, i) => ({ adapter: l.pool.dex === "UNISWAP_V3" ? p.adapters.uniswap : p.adapters.camelot, tokenIn: l.tokenIn.address, tokenOut: l.tokenOut.address, quotedOut: p.outs[i], minOut: minOut(p.outs[i], p.slippageBps), data: legData(l) })),
    guards: p.guards ?? [],
  };
}

const ANY = 2n ** 256n - 1n, KIND = { UNISWAP_V3: 0, CAMELOT_V3: 1, CAMELOT_V4: 1, CAMELOT_V2: 2 } as const;
/**
 * Cat se poate misca fiecare fond, in directia care ne strica, pana cand castigul ar cobori sub minimul cerut. Daca alt bot a ajuns primul, contractul
 * se opreste aici, inainte de imprumut: in testele cu fondurile originale costa de noua ori mai putin gas decat o oprire dupa schimburi.
 * words = primul raspuns al fiecarui fond (slot0, globalState sau getReserves); room = castigul de peste minim, ca parte din suma.
 */
export function poolGuards(route: Route, words: (string | null)[], room: number): GuardRequest[] {
  const share = Math.max(1e-6, room / route.legs.length / 2), scale = (v: bigint, k: number) => (v * BigInt(Math.round(k * 1e12))) / 10n ** 12n; // pretul este patratul valorii citite, deci jumatate din abatere
  return route.legs.flatMap((l, i) => {
    const value = word(words[i], 0); if (value === 0n) return [];
    // vanzarea de token0 strica pretul in jos la V3 si V4, iar la V2 creste rezerva de token0
    const floor = (l.tokenIn.address.toLowerCase() === l.pool.token0.address.toLowerCase()) !== (l.pool.dex === "CAMELOT_V2");
    return [{ pool: l.pool.id, kind: KIND[l.pool.dex], min: floor ? scale(value, 1 - share) : 0n, max: floor ? ANY : scale(value, 1 + share) }];
  });
}
