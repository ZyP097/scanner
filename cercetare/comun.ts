// Unelte comune pentru cercetare. Numai citire: niciun wallet, nicio cheie, nicio tranzactie.
import { existsSync, readFileSync } from "node:fs";
import { Interface } from "ethers";
import type { NetworkConfig } from "../ZyP-ETH-Arbitrage-PRO/backend/config/network.js";
import { Multicall, type Call } from "../ZyP-ETH-Arbitrage-PRO/backend/rpc/multicall.js";

export const PUBLIC = (process.env.RPC_URLS || "https://arb1.arbitrum.io/rpc,https://arbitrum.drpc.org,https://arbitrum-one.public.blastapi.io,https://arbitrum-one-public.nodies.app,https://arbitrum-one-rpc.publicnode.com,https://arbitrum-one.rpc.sentio.xyz").split(",").map((u) => u.trim()).filter(Boolean);
export const WS_URL = process.env.WS_RPC_URL ?? "wss://arbitrum-one-rpc.publicnode.com";
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const FINAL = /revert|out of gas|insufficient funds|invalid opcode|intrinsic gas/i;
const BEHIND = /header not found|block not found|unknown block|not found|out of range|missing trie|state .*(unavailable|discarded|not available)|no state|cannot query|after last accepted|greater than|ahead|pruned|historical|unsupported block|requested block/i;

interface Server { url: string; host: string; off: number; fails: number; ok: number; bad: number; behind: number; ms: number; noOverride: boolean; empty: number; last: string }

/** Cererile pleaca pe rand la mai multe servere publice; un server care refuza ia o pauza. Aceeasi interfata ca furnizorul motorului (send, callWithOverride). */
export class Rotation {
  readonly servers: Server[]; private turn = 0; retries = 0; failed = 0;
  constructor(urls = PUBLIC, private readonly timeoutMs = 5_000) { this.servers = urls.map((url) => ({ url, host: new URL(url).host, off: 0, fails: 0, ok: 0, bad: 0, behind: 0, ms: 0, noOverride: false, empty: 0, last: "" })); }

  async send(method: string, params: unknown[], tries = 10, override = false): Promise<any> {
    let last = "niciun server", id = ++this.turn;
    for (let k = 0; k < tries; k++) {
      const able = this.servers.filter((s) => !override || !s.noOverride); if (!able.length) break;
      const soonest = Math.min(...able.map((s) => s.off)) - Date.now(); if (soonest > 0) await sleep(Math.min(4_000, soonest) + Math.random() * 60); // toate sunt in pauza: asteptam, nu insistam
      const now = Date.now(), up = able.filter((s) => s.off <= now), list = up.length ? up : able, s = list[(id + k) % list.length];
      if (k) this.retries++;
      const t = performance.now();
      try {
        const r = await fetch(s.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }), signal: AbortSignal.timeout(this.timeoutMs) });
        const text = await r.text(); let j: any; try { j = JSON.parse(text); } catch { throw new Error(`HTTP ${r.status}`); }
        if (j.error) {
          const why = JSON.stringify(j.error);
          if (BEHIND.test(why)) { s.behind++; s.last = String(j.error.message).slice(0, 80); last = s.last; await sleep(80 + 60 * k); continue; }
          if (FINAL.test(why)) { const e: any = new Error(j.error.message ?? why); e.final = true; e.data = j.error.data; throw e; }
          throw new Error(j.error.message ?? `HTTP ${r.status}`);
        }
        if (j.result === undefined || (method === "eth_call" && j.result === "0x")) { if (override && ++s.empty >= 5) s.noOverride = true; throw new Error(`raspuns gol${override ? " la cod imprumutat" : ""}`); }
        s.fails = 0; s.ok++; if (override) s.empty = 0; s.ms = s.ms ? s.ms * 0.9 + (performance.now() - t) * 0.1 : performance.now() - t; return j.result;
      } catch (e: any) {
        if (e.final) throw e;
        s.bad++; s.fails++; s.last = String(e.message).slice(0, 80); last = `${s.host}: ${s.last}`; s.off = Date.now() + Math.min(15_000, 200 * 2 ** Math.min(7, s.fails));
      }
    }
    this.failed++; throw new Error(`toate serverele au esuat: ${last}`);
  }
  callWithOverride(tx: object, block: string, overrides: object) { return this.send("eth_call", [tx, block, overrides], 14, true); }
  report() { return this.servers.map((s) => `${s.host}: ${s.ok} ok, ${s.bad} esuate, ${s.behind} in urma, ${s.ms.toFixed(0)} ms${s.noOverride ? ", fara cod imprumutat" : ""}${s.last ? ` (${s.last})` : ""}`).join("\n  "); }
}

