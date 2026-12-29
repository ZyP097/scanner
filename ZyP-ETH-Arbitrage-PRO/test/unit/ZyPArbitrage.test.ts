import { expect } from "chai";
import { connect, deploySystem, encodeFee, encodeVersion, DAY, on, type System } from "../helpers/system.js";

const { ethers, helpers } = await connect();
const fixture = async () => deploySystem(ethers);
let s: System;
beforeEach(async () => { s = await helpers.loadFixture(fixture); });
const run = (r: any, signer = s.executor) => on(s.zyp, signer).execute(r);

describe("Flash Loan Success", () => {
  it("imprumuta, face doua schimburi, ramboursa si trimite profitul la trezorerie", async () => {
    const amount = s.e18(20), r = await s.request(s.cheapFirst, amount);
    const poolBefore = await s.weth.balanceOf(s.pool.target);
    const received: bigint = r.steps[1].quotedOut, premium = s.premium(amount), profit = received - amount - premium;
    expect(profit).to.be.greaterThan(0n);
    await expect(run(r)).to.emit(s.zyp, "ArbitrageExecuted").withArgs(r.opportunityId, s.weth.target, amount, premium, profit, s.treasury.address);
    expect(await s.weth.balanceOf(s.treasury.address)).to.equal(profit);
    expect(await s.weth.balanceOf(s.pool.target)).to.equal(poolBefore + premium); // principal intreg, plus comision
    expect(await s.weth.balanceOf(s.zyp.target)).to.equal(0n);
    expect(await s.usdc.balanceOf(s.zyp.target)).to.equal(0n);
  });

  it("merge si cu USDC imprumutat, pe traseul invers", async () => {
    const amount = s.e6(30_000), r = await s.request([["uni", s.usdc, s.weth], ["camV3", s.weth, s.usdc]], amount);
    await run(r);
    expect(await s.usdc.balanceOf(s.treasury.address)).to.equal(r.steps[1].quotedOut - amount - s.premium(amount));
  });

  it("arbitraj triunghiular: WETH -> USDC -> ARB -> WETH", async () => {
    const r = await s.request([["camV3", s.weth, s.usdc], ["uni", s.usdc, s.arb], ["camV3", s.arb, s.weth]], s.e18(5));
    await run(r);
    expect(await s.weth.balanceOf(s.treasury.address)).to.be.greaterThan(0n);
    expect(await s.arb.balanceOf(s.zyp.target)).to.equal(0n);
  });

  for (const venue of ["camV2", "camV4"] as const) {
    it(`merge prin routerul Camelot ${venue.slice(3)}`, async () => {
      const r = await s.request([[venue, s.weth, s.usdc], ["uni", s.usdc, s.weth]], s.e18(2));
      await run(r);
      expect(await s.weth.balanceOf(s.treasury.address)).to.equal(r.steps[1].quotedOut - s.e18(2) - s.premium(s.e18(2)));
    });
  }

  it("emite cate un eveniment pentru fiecare schimb", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1)), tx = run(r);
    await expect(tx).to.emit(s.zyp, "SwapExecuted").withArgs(r.opportunityId, 0, s.camAdapter.target, s.weth.target, s.usdc.target, r.amount, r.steps[0].quotedOut);
    await expect(tx).to.emit(s.zyp, "SwapExecuted").withArgs(r.opportunityId, 1, s.uniAdapter.target, s.usdc.target, s.weth.target, r.steps[0].quotedOut, r.steps[1].quotedOut);
  });

  it("nu lasa nicio aprobare de tokenuri in urma", async () => {
    await run(await s.request(s.cheapFirst, s.e18(3)));
    expect(await s.weth.allowance(s.zyp.target, s.pool.target)).to.equal(0n);
    expect(await s.weth.allowance(s.camAdapter.target, s.camV3.target)).to.equal(0n);
    expect(await s.usdc.allowance(s.uniAdapter.target, s.uni.target)).to.equal(0n);
  });
});

