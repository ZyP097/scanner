// Ce au in comun testele cap-coada: reteaua de proba, asteptarea, un trader care muta pretul si un server RPC care se poarta ca unul public.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Contract, JsonRpcProvider } from "ethers";
import pg from "pg";
import type { NetworkConfig } from "../config/network.js";
import { sleep } from "../shared/util.js";

/** Cheia publica de test nr. 1 din Hardhat; nu are nicio valoare pe retelele reale. */
export const EXECUTOR = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
export const ADMIN = "token-de-administrator-pentru-teste-0123456789", AUTH = { authorization: `Bearer ${ADMIN}` };

export async function until<T>(what: string, f: () => Promise<T> | T, ms = 40_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; await sleep(150)) { const v = await f(); if (v) return v; if (Date.now() > end) assert.fail(`${what}: nu s-a intamplat in ${ms} ms`); }
}

export interface World { rpc: string; contract: string; treasury: string; executor: string; network: NetworkConfig }
export interface Chain { world: World; file: string; rpc: JsonRpcProvider; stop: () => void }

/** Porneste un nod Hardhat cu scriptul cerut (retea locala sau copie a retelei Arbitrum) si asteapta contractele publicate. */
export async function startChain(script: string, port: number, ms = 120_000): Promise<Chain> {
  const file = join(mkdtempSync(join(tmpdir(), "zyp-")), "world.json"), cwd = fileURLToPath(new URL("../../", import.meta.url));
  const node: ChildProcess = spawn("npx", ["hardhat", "run", script], { cwd, env: { ...process.env, LOCAL_RPC_PORT: String(port), LOCAL_WORLD_FILE: file }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const stop = () => { if (node.pid) try { process.kill(-node.pid); } catch { /* deja oprit */ } };
  let out = ""; for (const s of [node.stdout!, node.stderr!]) s.on("data", (d) => (out += d));
  try { await until("reteaua de proba", () => { if (node.exitCode !== null) assert.fail(out.slice(-2_000)); return out.includes("READY"); }, ms); } catch (e) { stop(); throw e; }
  const world: World = JSON.parse(readFileSync(file, "utf8")), rpc = new JsonRpcProvider(world.rpc, 42161, { staticNetwork: true, cacheTimeout: -1 });
  return { world, file, rpc, stop: () => { rpc.destroy(); stop(); } };
}

/** Baza de date goala, ca la prima pornire. */
export async function emptyDatabase(url: string) { const c = new pg.Client({ connectionString: url }); await c.connect(); await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public"); await c.end(); }

export const erc20 = (address: string, by: any) => new Contract(address, ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function mint(address,uint256)", "function deposit() payable", "function transfer(address,uint256) returns (bool)"], by) as any;

/** Un trader vinde tokenIn in fondul Camelot V3 si muta pretul. Pe reteaua locala isi face singur tokenii de proba; pe copie ii are deja. */
export async function trade(chain: Chain, trader: any, tokenIn: string, tokenOut: string, amount: bigint, mint = true) {
  const router = chain.world.network.camelot.v3.router, token = erc20(tokenIn, trader);
  if (mint) await (await token.mint(trader.address, amount)).wait(); await (await token.approve(router, amount)).wait();
  const r = new Contract(router, ["function exactInputSingle((address,address,address,uint256,uint256,uint256,uint160)) returns (uint256)"], trader) as any;
  await (await r.exactInputSingle([tokenIn, tokenOut, trader.address, 2n ** 40n, amount, 0n, 0n], { gasLimit: 5_000_000 })).wait(); // gas fix: botul poate schimba fondul intre estimare si executie
}

/**
 * Un server RPC care se poarta ca unul public: nu are comenzile unui nod de dezvoltare, deci motorul il ia drept reteaua adevarata.
 * Cu only = "eth_sendRawTransaction" se poarta ca sequencerul Arbitrum. Pastreaza tranzactiile semnate pe care le-a primit.
 */
export async function publicRpc(target: string, only?: string): Promise<{ url: string; sent: string[]; close: () => void }> {
  const sent: string[] = [], server: Server = createServer(async (q, r) => {
    let body = ""; for await (const c of q) body += c;
    const m = JSON.parse(body), reply = (x: object) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...x })); };
    if (only ? m.method !== only : /^(hardhat|evm|anvil|debug)_|^eth_(accounts|sendTransaction|sign)/.test(m.method)) return reply({ error: { code: -32601, message: `the method ${m.method} does not exist/is not available` } });
    if (m.method === "web3_clientVersion") return reply({ result: "nitro/v3/linux-amd64" });
    if (m.method === "eth_sendRawTransaction" && m.params[0] !== "0x") sent.push(m.params[0]);
    const a = await fetch(target, { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => null);
    if (!a) return reply({ error: { code: -32000, message: "nodul nu raspunde" } }); r.setHeader("content-type", "application/json"); r.end(await a.text());
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, sent, close: () => { server.closeAllConnections(); server.close(); } };
}
