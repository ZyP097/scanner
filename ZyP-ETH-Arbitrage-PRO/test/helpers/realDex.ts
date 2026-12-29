// Fonduri si routere originale, publicate local: Uniswap V3 si Algebra 1.9 cu taxa directionala (codul din spatele Camelot V3).
import { createRequire } from "node:module";
import type { HardhatEthers } from "@nomicfoundation/hardhat-ethers/types";

const require = createRequire(import.meta.url);
const uniCore = (n: string) => require(`@uniswap/v3-core/artifacts/contracts/${n}.sol/${n}.json`);
const uniPeriphery = (n: string) => require(`@uniswap/v3-periphery/artifacts/contracts/${n}.sol/${n}.json`);
const algCore = (n: string) => require(`@cryptoalgebra/v1.9-directional-fee-core/artifacts/contracts/${n}.sol/${n}.json`);
const algPeriphery = (n: string) => require(`@cryptoalgebra/v1.9-directional-fee-periphery/artifacts/contracts/${n}.sol/${n}.json`);

const sqrt = (n: bigint) => { let x = n, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n; } return x; };
/** sqrt(pret)·2^96 pentru raportul amount1/amount0 */
export const sqrtPriceX96 = (amount0: bigint, amount1: bigint) => sqrt((amount1 << 192n) / amount0);

export async function deployRealDexes(ethers: HardhatEthers, weth: any) {
  const [admin] = await ethers.getSigners();
  const make = async (a: { abi: any; bytecode: string }, ...args: any[]) => {
    const c = await new ethers.ContractFactory(a.abi, a.bytecode, admin).deploy(...args);
    await c.waitForDeployment();
    return c as any;
  };
  const uniFactory = await make(uniCore("UniswapV3Factory"));
  const uniRouter = await make(uniPeriphery("SwapRouter"), uniFactory.target, weth.target);
  const uniManager = await make(uniPeriphery("NonfungiblePositionManager"), uniFactory.target, weth.target, ethers.ZeroAddress);

  const deployer = await make(algCore("AlgebraPoolDeployer"));
  const algFactory = await make(algCore("AlgebraFactory"), deployer.target, admin.address);
  await deployer.setFactory(algFactory.target);
  const camRouter = await make(algPeriphery("SwapRouter"), algFactory.target, weth.target, deployer.target);
  const camManager = await make(algPeriphery("NonfungiblePositionManager"), algFactory.target, weth.target, ethers.ZeroAddress, deployer.target);
  const camV2 = await ethers.deployContract("MockCamelotV2Router"), camV4 = await ethers.deployContract("MockCamelotV4Router");

  /** Lichiditate pe tot intervalul, la pretul dat de cele doua sume. */
  async function addPool(dex: "uni" | "cam", a: any, amountA: bigint, b: any, amountB: bigint, fee = 500) {
    const aFirst = BigInt(a.target) < BigInt(b.target);
    const [t0, t1, a0, a1] = aFirst ? [a, b, amountA, amountB] : [b, a, amountB, amountA];
    const m = dex === "uni" ? uniManager : camManager, price = sqrtPriceX96(a0, a1), deadline = 2n ** 40n;
    if (dex === "uni") await m.createAndInitializePoolIfNecessary(t0.target, t1.target, fee, price);
    else await m.createAndInitializePoolIfNecessary(t0.target, t1.target, price);
    await t0.mint(admin.address, a0); await t1.mint(admin.address, a1);
    await t0.approve(m.target, a0); await t1.approve(m.target, a1);
    const spacing = dex === "uni" ? Number(await uniFactory.feeAmountTickSpacing(fee)) : 60;
    const hi = Math.floor(887272 / spacing) * spacing;
    const common = { token0: t0.target, token1: t1.target, tickLower: -hi, tickUpper: hi, amount0Desired: a0, amount1Desired: a1, amount0Min: 0, amount1Min: 0, recipient: admin.address, deadline };
    await m.mint(dex === "uni" ? { ...common, fee } : common);
    return dex === "uni" ? uniFactory.getPool(t0.target, t1.target, fee) : algFactory.poolByPair(t0.target, t1.target);
  }
  return { uniFactory, uniRouter, algFactory, camRouter, camV2, camV4, addPool };
}