describe("Flash Loan Failure", () => {
  it("pool fara lichiditate: totul se anuleaza", async () => {
    await s.zyp.setAssetLimits(s.weth.target, s.e18(9_000), s.e18(9_000), 1n);
    const r = await s.request(s.cheapFirst, s.e18(5_001));
    await expect(run(r)).to.be.revertedWithCustomError(s.pool, "InsufficientLiquidity");
    expect(await s.zyp.executed(r.opportunityId)).to.equal(false);
  });
  it("pool care nu apeleaza callback-ul", async () => {
    await s.pool.setMode(1);
    await expect(run(await s.request(s.cheapFirst, s.e18(1)))).to.be.revertedWithCustomError(s.zyp, "LoanNotExecuted");
  });
  it("callback cu alt initiator", async () => {
    await s.pool.setMode(2);
    await expect(run(await s.request(s.cheapFirst, s.e18(1)))).to.be.revertedWithCustomError(s.zyp, "InitiatorNotSelf");
  });
  it("callback cu alta suma decat cea ceruta", async () => {
    await s.pool.setMode(3);
    await expect(run(await s.request(s.cheapFirst, s.e18(1)))).to.be.revertedWithCustomError(s.zyp, "UnexpectedLoan");
  });
  it("callback apelat de doua ori", async () => {
    await s.pool.setMode(6);
    await expect(run(await s.request(s.cheapFirst, s.e18(1)))).to.be.revertedWithCustomError(s.zyp, "UnexpectedLoan");
  });
});

describe("Incorrect Repayment", () => {
  it("pool-ul ia mai putin: aprobarea ramasa anuleaza tranzactia", async () => {
    await s.pool.setMode(4);
    await expect(run(await s.request(s.cheapFirst, s.e18(1)))).to.be.revertedWithCustomError(s.zyp, "LoanNotRepaid").withArgs(1n);
  });
  it("pool-ul nu poate lua mai mult decat suma plus comisionul", async () => {
    await s.pool.setMode(5);
    await expect(run(await s.request(s.cheapFirst, s.e18(1)))).to.be.revertedWithCustomError(s.weth, "ERC20InsufficientAllowance");
  });
  it("un comision marit de Aave intre timp este verificat, nu presupus", async () => {
    const r = await s.request(s.cheapFirst, s.e18(20));
    await s.pool.setPremium(200); // 2%: arbitrajul nu mai acopera costul
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "InsufficientProfit");
  });
});

describe("Insufficient Profit", () => {
  it("respinge un traseu care iese pe minus", async () => {
    const r = await s.request([["uni", s.weth, s.usdc], ["camV3", s.usdc, s.weth]], s.e18(5));
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "InsufficientProfit");
    expect(await s.weth.balanceOf(s.treasury.address)).to.equal(0n);
  });
  it("respinge daca profitul este sub pragul cerut, chiar si cu 1 wei", async () => {
    const amount = s.e18(10), q = await s.request(s.cheapFirst, amount), profit = q.steps[1].quotedOut - amount - s.premium(amount);
    await expect(run({ ...q, minProfit: profit + 1n })).to.be.revertedWithCustomError(s.zyp, "InsufficientProfit").withArgs(q.steps[1].quotedOut, q.steps[1].quotedOut + 1n);
    await run({ ...q, minProfit: profit });
    expect(await s.weth.balanceOf(s.treasury.address)).to.equal(profit);
  });
  it("executorul nu poate cobori pragul sub cel fixat de administrator", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1), { minProfit: s.e18("0.0009") });
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "MinProfitTooLow").withArgs(s.e18("0.0009"), s.e18("0.001"));
  });
});

