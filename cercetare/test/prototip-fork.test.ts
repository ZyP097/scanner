// Prototipul pe o copie a retelei Arbitrum One: Morpho, Balancer V3, Uniswap V4 si Aave adevarate, acelasi arbitraj, din aceeasi stare.
import { expect } from "chai";
import { network } from "hardhat";
import { arbitrum as net } from "../../scripts/lib/config.js";
import { configurationSteps, deployContracts } from "../../scripts/lib/system.js";

const { ethers, networkHelpers: helpers } = await network.create({ network: "fork", chainType: "generic" });
const OFFICIAL = { morpho: "0x6c247b1F6182318877311737BaC0844bAa518F5e", balancerV3: "0xbA1333333333a1BA1108E8412f11850A5C319bA9", uniswapV4: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32" };
const coder = ethers.AbiCoder.defaultAbiCoder(), W = net.tokens.WETH.address, U = net.tokens.USDC.address, erc20 = (a: string) => new ethers.Contract(a, ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"], ethers.provider) as any;

describe("Prototip pe fork Arbitrum One", function () {
  this.timeout(300_000);
  it("acelasi arbitraj cu fiecare imprumutator: profit, rambursare, gas din receipt", async () => {
    const [admin, executor, guardian, treasury, whale] = await ethers.getSigners(), owners = { admin: admin.address, treasury: treasury.address, executor: executor.address, guardian: guardian.address };
    const c = await deployContracts(ethers, net, owners); for (const x of configurationSteps(ethers, net, c, owners)) await (await x.run()).wait(); await c.arbitrage.unpause();
    const free = await ethers.deployContract("ZyPArbitrageFree", [admin.address, 0, { addressesProvider: net.aave.addressesProvider, ...OFFICIAL }, net.chainlink.sequencerUptimeFeed, treasury.address]) as any;
    for (const x of configurationSteps(ethers, net, { ...c, arbitrage: free }, owners)) await (await x.run()).wait(); await free.unpause();
    for (const z of [c.arbitrage, free] as any[]) await z.setAssetLimits(W, ethers.parseEther("50"), ethers.parseEther("500"), 1n);
    await helpers.setBalance(whale.address, ethers.parseEther("100000")); await whale.sendTransaction({ to: W, value: ethers.parseEther("1000"), data: "0xd0e30db0" });
    // un trader vinde WETH in Camelot V3, pana cand diferenta acopera taxele; o singura stare pentru toti imprumutatorii
    const cam = new ethers.Contract(net.camelot.v3.router, ["function exactInputSingle((address,address,address,uint256,uint256,uint256,uint160)) returns (uint256)"], whale) as any, uniQ = coder.encode(["uint24"], [500]), camQ = coder.encode(["uint8"], [3]);
    await erc20(W).connect(whale).approve(net.camelot.v3.router, ethers.parseEther("1000"));
    const amount = ethers.parseEther("0.5"), lens = c, now = () => ethers.provider.getBlock("latest").then((b) => b!.timestamp); void lens;
    const steps = (o1: bigint, o2: bigint) => [{ adapter: c.uniswapAdapter.target, tokenIn: W, tokenOut: U, quotedOut: o1, minOut: (o1 * 995n + 999n) / 1000n, data: uniQ }, { adapter: c.camelotAdapter.target, tokenIn: U, tokenOut: W, quotedOut: o2, minOut: (o2 * 995n + 999n) / 1000n, data: camQ }];
    let base: any = null;
    for (const sold of ["0.5", "1", "2", "3", "4", "6", "9"]) {
      await cam.exactInputSingle([W, U, whale.address, 2n ** 40n, ethers.parseEther(sold), 0n, 0n]);
      for (let k = 0; k < 1; k++) { // cotatia: aceleasi schimburi facute de trader, apoi anulate
        const snap = await helpers.takeSnapshot(), uni = new ethers.Contract(net.uniswapV3.router, ["function exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160)) returns (uint256)"], whale) as any;
        await erc20(W).connect(whale).approve(net.uniswapV3.router, amount); const u0 = await erc20(U).balanceOf(whale.address); await uni.exactInputSingle([W, U, 500, whale.address, 2n ** 40n, amount, 0n, 0n]); const o1 = (await erc20(U).balanceOf(whale.address)) - u0;
        await erc20(U).connect(whale).approve(net.camelot.v3.router, o1); const w0 = await erc20(W).balanceOf(whale.address); await cam.exactInputSingle([U, W, whale.address, 2n ** 40n, o1, 0n, 0n]); const o2 = (await erc20(W).balanceOf(whale.address)) - w0; await snap.restore();
        if (o2 > amount + (amount * 6n) / 10_000n) base = { o1, o2, sold };
      }
      if (base) break;
    }
    expect(base, "nu s-a deschis nicio diferenta").to.not.equal(null);
    console.log(`      dupa vanzarea a ${base.sold} WETH: imprumut 0,5 WETH, iese ${ethers.formatEther(base.o2)} WETH`);
    const rows: Record<string, { profit: bigint; gas: bigint }> = {}, snap = await helpers.takeSnapshot();
    for (const [name, z, lender, holder] of [["Aave V3 (contractul de acum)", c.arbitrage, null, null], ["Aave V3 (prototip)", free, 0, null], ["Morpho", free, 1, OFFICIAL.morpho], ["Balancer V3", free, 2, OFFICIAL.balancerV3], ["Uniswap V4", free, 3, OFFICIAL.uniswapV4]] as [string, any, number | null, string | null][]) {
      const before = holder ? await erc20(W).balanceOf(holder) : 0n; if (holder && before < amount) { console.log(`      ${name}: are numai ${ethers.formatEther(before)} WETH`); continue; }
      const r = { opportunityId: ethers.id(name), asset: W, amount, minProfit: 1n, deadline: (await now()) + 120, steps: steps(base.o1, base.o2), ...(lender === null ? {} : { lender }) }, t0 = await erc20(W).balanceOf(treasury.address);
      const receipt = await (await (z.connect(executor) as any).execute(r)).wait(), profit = (await erc20(W).balanceOf(treasury.address)) - t0; rows[name] = { profit, gas: receipt.gasUsed };
      if (holder) { expect(await erc20(W).balanceOf(holder)).to.equal(before); expect(profit).to.equal(base.o2 - amount); }
      expect(await erc20(W).balanceOf(z.target)).to.equal(0n); console.log(`      ${name}: profit ${ethers.formatEther(profit)} WETH, gas ${receipt.gasUsed}`); await snap.restore();
    }
    expect(Object.keys(rows).length).to.be.greaterThan(2);
  });
});
