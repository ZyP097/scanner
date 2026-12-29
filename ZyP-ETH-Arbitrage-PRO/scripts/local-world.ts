// npx hardhat run scripts/local-world.ts
// O retea locala completa, cu chain ID-ul Arbitrum: fonduri originale Uniswap V3 si Algebra (Camelot V3), Aave si Chainlink de proba,
// contractele proiectului publicate si configurate. Pentru teste si pentru modul TEST, fara internet si fara bani.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { network } from "hardhat";
import { deployRealDexes } from "../test/helpers/realDex.js";
import type { NetworkConfig } from "./lib/config.js";
import { configurationSteps, deployContracts } from "./lib/system.js";

const port = Number(process.env.LOCAL_RPC_PORT ?? 8545), out = resolve(process.env.LOCAL_WORLD_FILE ?? "deployments/local.json");
const server = await network.createServer({ network: "local", chainType: "generic", override: { allowUnlimitedContractSize: true } }, "127.0.0.1", port);
await server.listen();
const { ethers } = await network.create({ network: "localhost", chainType: "generic", override: { url: `http://127.0.0.1:${port}` } });
const [admin, executor, guardian, treasury] = await ethers.getSigners(), e18 = (v: number) => ethers.parseEther(String(v)), e6 = (v: number) => ethers.parseUnits(String(v), 6);
const deploy = async (name: string, args: unknown[] = []) => { const c = await ethers.deployContract(name, args); await c.waitForDeployment(); return c; };
const install = async (address: string, name: string) => ethers.provider.send("hardhat_setCode", [address, await ethers.provider.getCode((await deploy(name)).target)]);
const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";
await install(MULTICALL, "MockMulticall3");
await install("0x0000000000000000000000000000000000000064", "MockArbSys");

const weth = await deploy("MockERC20", ["WETH", 18]), usdc = await deploy("MockERC20", ["USDC", 6]), arb = await deploy("MockERC20", ["ARB", 18]);
const feeds = { WETH: await deploy("MockFeed", [8, "ETH / USD", 1550_00000000n]), USDC: await deploy("MockFeed", [8, "USDC / USD", 1_00000000n]), ARB: await deploy("MockFeed", [8, "ARB / USD", 10000000n]) };
const sequencer = await deploy("MockFeed", [0, "L2 Sequencer Uptime Status Feed", 0n]);
const provider = await deploy("MockAddressesProvider"), pool = await deploy("MockAavePool", [provider.target]), dataProvider = await deploy("MockAaveDataProvider", [pool.target]), empty = await deploy("MockEmptyFactory");
await (await provider.setPool(pool.target)).wait();
await (await weth.mint(pool.target, e18(1_000))).wait(); await (await usdc.mint(pool.target, e6(1_000_000))).wait();

const dex = await deployRealDexes(ethers, weth);
await dex.addPool("uni", weth, e18(2_000), usdc, e6(3_100_000), 500);
await dex.addPool("uni", weth, e18(200), usdc, e6(310_000), 3000);
await dex.addPool("cam", weth, e18(500), usdc, e6(775_000));
await dex.addPool("uni", weth, e18(300), arb, e18(4_650_000), 500);
await dex.addPool("cam", arb, e18(2_000_000), usdc, e6(200_000));
await (await dex.camV2.setFactory(empty.target)).wait(); await (await dex.camV4.setFactory(empty.target)).wait();

const token = (c: any, decimals: number, feed: any, description: string) => ({ address: c.target as string, decimals, feed: feed.target as string, feedDescription: description, heartbeat: 90_000 });
const net: NetworkConfig = {
  name: "Retea locala de proba", chainId: 42161, explorer: "http://localhost", nativeSymbol: "ETH", sequencerEndpoint: "http://127.0.0.1:1", multicall3: MULTICALL,
  aave: { addressesProvider: provider.target as string, pool: pool.target as string, dataProvider: dataProvider.target as string }, chainlink: { sequencerUptimeFeed: sequencer.target as string },
  uniswapV3: { factory: dex.uniFactory.target, router: dex.uniRouter.target, feeTiers: [100, 500, 3000, 10000] },
  camelot: { v2: { factory: empty.target as string, router: dex.camV2.target as string }, v3: { factory: dex.algFactory.target, router: dex.camRouter.target }, v4: { factory: empty.target as string, router: dex.camV4.target as string } },
  tokens: { WETH: token(weth, 18, feeds.WETH, "ETH / USD"), USDC: token(usdc, 6, feeds.USDC, "USDC / USD"), ARB: token(arb, 18, feeds.ARB, "ARB / USD") },
  loanAssets: { WETH: { maxLoan: "50", maxDailyVolume: "500", minProfit: "0.0005" }, USDC: { maxLoan: "75000", maxDailyVolume: "750000", minProfit: "0.75" } },
  limits: { maxSlippageBps: 50, maxPriceDeviationBps: 200, adminDelaySeconds: 0 }, sources: {},
};
const owners = { admin: admin.address, treasury: treasury.address, executor: executor.address, guardian: guardian.address };
const c = await deployContracts(ethers, net, owners, 0);
for (const s of configurationSteps(ethers, net, c, owners)) await (await s.run()).wait();
await (await c.arbitrage.unpause()).wait();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ rpc: `http://127.0.0.1:${port}`, contract: c.arbitrage.target, treasury: treasury.address, executor: executor.address, network: net }, null, 2));
writeFileSync(out.replace(/\.json$/, ".network.json"), JSON.stringify(net, null, 2));
console.log(`READY ${out}`);
await server.afterClosed();