export const hex = (n: number | bigint) => "0x" + BigInt(n).toString(16);

/** Citiri cu ABI scris de mana, toate din acelasi bloc. Un apel care esueaza da null. */
export class Reader {
  private readonly cache = new Map<string, Interface>();
  constructor(readonly multicall: Multicall) {}
  private abi(f: string) { let i = this.cache.get(f); if (!i) this.cache.set(f, (i = new Interface([`function ${f}`]))); return i; }
  async read(calls: [target: string, fragment: string, args?: unknown[]][], block: number): Promise<any[]> {
    const raw: (string | null)[] = [], list: Call[] = calls.map(([target, f, args]) => ({ target, data: this.abi(f).encodeFunctionData(this.abi(f).fragments[0] as any, args ?? []) }));
    for (let i = 0; i < list.length; i += 300) raw.push(...(await this.multicall.read(list.slice(i, i + 300), block)).results);
    return raw.map((r, i) => { if (!r) return null; try { const d = this.abi(calls[i][1]).decodeFunctionResult(this.abi(calls[i][1]).fragments[0] as any, r); return d.length === 1 ? d[0] : d; } catch { return null; } });
  }
}

export function artifact(name: string): { abi: any[]; deployedBytecode: string } {
  const u = new URL(`../ZyP-ETH-Arbitrage-PRO/artifacts/contracts/cercetare/${name}.sol/${name}.json`, import.meta.url);
  if (!existsSync(u)) throw new Error(`lipseste ${name}: ruleaza cercetare/run.sh`);
  return JSON.parse(readFileSync(u, "utf8"));
}

/** Adresele oficiale pe Arbitrum One. Sursa fiecareia este in raport. */
export const LENDERS = {
  morpho: "0x6c247b1F6182318877311737BaC0844bAa518F5e", // docs.morpho.org/developers/contracts/addresses
  midnight: "0xD2bBF921881c5BeF86D6181EaEd3da7c4661ccfE", // docs.morpho.org/developers/contracts/addresses
  balancerV3: "0xbA1333333333a1BA1108E8412f11850A5C319bA9", // balancer/balancer-deployments, 20241204-v3-vault
  balancerV2: "0xBA12222222228d8Ba445958a75a0704d566BF2C8", // balancer/balancer-deployments, 20210418-vault
  uniswapV4: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32", // Uniswap/sdks, sdk-core/src/addresses.ts
  eulerFactory: "0x78Df1CF5bf06a7f27f2ACc580B934238C1b80D50", // euler-xyz/euler-interfaces, addresses/42161
  dolomite: "0x6Bd780E7fDf01D77e4d475c821f1e7AE05409072", // dolomite-exchange/dolomite-margin, migrations/deployed.json
};

export const LENS = "0x51b51b51b51b51b51b51b51b51b51b51b51b51b6", CALLER = "0x7d3a1c5e92b04f68d1e7a3c4b5f60829d4e1c7a6";
export const camelotOf = (n: NetworkConfig) => [n.camelot.v4.router, n.camelot.v3.router, n.camelot.v2.router];
