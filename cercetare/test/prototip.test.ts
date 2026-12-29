// Prototipul ZyPArbitrageFree pe reteaua locala: imprumutatorii de proba fac pasii in aceeasi ordine ca Morpho, Balancer V3 si Uniswap V4.
import { expect } from "chai";
import { connect, deploySystem, DAY, on } from "../helpers/system.js";

const { ethers, helpers } = await connect();
const LENDER = { Aave: 0, Morpho: 1, BalancerV3: 2, UniswapV4: 3 } as const;
async function fixture() {
  const s = await deploySystem(ethers), morpho = await ethers.deployContract("MockMorpho"), balancer = await ethers.deployContract("MockBalancerV3"), v4 = await ethers.deployContract("MockUniswapV4");
  for (const l of [morpho, balancer, v4]) { await s.weth.mint(l.target, s.e18(500)); await s.usdc.mint(l.target, s.e6(500_000)); }
  await balancer.fund(s.weth.target); await balancer.fund(s.usdc.target);
  const free = await ethers.deployContract("ZyPArbitrageFree", [s.admin.address, 0, { addressesProvider: s.provider.target, morpho: morpho.target, balancerV3: balancer.target, uniswapV4: v4.target }, s.sequencer.target, s.treasury.address]) as any;
  for (const [t, f] of [[s.weth, s.ethFeed], [s.usdc, s.usdcFeed], [s.arb, s.arbFeed]]) await free.approveToken(t.target, f.target, DAY);
  await free.approveAdapter(s.uniAdapter.target, [s.uni.target]); await free.approveAdapter(s.camAdapter.target, [s.camV4.target, s.camV3.target, s.camV2.target]);
  await free.setAssetLimits(s.weth.target, s.e18(100), s.e18(300), s.e18("0.001")); await free.setAssetLimits(s.usdc.target, s.e6(150_000), s.e6(400_000), s.e6(1));
  await free.grantRole(await free.EXECUTOR_ROLE(), s.executor.address); await free.unpause();
  return { ...s, free, morpho, balancer, v4 };
}
let s: Awaited<ReturnType<typeof fixture>>;
beforeEach(async () => { s = await helpers.loadFixture(fixture); });
const run = (r: any, lender: number) => on(s.free, s.executor).execute({ ...r, lender });
const source = (n: string) => ({ Aave: s.pool, Morpho: s.morpho, BalancerV3: s.balancer, UniswapV4: s.v4 })[n]!;

describe("Prototip: imprumut fara comision", () => {
  for (const [name, lender] of Object.entries(LENDER)) for (const asset of ["WETH", "USDC"]) it(`${name}, ${asset}: rambursare exacta, profitul intreg la trezorerie`, async () => {
    const weth = asset === "WETH", token = weth ? s.weth : s.usdc, amount = weth ? s.e18(20) : s.e6(30_000), r = await s.request(weth ? s.cheapFirst : [["uni", s.usdc, s.weth], ["camV3", s.weth, s.usdc]], amount);
    const before = await token.balanceOf(source(name).target), premium = name === "Aave" ? s.premium(amount) : 0n, profit = r.steps[1].quotedOut - amount - premium;
    await expect(run(r, lender)).to.emit(s.free, "ArbitrageExecuted").withArgs(r.opportunityId, token.target, amount, premium, profit, s.treasury.address);
    expect(await token.balanceOf(source(name).target)).to.equal(before + premium);
    expect(await token.balanceOf(s.treasury.address)).to.equal(profit);
    expect(await token.balanceOf(s.free.target)).to.equal(0n);
    expect(await token.allowance(s.free.target, source(name).target)).to.equal(0n);
  });

  it("un traseu respins din cauza comisionului Aave trece cu imprumut fara comision", async () => {
    await s.camV3.setPool(s.weth.target, s.usdc.target, s.e18(10_000), s.e6(15_520_000)); // diferenta de 0,13%, taxe 0,06%
    const amount = s.e18(1), r = await s.request(s.cheapFirst, amount), left = r.steps[1].quotedOut - amount; r.minProfit = left; await s.free.setAssetLimits(s.weth.target, s.e18(100), s.e18(300), 1n);
    expect(left).to.be.greaterThan(0n);
    await expect(run(r, LENDER.Aave)).to.be.revertedWithCustomError(s.free, "InsufficientProfit");
    await run(r, LENDER.Morpho); expect(await s.weth.balanceOf(s.treasury.address)).to.equal(left);
  });

  it("un traseu pe minus se anuleaza la fiecare imprumutator", async () => {
    const r = await s.request([["uni", s.weth, s.usdc], ["camV3", s.usdc, s.weth]], s.e18(5));
    for (const lender of Object.values(LENDER)) await expect(run(r, lender)).to.be.revertedWithCustomError(s.free, "InsufficientProfit");
  });
});

