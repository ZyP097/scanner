// Publicarea si configurarea sistemului. Scriptul de deployment si testele pe fork folosesc exact aceleasi functii.
import type { HardhatEthers } from "@nomicfoundation/hardhat-ethers/types";
import type { NetworkConfig } from "./config.js";

export interface Owners { admin: string; treasury: string; executor?: string; guardian?: string }

export async function deployContracts(ethers: HardhatEthers, net: NetworkConfig, owners: Owners, adminDelay = net.limits.adminDelaySeconds) {
  const { chainId } = await ethers.provider.getNetwork();
  if (Number(chainId) !== net.chainId) throw new Error(`Retea gresita: ${chainId}, asteptam ${net.chainId}`);
  const args = constructorArgs(net, owners, adminDelay);
  const uniswapAdapter = await ethers.deployContract("UniswapAdapter", args.uniswapAdapter);
  await uniswapAdapter.waitForDeployment();
  const camelotAdapter = await ethers.deployContract("CamelotAdapter", args.camelotAdapter);
  await camelotAdapter.waitForDeployment();
  const arbitrage = await ethers.deployContract("ZyPArbitrage", args.arbitrage);
  await arbitrage.waitForDeployment();
  return { arbitrage, uniswapAdapter, camelotAdapter };
}

export interface Step { name: string; to: string; data: string; done: () => Promise<boolean>; run: () => Promise<any> }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Pasii de configurare, in ordine. Fiecare stie daca a fost deja facut, deci scriptul poate fi reluat dupa o intrerupere.
 * Contractul ramane oprit: pornirea este o decizie separata a administratorului si nu se afla in aceasta lista.
 */
export function configurationSteps(ethers: HardhatEthers, net: NetworkConfig, c: { arbitrage: any; uniswapAdapter: { target: any }; camelotAdapter: { target: any } }, owners: Owners): Step[] {
  const z = c.arbitrage, to = String(z.target), steps: Step[] = [], uni = String(c.uniswapAdapter.target), cam = String(c.camelotAdapter.target);
  const add = (name: string, fn: string, args: unknown[], done: () => Promise<boolean>) => steps.push({ name, to, data: z.interface.encodeFunctionData(fn, args), done, run: () => z[fn](...args) });
  for (const [symbol, t] of Object.entries(net.tokens)) add(`aproba tokenul ${symbol}`, "approveToken", [t.address, t.feed, t.heartbeat], async () => { if (!(await z.isTokenApproved(t.address))) return false; const i = await z.tokenInfo(t.address); return same(i.feed, t.feed) && Number(i.heartbeat) === t.heartbeat; });
  add("aproba adaptorul Uniswap", "approveAdapter", [uni, [net.uniswapV3.router]], () => z.isAdapterApproved(uni));
  add("aproba adaptorul Camelot", "approveAdapter", [cam, [net.camelot.v4.router, net.camelot.v3.router, net.camelot.v2.router]], () => z.isAdapterApproved(cam));
  add(`slippage maxim ${net.limits.maxSlippageBps} bps`, "setMaxSlippage", [net.limits.maxSlippageBps], async () => Number(await z.maxSlippageBps()) === net.limits.maxSlippageBps);
  add(`abatere maxima fata de Chainlink ${net.limits.maxPriceDeviationBps} bps`, "setMaxPriceDeviation", [net.limits.maxPriceDeviationBps], async () => Number(await z.maxPriceDeviationBps()) === net.limits.maxPriceDeviationBps);
  for (const [symbol, l] of Object.entries(net.loanAssets)) {
    const t = net.tokens[symbol], want = [l.maxLoan, l.maxDailyVolume, l.minProfit].map((v) => ethers.parseUnits(v, t.decimals));
    add(`limite pentru ${symbol}: imprumut ${l.maxLoan}, pe zi ${l.maxDailyVolume}, profit minim ${l.minProfit}`, "setAssetLimits", [t.address, ...want], async () => { const h = await z.assetLimits(t.address); return h.maxLoan === want[0] && h.maxDailyVolume === want[1] && h.minProfit === want[2]; });
  }
  const role = (name: string, id: string, who: string) => add(name, "grantRole", [id, who], () => z.hasRole(id, who));
  if (owners.executor) role("rolul de executor pentru portofelul botului", ethers.id("ZYP_EXECUTOR_ROLE"), owners.executor);
  if (owners.guardian) role("rolul de gardian", ethers.id("ZYP_GUARDIAN_ROLE"), owners.guardian);
  return steps;
}

/** Fisier pentru Safe Transaction Builder: administratorul multisig semneaza toti pasii o data. */
export function safeBatch(chainId: number, name: string, steps: Step[]) {
  return { version: "1.0", chainId: String(chainId), createdAt: Date.now(), meta: { name, description: steps.map((s) => s.name).join("; "), txBuilderVersion: "1.17.1" }, transactions: steps.map((s) => ({ to: s.to, value: "0", data: s.data, contractMethod: null, contractInputsValues: null })) };
}

export interface Deployment { network: string; chainId: number; deployedAt: string; block: number; owners: Owners; adminDelaySeconds: number; contracts: Record<"arbitrage" | "uniswapAdapter" | "camelotAdapter", { address: string; args: unknown[]; tx: string }> }
export const constructorArgs = (net: NetworkConfig, owners: Owners, adminDelay: number) => ({ uniswapAdapter: [net.uniswapV3.router], camelotAdapter: [net.camelot.v4.router, net.camelot.v3.router, net.camelot.v2.router], arbitrage: [owners.admin, adminDelay, net.aave.addressesProvider, net.chainlink.sequencerUptimeFeed, owners.treasury] });
export const CONTRACT_NAMES = { uniswapAdapter: "UniswapAdapter", camelotAdapter: "CamelotAdapter", arbitrage: "ZyPArbitrage" } as const;
export async function attach(ethers: HardhatEthers, d: Deployment) {
  const at = (k: keyof typeof CONTRACT_NAMES) => ethers.getContractAt(CONTRACT_NAMES[k], d.contracts[k].address);
  return { arbitrage: await at("arbitrage"), uniswapAdapter: await at("uniswapAdapter"), camelotAdapter: await at("camelotAdapter") };
}

/** Adresele oamenilor, din mediu. Rolurile sunt separate: daca portofelul botului este furat, hotul nu poate schimba limitele si nici destinatia profitului. */
export function readOwners(ethers: HardhatEthers, env = process.env): Required<Owners> {
  const get = (name: string) => { const v = env[name]?.trim(); if (!v) throw new Error(`Lipseste ${name} (vezi docs/CONFIGURARE-ARBITRUM.md)`); if (!ethers.isAddress(v)) throw new Error(`${name} nu este o adresa valida`); return ethers.getAddress(v); };
  const o = { admin: get("ADMIN_ADDRESS"), treasury: get("TREASURY_ADDRESS"), executor: get("EXECUTOR_ADDRESS"), guardian: get("GUARDIAN_ADDRESS") };
  if (o.executor === o.admin) throw new Error("EXECUTOR_ADDRESS trebuie sa fie alt portofel decat ADMIN_ADDRESS");
  if (o.executor === o.treasury) throw new Error("EXECUTOR_ADDRESS trebuie sa fie alt portofel decat TREASURY_ADDRESS");
  return o;
}