describe("Excessive Slippage", () => {
  it("minimul declarat nu poate fi mai departe de 0,5% de cotatie", async () => {
    const ok = await s.request(s.cheapFirst, s.e18(1), { slippageBps: 50n }), bad = await s.request(s.cheapFirst, s.e18(1), { slippageBps: 51n });
    await expect(run(bad)).to.be.revertedWithCustomError(s.zyp, "SlippageTooHigh");
    await run(ok);
  });
  it("minimul nu poate fi zero sau peste cotatie", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    for (const minOut of [0n, r.steps[0].quotedOut + 1n]) {
      const bad = { ...r, steps: [{ ...r.steps[0], minOut }, r.steps[1]] };
      await expect(run(bad)).to.be.revertedWithCustomError(s.zyp, "SlippageTooHigh");
    }
  });
  it("pretul se misca intre simulare si executie: routerul respinge", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await s.camV3.setPool(s.weth.target, s.usdc.target, s.e18(10_000), s.e6(15_560_000)); // -0,58%
    await expect(run(r)).to.be.revertedWithCustomError(s.camV3, "TooLittleReceived");
  });
  it("un adaptor care livreaza mai putin decat pretinde este prins din sold", async () => {
    const liar = await ethers.deployContract("MockLyingAdapter", [s.uni.target]);
    await s.zyp.approveAdapter(liar.target, [s.uni.target]);
    const r = await s.request(s.cheapFirst, s.e18(1));
    await s.usdc.mint(liar.target, r.steps[0].minOut - 1n);
    await liar.setDeliver(r.steps[0].minOut - 1n);
    const bad = { ...r, steps: [{ ...r.steps[0], adapter: liar.target }, r.steps[1]] };
    await expect(run(bad)).to.be.revertedWithCustomError(s.zyp, "SlippageExceeded").withArgs(0, r.steps[0].minOut - 1n, r.steps[0].minOut);
  });
  it("administratorul nu poate ridica limita peste 2%", async () => {
    await s.zyp.setMaxSlippage(200);
    await expect(s.zyp.setMaxSlippage(201)).to.be.revertedWithCustomError(s.zyp, "InvalidLimits");
  });
});

describe("Invalid Router", () => {
  it("respinge un adaptor neaprobat", async () => {
    const other = await ethers.deployContract("UniswapAdapter", [s.uni.target]), r = await s.request(s.cheapFirst, s.e18(1));
    const bad = { ...r, steps: [{ ...r.steps[0], adapter: other.target }, r.steps[1]] };
    await expect(run(bad)).to.be.revertedWithCustomError(s.zyp, "AdapterNotApproved").withArgs(other.target);
  });
  it("respinge un adaptor scos din lista", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await s.zyp.revokeAdapter(s.camAdapter.target);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "AdapterNotApproved");
  });
  it("aprobarea cere confirmarea exacta a routerelor", async () => {
    const other = await ethers.deployContract("UniswapAdapter", [s.camV3.target]);
    await expect(s.zyp.approveAdapter(other.target, [s.uni.target])).to.be.revertedWithCustomError(s.zyp, "RouterMismatch");
    await expect(s.zyp.approveAdapter(s.camAdapter.target, [s.camV3.target])).to.be.revertedWithCustomError(s.zyp, "RouterMismatch");
  });
  it("nu se poate aproba o adresa fara cod", async () => {
    await expect(s.zyp.approveAdapter(s.attacker.address, [s.uni.target])).to.be.revertedWithCustomError(s.zyp, "InvalidAdapter");
    await expect(ethers.deployContract("UniswapAdapter", [s.attacker.address])).to.be.revertedWithCustomError(s.uniAdapter, "InvalidRouter");
  });
  it("daca se schimba codul adaptorului, aprobarea cade", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await helpers.setCode(s.uniAdapter.target as string, "0x60006000f3");
    expect(await s.zyp.isAdapterApproved(s.uniAdapter.target)).to.equal(false);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "AdapterNotApproved");
  });
  it("adaptoarele resping parametri cu alta lungime sau versiune", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    for (const data of ["0x", "0x" + "00".repeat(64), encodeVersion(ethers, 5)]) {
      await expect(run({ ...r, steps: [{ ...r.steps[0], data }, r.steps[1]] })).to.be.revertedWithCustomError(s.camAdapter, "InvalidData");
    }
  });
});

