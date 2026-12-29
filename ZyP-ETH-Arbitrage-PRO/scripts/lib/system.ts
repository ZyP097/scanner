// Publicarea si configurarea sistemului. Scriptul de deployment si testele pe fork folosesc exact aceleasi functii.
import type { HardhatEthers } from "@nomicfoundation/hardhat-ethers/types";
import type { NetworkConfig } from "./config.js";

export interface Owners { admin: string; treasury: string; executor?: string; guardian?: string }

export async function deployContracts(ethers: HardhatEthers, net: NetworkConfig, owners: Owners, adminDelay = net.limits.adminDelaySeconds) {
  const { chainId } = await ethers.provider.getNetwork();
  if (Number(chainId) !== net.chainId) throw new Error(`Retea gresita: ${chainId}, asteptam ${net.chainId}`);
  const uniswapAdapter = await ethers.deployContract("UniswapAdapter", [net.uniswapV3.router]);
  await uniswapAdapter.waitForDeployment();
  const camelotRouters = [net.camelot.v4.router, net.camelot.v3.router, net.camelot.v2.router];
  const camelotAdapter = await ethers.deployContract("CamelotAdapter", camelotRouters);
  await camelotAdapter.waitForDeployment();
  const arbitrage = await ethers.deployContract("ZyPArbitrage", [owners.admin, adminDelay, net.aave.addressesProvider, net.chainlink.sequencerUptimeFeed, owners.treasury]);
  await arbitrage.waitForDeployment();
  return { arbitrage, uniswapAdapter, camelotAdapter };
}

/** Pasii de configurare, in ordine. Contractul ramane oprit: pornirea este o decizie separata a administratorului. */
export function configurationSteps(ethers: HardhatEthers, net: NetworkConfig, c: Awaited<ReturnType<typeof deployContracts>>, owners: Owners) {
  const z = c.arbitrage;
  const steps: { name: string; run: () => Promise<any> }[] = [];
  for (const [symbol, t] of Object.entries(net.tokens)) steps.push({ name: `aproba tokenul ${symbol}`, run: () => z.approveToken(t.address, t.feed, t.heartbeat) });
  steps.push({ name: "aproba adaptorul Uniswap", run: () => z.approveAdapter(c.uniswapAdapter.target, [net.uniswapV3.router]) });
  steps.push({ name: "aproba adaptorul Camelot", run: () => z.approveAdapter(c.camelotAdapter.target, [net.camelot.v4.router, net.camelot.v3.router, net.camelot.v2.router]) });
  steps.push({ name: `slippage maxim ${net.limits.maxSlippageBps} bps`, run: () => z.setMaxSlippage(net.limits.maxSlippageBps) });
  steps.push({ name: `abatere maxima fata de Chainlink ${net.limits.maxPriceDeviationBps} bps`, run: () => z.setMaxPriceDeviation(net.limits.maxPriceDeviationBps) });
  for (const [symbol, l] of Object.entries(net.loanAssets)) {
    const t = net.tokens[symbol], u = (v: string) => ethers.parseUnits(v, t.decimals);
    steps.push({ name: `limite pentru ${symbol}`, run: () => z.setAssetLimits(t.address, u(l.maxLoan), u(l.maxDailyVolume), u(l.minProfit)) });
  }
  if (owners.executor) steps.push({ name: "rolul de executor", run: async () => z.grantRole(await z.EXECUTOR_ROLE(), owners.executor!) });
  if (owners.guardian) steps.push({ name: "rolul de gardian", run: async () => z.grantRole(await z.GUARDIAN_ROLE(), owners.guardian!) });
  return steps;
}
