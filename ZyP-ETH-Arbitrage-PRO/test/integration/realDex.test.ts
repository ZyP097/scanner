import { expect } from "chai";
import hre from "hardhat";
import { connect, encodeFee, encodeVersion, DAY } from "../helpers/system.js";
import { deployRealDexes } from "../helpers/realDex.js";

const { ethers, helpers } = await connect();
const e18 = (v: string | number) => ethers.parseEther(String(v)), e6 = (v: string | number) => ethers.parseUnits(String(v), 6);
const LENS = "0x51b51b51b51b51b51b51b51b51b51b51b51b51b5";

async function fixture() {
  const [admin, executor, treasury] = await ethers.getSigners();
  const weth = await ethers.deployContract("MockERC20", ["WETH", 18]), usdc = await ethers.deployContract("MockERC20", ["USDC", 6]);
  const ethFeed = await ethers.deployContract("MockFeed", [8, "ETH / USD", 1550_00000000n]), usdcFeed = await ethers.deployContract("MockFeed", [8, "USDC / USD", 1_00000000n]);
  const sequencer = await ethers.deployContract("MockFeed", [0, "sequencer", 0n]);
  const provider = await ethers.deployContract("MockAddressesProvider"), pool = await ethers.deployContract("MockAavePool", [provider.target]);
  await provider.setPool(pool.target); await weth.mint(pool.target, e18(1_000)); await usdc.mint(pool.target, e6(1_000_000));
  const dex = await deployRealDexes(ethers, weth);
  await dex.addPool("uni", weth, e18(2_000), usdc, e6(3_100_000));  // 1.550 USDC
  await dex.addPool("cam", weth, e18(2_000), usdc, e6(3_131_000));  // 1.565,5 USDC
  const zyp = await ethers.deployContract("ZyPArbitrage", [admin.address, 0, provider.target, sequencer.target, treasury.address]);
  const uniAdapter = await ethers.deployContract("UniswapAdapter", [dex.uniRouter.target]);
  const camAdapter = await ethers.deployContract("CamelotAdapter", [dex.camV4.target, dex.camRouter.target, dex.camV2.target]);
  await zyp.approveToken(weth.target, ethFeed.target, DAY); await zyp.approveToken(usdc.target, usdcFeed.target, DAY);
  await zyp.approveAdapter(uniAdapter.target, [dex.uniRouter.target]); await zyp.approveAdapter(camAdapter.target, [dex.camV4.target, dex.camRouter.target, dex.camV2.target]);
  await zyp.setAssetLimits(weth.target, e18(100), e18(300), 1n); await zyp.setAssetLimits(usdc.target, e6(100_000), e6(300_000), 1n);
  await zyp.grantRole(await zyp.EXECUTOR_ROLE(), executor.address); await zyp.unpause();
  const net = { addressesProvider: provider.target, sequencerFeed: sequencer.target, uniswapRouter: dex.uniRouter.target, camelotV4Router: dex.camV4.target, camelotV3Router: dex.camRouter.target, camelotV2Router: dex.camV2.target };
  const tokens = [{ token: weth.target, feed: ethFeed.target, heartbeat: DAY }, { token: usdc.target, feed: usdcFeed.target, heartbeat: DAY }];
  return { admin, executor, treasury, weth, usdc, provider, pool, dex, zyp, uniAdapter, camAdapter, net, tokens };
}

/** Exact calea folosita de backend: codul simulatorului este imprumutat unui eth_call, nimic nu se publica. */
async function lensCall(name: "quote" | "simulate", args: any[], from: string) {
  const a = await hre.artifacts.readArtifact("SimulationLens"), i = new ethers.Interface(a.abi);
  const raw = await ethers.provider.send("eth_call", [{ from, to: LENS, data: i.encodeFunctionData(name, args), gas: "0x2faf080" }, "latest", { [LENS]: { code: a.deployedBytecode } }]);
  return i.decodeFunctionResult(name, raw);
}