describe("Invalid Token", () => {
  it("respinge un token neaprobat, oriunde in traseu", async () => {
    const evil = await ethers.deployContract("MockERC20", ["EVIL", 18]), r = await s.request(s.cheapFirst, s.e18(1));
    const bad = { ...r, steps: [{ ...r.steps[0], tokenOut: evil.target }, { ...r.steps[1], tokenIn: evil.target }] };
    await expect(run(bad)).to.be.revertedWithCustomError(s.zyp, "TokenNotApproved").withArgs(evil.target);
  });
  it("respinge un token scos din lista", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await s.zyp.revokeToken(s.usdc.target);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "TokenNotApproved").withArgs(s.usdc.target);
  });
  it("respinge imprumutul intr-un token fara limite configurate", async () => {
    const r = await s.request([["camV3", s.arb, s.weth], ["camV3", s.weth, s.arb]], s.e18(100), { minProfit: 1n });
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "AssetNotConfigured").withArgs(s.arb.target);
  });
  it("nu se poate aproba un token fara oracol sau o adresa fara cod", async () => {
    await expect(s.zyp.approveToken(s.weth.target, s.attacker.address, DAY)).to.be.revertedWithCustomError(s.zyp, "InvalidFeed");
    await expect(s.zyp.approveToken(s.attacker.address, s.ethFeed.target, DAY)).to.be.revertedWithCustomError(s.zyp, "InvalidToken");
  });
  it("un token cu taxa la transfer nu trece de verificari", async () => {
    const tax = await ethers.deployContract("MockTaxToken", [300]), feed = await ethers.deployContract("MockFeed", [8, "TAX / USD", 1_00000000n]);
    await s.zyp.approveToken(tax.target, feed.target, DAY);
    await tax.mint(s.camV3.target, s.e18(1_000_000)); await tax.mint(s.uni.target, s.e18(1_000_000));
    await s.camV3.setPool(s.weth.target, tax.target, s.e18(1_000), s.e18(1_550_000));
    await s.uni.setPool(tax.target, s.weth.target, s.e18(1_550_000), s.e18(1_020));
    const r = await s.request([["camV3", s.weth, tax], ["uni", tax, s.weth]], s.e18(1));
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "SlippageExceeded"); // au ajuns cu 3% mai putine
  });
});

describe("Invalid Route", () => {
  it("cere intre 2 si 5 schimburi, legate intre ele si inchise in tokenul imprumutat", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1)), [a, b] = r.steps;
    for (const steps of [[], [a], [a, b, a, b, a, b], [b, a], [a, a], [a, { ...b, tokenOut: s.arb.target }], [{ ...a, tokenOut: a.tokenIn }, b]]) {
      await expect(run({ ...r, steps })).to.be.revertedWithCustomError(s.zyp, "InvalidRoute");
    }
  });
});

describe("Unauthorized Execution", () => {
  it("doar executorul poate cere un arbitraj; nici macar administratorul", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    for (const who of [s.attacker, s.admin, s.guardian, s.treasury]) {
      await expect(run(r, who)).to.be.revertedWithCustomError(s.zyp, "AccessControlUnauthorizedAccount");
    }
  });
  it("callback-ul Aave nu poate fi apelat din afara", async () => {
    const attack = await ethers.deployContract("MockAttacker"), params = "0x";
    await expect(attack.callback(s.zyp.target, s.weth.target, 1n, s.zyp.target, params)).to.be.revertedWithCustomError(s.zyp, "CallerNotPool");
  });
  it("nimeni nu poate cere pool-ului un imprumut in numele contractului", async () => {
    const attack = await ethers.deployContract("MockAttacker");
    await expect(attack.forceLoan(s.pool.target, s.zyp.target, s.weth.target, 1n, "0x")).to.be.revertedWithCustomError(s.zyp, "InitiatorNotSelf");
  });
  it("configurarea este rezervata administratorului", async () => {
    const z = on(s.zyp, s.executor), a = s.attacker.address;
    const calls = [
      () => z.approveToken(s.weth.target, s.ethFeed.target, DAY), () => z.revokeToken(s.weth.target),
      () => z.approveAdapter(s.uniAdapter.target, [s.uni.target]), () => z.revokeAdapter(s.uniAdapter.target),
      () => z.setAssetLimits(s.weth.target, 1n, 1n, 1n), () => z.clearAssetLimits(s.weth.target),
      () => z.setMaxSlippage(1), () => z.setMaxPriceDeviation(1), () => z.setProfitRecipient(a), () => z.unpause(),
      () => z.emergencyWithdraw(s.weth.target, a, 1n), () => z.emergencyWithdrawNative(a, 1n), () => z.grantRole(ethers.ZeroHash, a),
    ];
    for (const call of calls) {
      await expect(call()).to.revert(ethers);
    }
  });
  it("administratorul se schimba numai in doi pasi", async () => {
    await s.zyp.beginDefaultAdminTransfer(s.attacker.address);
    expect(await s.zyp.defaultAdmin()).to.equal(s.admin.address);
    await helpers.time.increase(1);
    await on(s.zyp, s.attacker).acceptDefaultAdminTransfer();
    expect(await s.zyp.defaultAdmin()).to.equal(s.attacker.address);
  });
});

