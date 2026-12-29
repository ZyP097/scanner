import { getAddress, getBytes, hexlify, id, Interface, keccak256, ZeroAddress } from "ethers";
import { loadArtifact, type NetworkConfig } from "../config/network.js";
import type { FailoverProvider } from "../rpc/client.js";
import { addressAt, Multicall } from "../rpc/multicall.js";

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
const adapterAbi = new Interface(["function dexName() view returns (string)", "function routers() view returns (address[])"]), EXECUTOR_ROLE = id("ZYP_EXECUTOR_ROLE");

/** Contractul publicat, citit direct din retea: doua cereri, fiecare dintr-un singur bloc. */
export class ArbitrageContract {
  private readonly abi = new Interface(loadArtifact("ZyPArbitrage").abi);
  private readonly multicall: Multicall;
  /** Contractele nu au proxy si nici selfdestruct: codul verificat o data ramane acelasi. */
  private verifiedCode: string | null = null;
  private readonly verifiedAdapters = new Set<string>();

  constructor(readonly address: string, private readonly provider: FailoverProvider, private readonly net: NetworkConfig) {
    this.address = getAddress(address); this.multicall = new Multicall(provider, net.multicall3);
  }

  private async read(abi: Interface, calls: { target: string; name: string; args?: unknown[] }[]): Promise<any[]> {
    const { results } = await this.multicall.read(calls.map((c) => ({ target: c.target, data: abi.encodeFunctionData(c.name, c.args ?? []) })));
    return calls.map((c, i) => { const raw = results[i]; if (raw === null) throw new Error(`${c.target} nu răspunde la ${c.name}()`); return abi.decodeFunctionResult(c.name, raw); });
  }

  /** Unde pleaca profitul acum. Se citeste inaintea fiecarei trimiteri: administratorul contractului il poate schimba oricand. */
  async recipient(): Promise<string | null> { return addressAt(await this.provider.send("eth_call", [{ to: this.address, data: this.abi.encodeFunctionData("profitRecipient", []) }, "latest"])); }

  async state(executor?: string): Promise<ContractState> {
    const s: ContractState = { address: this.address, hasCode: !!this.verifiedCode, codeMatches: !!this.verifiedCode, codehash: this.verifiedCode, paused: null, executorAuthorized: null, adapters: { uniswap: null, camelot: null }, limits: {}, maxSlippageBps: null, profitRecipient: null, tokensApproved: [], pool: null };
    if (!this.verifiedCode) {
      const artifact = loadArtifact("ZyPArbitrage"), code = await this.provider.getCode(this.address); s.hasCode = code.length > 2; if (!s.hasCode) return s;
      s.codehash = keccak256(code); s.codeMatches = masked(code, artifact.immutableReferences) === masked(artifact.deployedBytecode, artifact.immutableReferences); if (!s.codeMatches) return s;
      this.verifiedCode = s.codehash;
    }
    const target = this.address, { net } = this, assets = Object.keys(net.loanAssets).map((k) => ({ k, args: [net.tokens[k].address] })), one = (name: string, args?: unknown[]) => ({ target, name, args });
    const [paused, slippage, recipient, tokens, adapters, pool, role, ...limits] = await this.read(this.abi, [one("paused"), one("maxSlippageBps"), one("profitRecipient"), one("approvedTokens"), one("approvedAdapters"), one("POOL"), one("hasRole", [EXECUTOR_ROLE, executor ?? ZeroAddress]), ...assets.flatMap(({ args }) => [one("assetLimits", args), one("remainingDailyVolume", args)])]);
    s.paused = paused[0]; s.maxSlippageBps = Number(slippage[0]); s.profitRecipient = recipient[0]; s.tokensApproved = [...tokens[0]]; s.pool = pool[0]; if (executor) s.executorAuthorized = role[0];
    assets.forEach(({ k }, i) => { const l = limits[2 * i]; s.limits[k] = { maxLoan: l.maxLoan, minProfit: l.minProfit, remainingToday: limits[2 * i + 1][0] }; });
    /** Adaptorul are chiar codul compilat din proiect, nu doar numele si routerele lui? */
    const ours = async (a: string, name: "UniswapAdapter" | "CamelotAdapter") => { if (this.verifiedAdapters.has(a)) return true; const x = loadArtifact(name), code = await this.provider.getCode(a), ok = code.length > 2 && masked(code, x.immutableReferences) === masked(x.deployedBytecode, x.immutableReferences); if (ok) this.verifiedAdapters.add(a); return ok; };
    const list = [...adapters[0]] as string[], facts = await this.read(adapterAbi, list.flatMap((a) => [{ target: a, name: "dexName" }, { target: a, name: "routers" }])), key = (l: string[]) => l.map((x) => x.toLowerCase()).join();
    for (const [i, a] of list.entries()) {
      const name = facts[2 * i][0], routers = key([...facts[2 * i + 1][0]]);
      if (name === "Uniswap V3" && routers === key([net.uniswapV3.router]) && (await ours(a, "UniswapAdapter"))) s.adapters.uniswap = a;
      if (name === "Camelot" && routers === key([net.camelot.v4, net.camelot.v3, net.camelot.v2].map((x) => x.router)) && (await ours(a, "CamelotAdapter"))) s.adapters.camelot = a;
    }
    return s;
  }
}
