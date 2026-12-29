// Sistemul complet, publicat pe o retea locala cu contracte de proba. Folosit de testele unitare si de securitate.
import { network } from "hardhat";
import type { HardhatEthers } from "@nomicfoundation/hardhat-ethers/types";

export const DAY = 86_400;
export const UNI = 1;
export const CAM = 2;

export async function connect(name: "local" | "lens" = "local") {
  const connection = await network.create({ network: name, chainType: "generic" });
  return { ethers: connection.ethers, helpers: connection.networkHelpers, connection };
}

/** Contractul vazut de alt semnatar. */
export const on = (contract: any, signer: any): any => contract.connect(signer);

export const encodeFee = (ethers: HardhatEthers, fee: number) => ethers.AbiCoder.defaultAbiCoder().encode(["uint24"], [fee]);
export const encodeVersion = (ethers: HardhatEthers, version: number) => ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [version]);

export async function deploySystem(ethers: HardhatEthers) {
  const [admin, executor, guardian, treasury, attacker] = await ethers.getSigners();
  const e18 = (v: string | number) => ethers.parseEther(String(v));
  const e6 = (v: string | number) => ethers.parseUnits(String(v), 6);

  const weth = await ethers.deployContract("MockERC20", ["WETH", 18]);
  const usdc = await ethers.deployContract("MockERC20", ["USDC", 6]);
  const arb = await ethers.deployContract("MockERC20", ["ARB", 18]);
  const ethFeed = await ethers.deployContract("MockFeed", [8, "ETH / USD", 1550_00000000n]);
  const usdcFeed = await ethers.deployContract("MockFeed", [8, "USDC / USD", 1_00000000n]);
  const arbFeed = await ethers.deployContract("MockFeed", [8, "ARB / USD", 50000000n]);
  const sequencer = await ethers.deployContract("MockFeed", [0, "L2 Sequencer Uptime Status Feed", 0n]);

  const provider = await ethers.deployContract("MockAddressesProvider");
  const pool = await ethers.deployContract("MockAavePool", [provider.target]);
  await provider.setPool(pool.target);
  await weth.mint(pool.target, e18(5_000));
  await usdc.mint(pool.target, e6(5_000_000));

  const uni = await ethers.deployContract("MockUniswapRouter");
  const camV3 = await ethers.deployContract("MockCamelotV3Router");
  const camV2 = await ethers.deployContract("MockCamelotV2Router");
  const camV4 = await ethers.deployContract("MockCamelotV4Router");
  for (const r of [uni, camV4, camV3, camV2]) {
    await weth.mint(r.target, e18(1_000_000));
    await usdc.mint(r.target, e6(1_000_000_000));
    await arb.mint(r.target, e18(1_000_000_000));
  }
  // ETH costa 1.550 USDC pe Uniswap si 1.565 pe Camelot V3: diferenta de ~1%, peste toate taxele
  await uni.setPool(weth.target, usdc.target, e18(10_000), e6(15_500_000));
  await camV3.setPool(weth.target, usdc.target, e18(10_000), e6(15_650_000));
  await camV2.setPool(weth.target, usdc.target, e18(1_000), e6(1_580_000));
  await camV4.setPool(weth.target, usdc.target, e18(2_000), e6(3_128_000));
  // ARB: pretul corect este 0,5 USD; pe Camelot este putin mai scump in ETH
  await uni.setPool(usdc.target, arb.target, e6(5_000_000), e18(10_000_000));
  await camV3.setPool(arb.target, weth.target, e18(10_000_000), e18(3_260));

  const zyp = await ethers.deployContract("ZyPArbitrage", [admin.address, 0, provider.target, sequencer.target, treasury.address]);
  const uniAdapter = await ethers.deployContract("UniswapAdapter", [uni.target]);
  const camAdapter = await ethers.deployContract("CamelotAdapter", [camV4.target, camV3.target, camV2.target]);

  await zyp.approveToken(weth.target, ethFeed.target, DAY);
  await zyp.approveToken(usdc.target, usdcFeed.target, DAY);
  await zyp.approveToken(arb.target, arbFeed.target, DAY);
  await zyp.approveAdapter(uniAdapter.target, [uni.target]);
  await zyp.approveAdapter(camAdapter.target, [camV4.target, camV3.target, camV2.target]);
  await zyp.setAssetLimits(weth.target, e18(100), e18(300), e18("0.001"));
  await zyp.setAssetLimits(usdc.target, e6(150_000), e6(400_000), e6(1));
  await zyp.grantRole(await zyp.EXECUTOR_ROLE(), executor.address);
  await zyp.grantRole(await zyp.GUARDIAN_ROLE(), guardian.address);
  await zyp.unpause();

  const routers = { uni, camV4, camV3, camV2 };
  const adapterOf = { uni: uniAdapter.target, camV4: camAdapter.target, camV3: camAdapter.target, camV2: camAdapter.target };
  const dataOf = { uni: encodeFee(ethers, 500), camV4: encodeVersion(ethers, 4), camV3: encodeVersion(ethers, 3), camV2: encodeVersion(ethers, 2) };
  type Venue = keyof typeof routers;

  let counter = 0;
  /** Construieste o cerere cum o face backend-ul: cotatie pentru fiecare schimb, apoi minimul cu slippage-ul ales. */
  async function request(
    route: [Venue, any, any][],
    amount: bigint,
    opts: { slippageBps?: bigint; minProfit?: bigint; deadline?: number; id?: string; guards?: any[] } = {},
  ) {
    let current = amount;
    const steps = [];
    for (const [venue, a, b] of route) {
      const out: bigint = await routers[venue].quoteOut(a.target, b.target, current);
      const minOut = (out * (10_000n - (opts.slippageBps ?? 50n)) + 9_999n) / 10_000n;
      steps.push({ adapter: adapterOf[venue], tokenIn: a.target, tokenOut: b.target, quotedOut: out, minOut, data: dataOf[venue] });
      current = out;
    }
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    return {
      opportunityId: opts.id ?? ethers.id(`oportunitate ${++counter}`),
      asset: route[0][1].target,
      amount,
      minProfit: opts.minProfit ?? (await zyp.assetLimits(route[0][1].target)).minProfit,
      deadline: opts.deadline ?? now + 120,
      steps, guards: opts.guards ?? [],
    };
  }

  const premium = (amount: bigint, bps = 5n) => (amount * bps + 5_000n) / 10_000n;
  const cheapFirst: [Venue, any, any][] = [["camV3", weth, usdc], ["uni", usdc, weth]]; // vinde ETH scump, cumpara ETH ieftin

  return {
    ethers, admin, executor, guardian, treasury, attacker, weth, usdc, arb, ethFeed, usdcFeed, arbFeed, sequencer,
    provider, pool, uni, camV4, camV3, camV2, zyp, uniAdapter, camAdapter, request, premium, cheapFirst, e18, e6,
  };
}
export type System = Awaited<ReturnType<typeof deploySystem>>;