describe("Expired Deadline", () => {
  it("respinge o cerere expirata", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await helpers.time.increaseTo(r.deadline + 1);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "DeadlineExpired").withArgs(r.deadline);
  });
  it("respinge un termen mai lung de 10 minute", async () => {
    const now = await helpers.time.latest(), r = await s.request(s.cheapFirst, s.e18(1), { deadline: now + 3_600 });
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "DeadlineTooFar");
  });
});

describe("Opportunity Gone", () => {
  const [UNI, ALGEBRA, V2] = [0, 1, 2], MAX = 2n ** 256n - 1n;
  it("pretul s-a mutat: se opreste inainte de imprumut, cu o mica parte din gas", async () => {
    const pool = await ethers.deployContract("MockPoolPrice"), full = (await (await run(await s.request(s.cheapFirst, s.e18(1)))).wait()).gasUsed;
    for (const kind of [UNI, ALGEBRA, V2]) {
      await pool.set(1_000n); await run(await s.request(s.cheapFirst, s.e18(1), { guards: [{ pool: pool.target, kind, min: 990n, max: MAX }] })); // in limite: trece
      const down = await s.request(s.cheapFirst, s.e18(1), { guards: [{ pool: pool.target, kind, min: 990n, max: MAX }] }), up = await s.request(s.cheapFirst, s.e18(1), { guards: [{ pool: pool.target, kind, min: 0n, max: 1_010n }] });
      await pool.set(989n); await expect(run(down)).to.be.revertedWithCustomError(s.zyp, "OpportunityGone").withArgs(pool.target, 989n);
      await pool.set(1_011n); await expect(run(up)).to.be.revertedWithCustomError(s.zyp, "OpportunityGone").withArgs(pool.target, 1_011n);
      await on(s.zyp, s.executor).execute(up, { gasLimit: 1_000_000 }).catch(() => {}); const [hash] = (await ethers.provider.getBlock("latest"))!.transactions, receipt = await ethers.provider.getTransactionReceipt(hash); expect(receipt!.status).to.equal(0); expect(receipt!.gasUsed * 4n).to.be.lessThan(full);
    }
  });
  it("protectia doar opreste: un fond ales gresit sau fara cod anuleaza tranzactia, nu ocoleste nimic", async () => {
    const guard = (pool: any) => ({ pool, kind: UNI, min: 0n, max: MAX });
    await expect(run(await s.request(s.cheapFirst, s.e18(1), { guards: [guard(s.weth.target)] }))).to.be.revert(ethers); await expect(run(await s.request(s.cheapFirst, s.e18(1), { guards: [guard(s.attacker.address)] }))).to.be.revert(ethers);
    const pool = await ethers.deployContract("MockPoolPrice"); await expect(run(await s.request(s.cheapFirst, s.e18(1), { guards: Array(6).fill(guard(pool.target)) }))).to.be.revertedWithCustomError(s.zyp, "InvalidRoute");
    await expect(run(await s.request(s.cheapFirst, s.e18(1), { guards: [guard(pool.target)], minProfit: s.e18(5) }))).to.be.revertedWithCustomError(s.zyp, "InsufficientProfit"); // celelalte verificari raman
  });
});

describe("Low Liquidity", () => {
  it("un fond care consuma doar o parte din suma anuleaza tranzactia", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await s.camV3.setFillHalf(true);
    const half = await s.camV3.quoteOut(s.weth.target, s.usdc.target, s.e18("0.5"));
    const bad = { ...r, steps: [{ ...r.steps[0], quotedOut: half, minOut: half }, r.steps[1]] };
    await expect(run(bad)).to.be.revertedWithCustomError(s.camAdapter, "PartialFill").withArgs(s.e18("0.5"));
  });
  it("un fond mic, cu impact mare asupra pretului, este respins de verificarea cu oracolul", async () => {
    await s.uni.setPool(s.weth.target, s.usdc.target, s.e18(50), s.e6(77_500));
    const r = await s.request(s.cheapFirst, s.e18(5));
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "PriceDeviationTooHigh");
  });
});