describe("Integrare cu fondurile originale Uniswap V3 si Algebra (Camelot V3)", () => {
  it("simulatorul da exact rezultatul pe care il obtine apoi tranzactia reala", async () => {
    const f = await helpers.loadFixture(fixture), amount = e18(4);
    const hops = [
      { dex: 1, tokenIn: f.weth.target, tokenOut: f.usdc.target, data: encodeVersion(ethers, 3) },
      { dex: 0, tokenIn: f.usdc.target, tokenOut: f.weth.target, data: encodeFee(ethers, 500) },
    ];
    const [quotes] = await lensCall("quote", [f.net, [hops], [f.weth.target], [amount]], f.executor.address);
    const q = quotes[0];
    expect(q.ok).to.equal(true);
    expect(q.premium).to.equal(amount * 5n / 10_000n);
    const expected = q.outs[1] - amount - q.premium;
    expect(expected).to.be.greaterThan(0n);

    const min = (v: bigint) => (v * 9_950n + 9_999n) / 10_000n;
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    const request = (adapters: any[]) => ({
      opportunityId: ethers.id("integrare"), asset: f.weth.target, amount, minProfit: 1n, deadline: now + 120,
      steps: hops.map((h, i) => ({ adapter: adapters[i], tokenIn: h.tokenIn, tokenOut: h.tokenOut, quotedOut: q.outs[i], minOut: min(q.outs[i]), data: h.data })),
    });
    const limits = { maxSlippageBps: 50, maxPriceDeviationBps: 200, minProfit: 1n };
    const one = ethers.zeroPadValue("0x01", 20), two = ethers.zeroPadValue("0x02", 20);
    const [sim] = await lensCall("simulate", [f.net, f.tokens, limits, request([two, one])], f.executor.address);
    expect(sim.ok, sim.reason).to.equal(true);
    expect(sim.profit).to.equal(expected);

    const tx = await f.zyp.connect(f.executor).execute(request([f.camAdapter.target, f.uniAdapter.target])), receipt = await tx.wait();
    expect(await f.weth.balanceOf(f.treasury.address)).to.equal(expected); // la fel pana la ultimul wei
    const ratio = Number(sim.gasUsed) / Number(receipt!.gasUsed - 21_000n);
    expect(ratio).to.be.within(0.75, 1.3); // gasul simulat este apropiat de cel real
    console.log(`      profit ${ethers.formatEther(expected)} WETH, gas real ${receipt!.gasUsed}, simulat ${sim.gasUsed}`);
  });

  it("simularea unui traseu pe minus intoarce motivul exact, nu un profit inventat", async () => {
    const f = await helpers.loadFixture(fixture), amount = e18(2), one = ethers.zeroPadValue("0x01", 20), two = ethers.zeroPadValue("0x02", 20);
    const hops = [
      { dex: 0, tokenIn: f.weth.target, tokenOut: f.usdc.target, data: encodeFee(ethers, 500) },
      { dex: 1, tokenIn: f.usdc.target, tokenOut: f.weth.target, data: encodeVersion(ethers, 3) },
    ];
    const [quotes] = await lensCall("quote", [f.net, [hops], [f.weth.target], [amount]], f.executor.address), q = quotes[0];
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    const r = { opportunityId: ethers.id("minus"), asset: f.weth.target, amount, minProfit: 1n, deadline: now + 60, steps: hops.map((h, i) => ({ adapter: [one, two][i], tokenIn: h.tokenIn, tokenOut: h.tokenOut, quotedOut: q.outs[i], minOut: q.outs[i], data: h.data })) };
    const [sim] = await lensCall("simulate", [f.net, f.tokens, { maxSlippageBps: 50, maxPriceDeviationBps: 200, minProfit: 1n }, r], f.executor.address);
    expect(sim.ok).to.equal(false);
    const e = f.zyp.interface.parseError(sim.reason)!;
    expect(e.name).to.equal("InsufficientProfit");
    expect(e.args[0]).to.equal(q.outs[1]); expect(e.args[1]).to.equal(amount + q.premium + 1n);
  });

  it("mai multe trasee si marimi intr-un singur apel, fiecare de la aceeasi stare", async () => {
    const f = await helpers.loadFixture(fixture);
    const cheap = [{ dex: 1, tokenIn: f.weth.target, tokenOut: f.usdc.target, data: encodeVersion(ethers, 3) }, { dex: 0, tokenIn: f.usdc.target, tokenOut: f.weth.target, data: encodeFee(ethers, 500) }];
    const broken = [{ ...cheap[0], data: encodeVersion(ethers, 9) }, cheap[1]];
    const sizes = [e18(1), e18(4), e18(4), e18(900), e18(5_000), e18(1)];
    const [quotes] = await lensCall("quote", [f.net, [cheap, cheap, cheap, cheap, cheap, broken], sizes.map(() => f.weth.target), sizes], f.executor.address);
    expect(quotes.map((q: any) => q.ok)).to.deep.equal([true, true, true, true, false, false]);
    expect(quotes[1].outs[1]).to.equal(quotes[2].outs[1]); // aceeasi intrebare, acelasi raspuns
    const net = quotes.slice(0, 4).map((q: any, i: number) => q.outs[1] - sizes[i] - q.premium);
    expect(net[1]).to.be.greaterThan(net[0]); expect(net[3]).to.be.lessThan(0n); // o suma prea mare strica pretul
    expect(quotes[4].reason).to.equal(f.pool.interface.encodeErrorResult("InsufficientLiquidity"));
  });

  it("imprumutul in USDC merge si el prin fondurile originale", async () => {
    const f = await helpers.loadFixture(fixture), amount = e6(6_000);
    const hops = [{ dex: 0, tokenIn: f.usdc.target, tokenOut: f.weth.target, data: encodeFee(ethers, 500) }, { dex: 1, tokenIn: f.weth.target, tokenOut: f.usdc.target, data: encodeVersion(ethers, 3) }];
    const [quotes] = await lensCall("quote", [f.net, [hops], [f.usdc.target], [amount]], f.executor.address), q = quotes[0];
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    await f.zyp.connect(f.executor).execute({ opportunityId: ethers.id("usdc"), asset: f.usdc.target, amount, minProfit: 1n, deadline: now + 60, steps: hops.map((h, i) => ({ adapter: [f.uniAdapter.target, f.camAdapter.target][i], tokenIn: h.tokenIn, tokenOut: h.tokenOut, quotedOut: q.outs[i], minOut: q.outs[i], data: h.data })) });
    expect(await f.usdc.balanceOf(f.treasury.address)).to.equal(q.outs[1] - amount - q.premium);
  });
});
