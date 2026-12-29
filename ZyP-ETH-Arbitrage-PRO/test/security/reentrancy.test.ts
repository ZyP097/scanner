import { expect } from "chai";
import { connect, deploySystem, DAY, type System } from "../helpers/system.js";

const { ethers, helpers } = await connect();
let s: System, evil: any, route: any;

/** Un token rau, aprobat din greseala, incearca sa reintre in contract chiar in mijlocul arbitrajului. */
async function fixture() {
  const sys = await deploySystem(ethers);
  const evil = await ethers.deployContract("MockCallbackToken"), feed = await ethers.deployContract("MockFeed", [8, "EVIL / USD", 1_00000000n]);
  await sys.zyp.approveToken(evil.target, feed.target, DAY);
  await evil.mint(sys.camV3.target, sys.e18(10_000_000)); await evil.mint(sys.uni.target, sys.e18(10_000_000));
  await sys.camV3.setPool(sys.weth.target, evil.target, sys.e18(1_000), sys.e18(1_560_000));
  await sys.uni.setPool(evil.target, sys.weth.target, sys.e18(1_550_000), sys.e18(1_005));
  return { sys, evil, route: [["camV3", sys.weth, evil], ["uni", evil, sys.weth]] as any };
}
beforeEach(async () => { ({ sys: s, evil, route } = await helpers.loadFixture(fixture)); });

describe("Reentrancy", () => {
  it("reintrarea in execute() este blocata, chiar daca atacatorul ar avea rolul de executor", async () => {
    const inner = await s.request(s.cheapFirst, s.e18(1)), outer = await s.request(route, s.e18(1));
    await s.zyp.grantRole(await s.zyp.EXECUTOR_ROLE(), evil.target);
    await evil.arm(s.zyp.target, s.zyp.target, s.zyp.interface.encodeFunctionData("execute", [inner]));
    await s.zyp.connect(s.executor).execute(outer);
    expect(await evil.attempts()).to.equal(1n);
    expect(await evil.lastCallOk()).to.equal(false);
    expect((await evil.lastCallResult()).slice(0, 10)).to.equal(s.zyp.interface.getError("ReentrancyGuardReentrantCall")!.selector);
    expect(await s.zyp.executed(inner.opportunityId)).to.equal(false);
  });

  it("callback-ul Aave nu poate fi apelat din mijlocul arbitrajului", async () => {
    const outer = await s.request(route, s.e18(1));
    await evil.arm(s.zyp.target, s.zyp.target, s.zyp.interface.encodeFunctionData("executeOperation", [s.weth.target, 1n, 0n, s.zyp.target, "0x"]));
    await s.zyp.connect(s.executor).execute(outer);
    expect((await evil.lastCallResult()).slice(0, 10)).to.equal(s.zyp.interface.getError("CallerNotPool")!.selector);
  });

  it("un al doilea imprumut cerut prin pool, in timpul arbitrajului, este respins", async () => {
    const outer = await s.request(route, s.e18(1));
    await evil.arm(s.pool.target, s.zyp.target, s.pool.interface.encodeFunctionData("flashLoanSimple", [s.zyp.target, s.weth.target, 1n, "0x", 0]));
    await s.zyp.connect(s.executor).execute(outer);
    expect(await evil.lastCallOk()).to.equal(false);
    expect((await evil.lastCallResult()).slice(0, 10)).to.equal(s.zyp.interface.getError("InitiatorNotSelf")!.selector);
  });

  it("dupa atac, contractul functioneaza normal", async () => {
    await evil.arm(s.zyp.target, s.zyp.target, "0x12345678");
    await s.zyp.connect(s.executor).execute(await s.request(route, s.e18(1)));
    await s.zyp.connect(s.executor).execute(await s.request(s.cheapFirst, s.e18(1)));
    expect(await s.weth.balanceOf(s.zyp.target)).to.equal(0n);
  });
});
