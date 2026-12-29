import { AbiCoder, keccak256 } from "ethers";
import type { ExecuteRequest } from "../profit-engine/lens.js";
import { legData } from "../profit-engine/lens.js";
import { minOut } from "../profit-engine/profit.js";
import type { Route } from "../shared/types.js";

/** Acelasi traseu, aceeasi suma si acelasi bloc dau acelasi identificator: a doua executie este respinsa de contract. */
export const opportunityId = (route: Route, amount: bigint, blockNumber: number) => keccak256(AbiCoder.defaultAbiCoder().encode(["string", "uint256", "uint256"], [route.id, amount, blockNumber]));

export function buildRequest(p: { id: string; route: Route; amount: bigint; outs: bigint[]; minProfit: bigint; deadline: number; slippageBps: number; adapters: { uniswap: string; camelot: string } }): ExecuteRequest {
  return {
    opportunityId: p.id, asset: p.route.asset.address, amount: p.amount, minProfit: p.minProfit, deadline: p.deadline,
    steps: p.route.legs.map((l, i) => ({ adapter: l.pool.dex === "UNISWAP_V3" ? p.adapters.uniswap : p.adapters.camelot, tokenIn: l.tokenIn.address, tokenOut: l.tokenOut.address, quotedOut: p.outs[i], minOut: minOut(p.outs[i], p.slippageBps), data: legData(l) })),
  };
}