describe("Price Manipulation", () => {
  it("un fond mutat cu 5% fata de Chainlink este respins, chiar daca pare foarte profitabil", async () => {
    await s.camV3.setPool(s.weth.target, s.usdc.target, s.e18(10_000), s.e6(16_300_000));
    await expect(run(await s.request(s.cheapFirst, s.e18(1)))).to.be.revertedWithCustomError(s.zyp, "PriceDeviationTooHigh");
  });
  it("pret Chainlink vechi, negativ sau zero", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await s.ethFeed.setTimes(1, (await helpers.time.latest()) - DAY - 100);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "StalePrice");
    for (const bad of [0n, -1n]) { await s.ethFeed.set(bad); await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "InvalidPrice"); }
  });
  it("sequencer Arbitrum oprit sau abia repornit", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await s.sequencer.set(1n);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "SequencerDown");
    await s.sequencer.set(0n); await s.sequencer.setTimes((await helpers.time.latest()) - 60, 1);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "SequencerGracePeriod");
  });
});

describe("Risk limits", () => {
  it("imprumut peste limita", async () => {
    await expect(run(await s.request(s.cheapFirst, s.e18(100) + 1n))).to.be.revertedWithCustomError(s.zyp, "LoanTooLarge").withArgs(s.e18(100) + 1n, s.e18(100));
    await expect(run({ ...(await s.request(s.cheapFirst, s.e18(1))), amount: 0n })).to.be.revertedWithCustomError(s.zyp, "LoanTooLarge");
  });
  it("volumul zilnic se consuma si se reseteaza a doua zi", async () => {
    await s.zyp.setAssetLimits(s.weth.target, s.e18(10), s.e18(15), 1n);
    await run(await s.request(s.cheapFirst, s.e18(10)));
    expect(await s.zyp.remainingDailyVolume(s.weth.target)).to.equal(s.e18(5));
    await expect(run(await s.request(s.cheapFirst, s.e18(6)))).to.be.revertedWithCustomError(s.zyp, "DailyVolumeExceeded").withArgs(s.e18(6), s.e18(5));
    await helpers.time.increase(DAY); await s.ethFeed.set(1550_00000000n); await s.usdcFeed.set(1_00000000n);
    await run(await s.request(s.cheapFirst, s.e18(6)));
  });
  it("limitele invalide sunt respinse", async () => {
    for (const [a, b, c] of [[0n, 1n, 1n], [2n, 1n, 1n], [1n, 1n, 0n]]) await expect(s.zyp.setAssetLimits(s.weth.target, a, b, c)).to.be.revertedWithCustomError(s.zyp, "InvalidLimits");
    await expect(s.zyp.setMaxPriceDeviation(0)).to.be.revertedWithCustomError(s.zyp, "InvalidLimits");
    await expect(s.zyp.setMaxPriceDeviation(1_001)).to.be.revertedWithCustomError(s.zyp, "InvalidLimits");
  });
  it("limitele se pot sterge, iar imprumutul in acel token se opreste", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await s.zyp.clearAssetLimits(s.weth.target);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "AssetNotConfigured");
  });
});

describe("Emergency Pause", () => {
  it("contractul porneste oprit", async () => {
    const z = await ethers.deployContract("ZyPArbitrage", [s.admin.address, 0, s.provider.target, s.sequencer.target, s.treasury.address]);
    expect(await z.paused()).to.equal(true);
  });
  it("gardianul opreste, dar numai administratorul reporneste", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await on(s.zyp, s.guardian).pause();
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "EnforcedPause");
    await expect(on(s.zyp, s.guardian).unpause()).to.be.revertedWithCustomError(s.zyp, "AccessControlUnauthorizedAccount");
    await s.zyp.unpause(); await run(r);
  });
  it("altcineva nu poate opri", async () => {
    await expect(on(s.zyp, s.attacker).pause()).to.be.revertedWithCustomError(s.zyp, "NotGuardian");
  });
});

