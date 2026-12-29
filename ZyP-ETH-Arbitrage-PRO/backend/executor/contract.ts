import { Contract, getAddress, getBytes, hexlify, keccak256, type Provider } from "ethers";
import { loadArtifact, type NetworkConfig } from "../config/network.js";

/** Codul fara valorile fixate la deployment, ca sa poata fi comparat cu ce am compilat noi. */
function masked(code: string, refs: Record<string, { start: number; length: number }[]> = {}): string {
  const b = getBytes(code);
  for (const list of Object.values(refs)) for (const { start, length } of list) b.fill(0, start, start + length);
  return keccak256(hexlify(b));
}

export interface ContractState {
  address: string; hasCode: boolean; codeMatches: boolean; codehash: string | null; paused: boolean | null; executorAuthorized: boolean | null; adapters: { uniswap: string | null; camelot: string | null };
  limits: Record<string, { maxLoan: bigint; minProfit: bigint; remainingToday: bigint }>; maxSlippageBps: number | null; profitRecipient: string | null; tokensApproved: string[]; pool: string | null;
}

/** Contractul publicat, citit direct din retea. */
export class ArbitrageContract {
  readonly contract: Contract;
  constructor(readonly address: string, private readonly provider: Provider, private readonly net: NetworkConfig) {
    this.address = getAddress(address);
    this.contract = new Contract(this.address, loadArtifact("ZyPArbitrage").abi, provider);
  }

  async state(executor?: string): Promise<ContractState> {
    const c = this.contract, artifact = loadArtifact("ZyPArbitrage"), code = await this.provider.getCode(this.address);
    const s: ContractState = { address: this.address, hasCode: code.length > 2, codeMatches: false, codehash: code.length > 2 ? keccak256(code) : null, paused: null, executorAuthorized: null, adapters: { uniswap: null, camelot: null }, limits: {}, maxSlippageBps: null, profitRecipient: null, tokensApproved: [], pool: null };
    if (!s.hasCode) return s;
    s.codeMatches = masked(code, artifact.immutableReferences) === masked(artifact.deployedBytecode, artifact.immutableReferences);
    if (!s.codeMatches) return s;
    const [paused, slippage, recipient, tokens, adapters, pool] = await Promise.all([c.paused(), c.maxSlippageBps(), c.profitRecipient(), c.approvedTokens(), c.approvedAdapters(), c.POOL()]);
    s.paused = paused; s.maxSlippageBps = Number(slippage); s.profitRecipient = recipient; s.tokensApproved = [...tokens]; s.pool = pool;
    if (executor) s.executorAuthorized = await c.hasRole(await c.EXECUTOR_ROLE(), executor);
    for (const a of adapters as string[]) {
      const adapter = new Contract(a, ["function dexName() view returns (string)", "function routers() view returns (address[])"], this.provider), name = await adapter.dexName(), routers = [...(await adapter.routers())].map((r: string) => r.toLowerCase()).join();
      const n = this.net;
      if (name === "Uniswap V3" && routers === n.uniswapV3.router.toLowerCase()) s.adapters.uniswap = a;
      if (name === "Camelot" && routers === [n.camelot.v4, n.camelot.v3, n.camelot.v2].map((x) => x.router.toLowerCase()).join()) s.adapters.camelot = a;
    }
    for (const symbol of Object.keys(n(this.net).loanAssets)) {
      const t = this.net.tokens[symbol], [l, remaining] = await Promise.all([c.assetLimits(t.address), c.remainingDailyVolume(t.address)]);
      s.limits[symbol] = { maxLoan: l.maxLoan, minProfit: l.minProfit, remainingToday: remaining };
    }
    return s;
  }
}
const n = (x: NetworkConfig) => x;