describe("Prototip: callback-urile", () => {
  it("nu pot fi apelate din afara", async () => {
    const f = on(s.free, s.attacker);
    await expect(f.executeOperation(s.weth.target, 1n, 0n, s.free.target, "0x")).to.be.revertedWithCustomError(s.free, "CallerNotLender");
    await expect(f.onMorphoFlashLoan(1n, "0x")).to.be.revertedWithCustomError(s.free, "CallerNotLender");
    await expect(f.onBalancerUnlock(s.weth.target, 1n, "0x")).to.be.revertedWithCustomError(s.free, "CallerNotLender");
    await expect(f.unlockCallback("0x" + "00".repeat(64))).to.be.revertedWithCustomError(s.free, "CallerNotLender");
  });
  it("nimeni nu poate cere Aave un imprumut in numele contractului", async () => {
    await expect(on(s.pool, s.attacker).flashLoanSimple(s.free.target, s.weth.target, 1n, "0x", 0)).to.be.revertedWithCustomError(s.free, "InitiatorNotSelf");
  });
  it("un imprumutator real care apeleaza fara ca noi sa fi cerut este respins", async () => {
    for (const l of [s.morpho, s.balancer, s.v4]) await helpers.impersonateAccount(l.target as string), await helpers.setBalance(l.target as string, 10n ** 18n);
    const as = async (l: any) => on(s.free, await ethers.getSigner(l.target as string));
    await expect((await as(s.morpho)).onMorphoFlashLoan(1n, "0x")).to.be.revertedWithCustomError(s.free, "UnexpectedLoan");
    await expect((await as(s.balancer)).onBalancerUnlock(s.weth.target, 1n, "0x")).to.be.revertedWithCustomError(s.free, "UnexpectedLoan");
    await expect((await as(s.v4)).unlockCallback("0x" + "00".repeat(64))).to.be.revertedWithCustomError(s.free, "UnexpectedLoan");
  });
  it("imprumutator care nu apeleaza inapoi, minte despre suma, apeleaza de doua ori sau ia in plus", async () => {
    const r = await s.request(s.cheapFirst, s.e18(5));
    for (const l of [s.balancer, s.v4]) await l.setMode(1);
    await expect(run(r, LENDER.BalancerV3)).to.be.revertedWithCustomError(s.free, "LoanNotExecuted"); await expect(run(r, LENDER.UniswapV4)).to.be.revertedWithCustomError(s.free, "LoanNotExecuted");
    for (const [mode, error] of [[1, "LoanNotExecuted"], [2, "UnexpectedLoan"], [3, "UnexpectedLoan"]] as const) { await s.morpho.setMode(mode); await expect(run(r, LENDER.Morpho)).to.be.revertedWithCustomError(s.free, error); }
    await s.morpho.setMode(4); await expect(run(r, LENDER.Morpho)).to.be.revertedWithCustomError(s.weth, "ERC20InsufficientAllowance");
  });
  it("suma peste soldul imprumutatorului se anuleaza", async () => {
    await s.free.setAssetLimits(s.weth.target, s.e18(5_000), s.e18(50_000), 1n);
    const r = await s.request(s.cheapFirst, s.e18(600));
    for (const lender of [1, 2, 3]) await expect(run(r, lender)).to.revert(ethers);
  });
});