describe("Emergency Withdrawal", () => {
  it("numai administratorul si numai cu sistemul oprit", async () => {
    await s.weth.mint(s.zyp.target, 100n);
    await expect(s.zyp.emergencyWithdraw(s.weth.target, s.treasury.address, 100n)).to.be.revertedWithCustomError(s.zyp, "ExpectedPause");
    await s.zyp.pause();
    await expect(s.zyp.emergencyWithdraw(s.weth.target, ethers.ZeroAddress, 100n)).to.be.revertedWithCustomError(s.zyp, "ZeroAddress");
    await expect(s.zyp.emergencyWithdraw(s.weth.target, s.treasury.address, 100n)).to.emit(s.zyp, "EmergencyWithdrawal").withArgs(s.weth.target, s.treasury.address, 100n);
    expect(await s.weth.balanceOf(s.treasury.address)).to.equal(100n);
  });
  it("ETH trimis fortat poate fi recuperat", async () => {
    await helpers.setBalance(s.zyp.target as string, 5n); await s.zyp.pause();
    const to = ethers.Wallet.createRandom().address;
    await s.zyp.emergencyWithdrawNative(to, 5n);
    expect(await ethers.provider.getBalance(to)).to.equal(5n);
    await expect(s.zyp.emergencyWithdrawNative(s.usdc.target, 0n)).to.be.revertedWithCustomError(s.zyp, "NativeTransferFailed");
  });
  it("contractul nu accepta ETH", async () => {
    await expect(s.admin.sendTransaction({ to: s.zyp.target, value: 1n })).to.revert(ethers);
  });
});

describe("Duplicate Execution", () => {
  it("aceeasi oportunitate nu se poate executa de doua ori", async () => {
    const r = await s.request(s.cheapFirst, s.e18(1));
    await run(r);
    await expect(run(r)).to.be.revertedWithCustomError(s.zyp, "DuplicateOpportunity").withArgs(r.opportunityId);
    await expect(run({ ...r, opportunityId: ethers.ZeroHash })).to.be.revertedWithCustomError(s.zyp, "DuplicateOpportunity");
  });
});

describe("Incorrect Profit Accounting", () => {
  it("un sold existent in contract nu este numarat drept profit si nu poate acoperi o pierdere", async () => {
    await s.weth.mint(s.zyp.target, s.e18(50));
    const loss = await s.request([["uni", s.weth, s.usdc], ["camV3", s.usdc, s.weth]], s.e18(5));
    await expect(run(loss)).to.be.revertedWithCustomError(s.zyp, "InsufficientProfit");
    const amount = s.e18(5), r = await s.request(s.cheapFirst, amount);
    await run(r);
    expect(await s.weth.balanceOf(s.treasury.address)).to.equal(r.steps[1].quotedOut - amount - s.premium(amount));
    expect(await s.weth.balanceOf(s.zyp.target)).to.equal(s.e18(50));
  });
  it("evidenta aduna exact volumul, comisioanele si profitul", async () => {
    let profit = 0n, premium = 0n;
    for (const amount of [s.e18(1), s.e18(2), s.e18(3)]) {
      const r = await s.request(s.cheapFirst, amount); await run(r);
      premium += s.premium(amount); profit += r.steps[1].quotedOut - amount - s.premium(amount);
    }
    expect(await s.zyp.stats(s.weth.target)).to.deep.equal([3n, s.e18(6), premium, profit]);
    expect(await s.weth.balanceOf(s.treasury.address)).to.equal(profit);
  });
  it("praful trimis de altcineva in adaptor nu blocheaza schimburile", async () => {
    await s.weth.mint(s.camAdapter.target, 1n); await s.usdc.mint(s.uniAdapter.target, 1n);
    await run(await s.request(s.cheapFirst, s.e18(1)));
  });
});

describe("Network check", () => {
  it("contractul nu se poate publica pe alta retea", async () => {
    const { network } = await import("hardhat");
    const other = await network.create({ network: "local", chainType: "generic", override: { chainId: 1 } });
    const p = await other.ethers.deployContract("MockAddressesProvider"), pool = await other.ethers.deployContract("MockAavePool", [p.target]);
    await p.setPool(pool.target);
    const f = await other.ethers.deployContract("MockFeed", [0, "seq", 0n]), [a, b] = await other.ethers.getSigners();
    const factory = await other.ethers.getContractFactory("ZyPArbitrage");
    await expect(factory.deploy(a.address, 0, p.target, f.target, b.address)).to.be.revertedWithCustomError(factory, "WrongNetwork").withArgs(1n);
    await other.close();
  });
});
