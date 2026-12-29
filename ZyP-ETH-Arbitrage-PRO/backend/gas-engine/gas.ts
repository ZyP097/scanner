import { Interface, getBytes } from "ethers";
import type { FailoverProvider } from "../rpc/client.js";

const NODE = "0x00000000000000000000000000000000000000C8"; // NodeInterface: exista doar prin RPC-urile Arbitrum
const abi = new Interface(["function gasEstimateL1Component(address to,bool contractCreation,bytes data) view returns (uint64 gasEstimateForL1,uint256 baseFee,uint256 l1BaseFeeEstimate)"]);

export interface GasEstimate { units: bigint; l1Units: bigint; priceWei: bigint; costWei: bigint; source: string }

/** Pe Arbitrum gasul are doua parti: executia pe L2 si publicarea datelor pe Ethereum. Le citim pe amandoua din retea. */
export class GasEngine {
  private price = 0n;
  private at = 0;
  /** Ora ultimului bloc citit; termenul limita al tranzactiilor se socoteste dupa ora retelei, nu doar dupa a noastra. */
  blockTime = 0;

  constructor(private readonly provider: FailoverProvider) {}

  async gasPrice(maxAgeMs = 2_000): Promise<bigint> {
    if (Date.now() - this.at > maxAgeMs) {
      // pretul de baza al blocului; oferta pentru ordine se adauga separat (mev-protection/auction.ts)
      const block = await this.provider.send("eth_getBlockByNumber", ["latest", false]);
      this.price = BigInt(block.baseFeePerGas ?? (await this.provider.send("eth_gasPrice", []))); this.blockTime = Number(block.timestamp); this.at = Date.now();
    }
    return this.price;
  }
  get lastPriceWei() { return this.price; }

  /** Gasul pentru date, in unitati L2. Zero pe un fork local, unde componenta L1 nu exista. */
  async l1Units(to: string, data: string): Promise<bigint> {
    try {
      const raw = await this.provider.send("eth_call", [{ to: NODE, data: abi.encodeFunctionData("gasEstimateL1Component", [to, false, data]) }, "latest"]);
      return raw === "0x" ? 0n : BigInt(abi.decodeFunctionResult("gasEstimateL1Component", raw)[0]);
    } catch { return 0n; }
  }

  static intrinsic(data: string): bigint {
    let zero = 0, other = 0;
    for (const b of getBytes(data)) if (b) other++; else zero++;
    return 21_000n + BigInt(zero * 4 + other * 16);
  }

  /** execution este gasul masurat de simulator, in interiorul contractului; simularea poate rula in acelasi timp cu celelalte citiri. */
  async estimate(to: string, data: string, execution: bigint | Promise<bigint>): Promise<GasEstimate> {
    const [priceWei, l1Units, executionGas] = await Promise.all([this.gasPrice(), this.l1Units(to, data), execution]);
    const units = executionGas + GasEngine.intrinsic(data) + l1Units;
    return { units, l1Units, priceWei, costWei: units * priceWei, source: "baseFeePerGas și NodeInterface.gasEstimateL1Component" };
  }
}
