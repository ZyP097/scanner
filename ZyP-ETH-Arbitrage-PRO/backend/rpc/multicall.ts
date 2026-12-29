import { Interface } from "ethers";
import type { FailoverProvider } from "./client.js";

const abi = new Interface(["function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])"]);
const ARB_SYS = "0x0000000000000000000000000000000000000064", ARB_BLOCK = "0xa3b1b31d"; // pe Arbitrum block.number este al Ethereum; numarul real vine de la ArbSys
export interface Call { target: string; data: string }

/** Multe citiri intr-o singura cerere, deci toate din acelasi bloc. */
export class Multicall {
  constructor(private readonly provider: FailoverProvider, private readonly address: string, private readonly arbSys = true) {}

  async read(calls: Call[], block: string | number = "latest", avoid?: string): Promise<{ blockNumber: number | null; results: (string | null)[]; host: string }> {
    const all = this.arbSys ? [{ target: ARB_SYS, data: ARB_BLOCK }, ...calls] : calls;
    const data = abi.encodeFunctionData("aggregate3", [all.map((c) => ({ target: c.target, allowFailure: true, callData: c.data }))]);
    const { result: raw, host } = await this.provider.ask("eth_call", [{ to: this.address, data }, typeof block === "number" ? "0x" + block.toString(16) : block], avoid);
    const out = (abi.decodeFunctionResult("aggregate3", raw)[0] as { success: boolean; returnData: string }[]).map((r) => (r.success && r.returnData.length > 2 ? r.returnData : null));
    if (!this.arbSys) return { blockNumber: null, results: out, host };
    const first = out.shift();
    return { blockNumber: first ? Number(BigInt(first)) : null, results: out, host };
  }

  /** Imparte listele lungi; fiecare parte poate fi din alt bloc, deci doar pentru date care se schimba rar. */
  async readMany(calls: Call[], size = 400): Promise<(string | null)[]> {
    const parts: Call[][] = [];
    for (let i = 0; i < calls.length; i += size) parts.push(calls.slice(i, i + size));
    return (await Promise.all(parts.map((p) => this.read(p)))).flatMap((r) => r.results);
  }
}
export const word = (hex: string | null, i: number): bigint => (hex && hex.length >= 66 + 64 * i ? BigInt("0x" + hex.slice(2 + 64 * i, 66 + 64 * i)) : 0n);
export const addressAt = (hex: string | null, i = 0): string | null => { if (!hex || hex.length < 66 + 64 * i) return null; const a = "0x" + hex.slice(26 + 64 * i, 66 + 64 * i); return /^0x0+$/.test(a) ? null : a; };
export const pad = (v: string | bigint | number) => (typeof v === "string" ? v.toLowerCase().replace(/^0x/, "") : v.toString(16)).padStart(64, "0");
