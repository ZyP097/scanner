// Pe un fork al retelei Arbitrum One: Aave, Uniswap, Camelot si Chainlink adevarate, cu starea de acum.
import { expect } from "chai";
import hre, { network } from "hardhat";
import { arbitrum as net } from "../../scripts/lib/config.js";
import { verifyAddresses } from "../../scripts/lib/onchain.js";
import { configurationSteps, deployContracts } from "../../scripts/lib/system.js";

const conn = await network.create({ network: "fork", chainType: "generic" }), { ethers, networkHelpers: helpers } = conn;
const LENS = "0x51b51b51b51b51b51b51b51b51b51b51b51b51b5", UNI = 0, CAM = 1;
const coder = ethers.AbiCoder.defaultAbiCoder(), fee = (f: number) => coder.encode(["uint24"], [f]), ver = (v: number) => coder.encode(["uint8"], [v]);
const T = Object.fromEntries(Object.entries(net.tokens).map(([k, t]) => [k, t.address])) as Record<string, string>;
const one = ethers.zeroPadValue("0x01", 20), two = ethers.zeroPadValue("0x02", 20);
type Hop = { dex: number; tokenIn: string; tokenOut: string; data: string };
const lensNet = { addressesProvider: net.aave.addressesProvider, sequencerFeed: net.chainlink.sequencerUptimeFeed, uniswapRouter: net.uniswapV3.router, camelotV4Router: net.camelot.v4.router, camelotV3Router: net.camelot.v3.router, camelotV2Router: net.camelot.v2.router };
const lensTokens = Object.values(net.tokens).map((t) => ({ token: t.address, feed: t.feed, heartbeat: t.heartbeat }));

const artifact = await hre.artifacts.readArtifact("SimulationLens"), lens = new ethers.Interface(artifact.abi);
async function lensCall(name: "quote" | "simulate", args: any[], from: string) {
  const raw = await ethers.provider.send("eth_call", [{ from, to: LENS, data: lens.encodeFunctionData(name, args), gas: "0x5f5e100" }, "latest", { [LENS]: { code: artifact.deployedBytecode } }]);
  return lens.decodeFunctionResult(name, raw)[0];
}
const erc20 = (a: string) => new ethers.Contract(a, ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"], ethers.provider);

describe("Arbitrum One, fork cu starea reala", function () {
  this.timeout(300_000);
  let admin: any, executor: any, guardian: any, treasury: any, whale: any, c: Awaited<ReturnType<typeof deployContracts>>, snapshot: any, aToken: string;

  before(async () => {
    [admin, executor, guardian, treasury, whale] = await ethers.getSigners();
    const owners = { admin: admin.address, treasury: treasury.address, executor: executor.address, guardian: guardian.address };
    c = await deployContracts(ethers, net, owners);
    for (const s of configurationSteps(ethers, net, c, owners)) await (await s.run()).wait();
    expect(await c.arbitrage.paused()).to.equal(true); // dupa configurare ramane oprit
    await c.arbitrage.unpause();
    await helpers.setBalance(whale.address, ethers.parseEther("100000"));
    await whale.sendTransaction({ to: T.WETH, value: ethers.parseEther("50000"), data: "0xd0e30db0" }); // WETH.deposit()
    aToken = (await new ethers.Contract(net.aave.dataProvider, ["function getReserveTokensAddresses(address) view returns (address,address,address)"], ethers.provider).getReserveTokensAddresses(T.WETH))[0];
    snapshot = await helpers.takeSnapshot();
  });
  afterEach(async () => { await snapshot.restore(); snapshot = await helpers.takeSnapshot(); });

  /** Muta pretul unui fond printr-un schimb mare, ca un trader real. */
  async function push(router: string, abi: string, params: any, tokenIn: string, amount: bigint) {
    await (erc20(tokenIn).connect(whale) as any).approve(router, amount);
    await (new ethers.Contract(router, [abi], whale) as any).exactInputSingle(params);
  }
  const v3Abi = "function exactInputSingle((address tokenIn,address tokenOut,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 limitSqrtPrice)) returns (uint256)";

  /** Cauta marimea cea mai buna cu simulatorul, apoi executa prin contractul publicat si compara la ultimul wei. */
  async function findAndExecute(hops: Hop[], sizes: bigint[], minProfit = ethers.parseEther(net.loanAssets.WETH.minProfit)) {
    const asset = hops[0].tokenIn, quotes = await lensCall("quote", [lensNet, sizes.map(() => hops), sizes.map(() => asset), sizes], executor.address);
    const nets = quotes.map((q: any, i: number) => (q.ok ? q.outs[hops.length - 1] - sizes[i] - q.premium : -(10n ** 30n)));
    const best = nets.indexOf(nets.reduce((a: bigint, b: bigint) => (b > a ? b : a))), q = quotes[best], amount = sizes[best];
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    const request = (adapters: string[]) => ({
      opportunityId: ethers.id("fork " + hops.map((h) => h.data).join()), asset, amount, minProfit, deadline: now + 120,
      steps: hops.map((h, i) => ({ adapter: adapters[h.dex], tokenIn: h.tokenIn, tokenOut: h.tokenOut, quotedOut: q.outs[i], minOut: (q.outs[i] * 9_950n + 9_999n) / 10_000n, data: h.data })), guards: [],
    });
    const sim = await lensCall("simulate", [lensNet, lensTokens, { maxSlippageBps: 50, maxPriceDeviationBps: 200, minProfit }, request([one, two])], executor.address);
    if (!sim.ok) return { ok: false as const, net: nets[best], amount, error: c.arbitrage.interface.parseError(sim.reason) };
    const poolBefore = await erc20(T.WETH).balanceOf(aToken);
    // Aceeasi rezerva de 25% ca a motorului: intre estimare si executie trece un bloc, iar fondul Camelot isi scrie atunci istoricul, cu gas in plus.
    const execute = (c.arbitrage.connect(executor) as any).execute, r = request([c.uniswapAdapter.target as string, c.camelotAdapter.target as string]);
    const tx = await execute(r, { gasLimit: ((await execute.estimateGas(r)) * 125n) / 100n }), receipt = await tx.wait();
    const profit = await erc20(asset).balanceOf(treasury.address);
    expect(profit).to.equal(sim.profit); expect(profit).to.equal(nets[best]);
    expect(await erc20(T.WETH).balanceOf(aToken)).to.equal(poolBefore + q.premium); // Aave si-a primit banii inapoi, cu comision
    expect(await erc20(asset).balanceOf(c.arbitrage.target)).to.equal(0n);
    return { ok: true as const, profit, amount, premium: q.premium, gas: receipt.gasUsed };
  }
  const report = (name: string, r: any) => console.log(`      ${name}: imprumut ${ethers.formatEther(r.amount)} WETH, comision Aave ${ethers.formatEther(r.premium)}, profit ${ethers.formatEther(r.profit)} WETH, gas ${r.gas}`);
  const sizes = ["0.05", "0.1", "0.2", "0.4", "0.8", "1.5", "3", "6", "12"].map((v) => ethers.parseEther(v));

  it("toate adresele oficiale se confirma reciproc pe retea", async () => {
    const checks = await verifyAddresses(ethers, net);
    expect(checks.filter((x) => !x.ok).map((x) => `${x.name}: ${x.evidence}`)).to.deep.equal([]);
    expect(checks.length).to.be.greaterThan(25);
  });

  it("starea de acum: contractul refuza orice traseu care nu acopera costurile", async () => {
    const pairs: [string, Hop[]][] = [];
    for (const [name, data] of [["Camelot V3", ver(3)], ["Camelot V4", ver(4)]]) {
      const cam = (a: string, b: string): Hop => ({ dex: CAM, tokenIn: a, tokenOut: b, data }), uni = (a: string, b: string): Hop => ({ dex: UNI, tokenIn: a, tokenOut: b, data: fee(500) });
      pairs.push([`Uniswap -> ${name}`, [uni(T.WETH, T.USDC), cam(T.USDC, T.WETH)]], [`${name} -> Uniswap`, [cam(T.WETH, T.USDC), uni(T.USDC, T.WETH)]]);
    }
    for (const [name, hops] of pairs) {
      const r = await findAndExecute(hops, sizes.slice(0, 5));
      if (r.ok) report(`${name}, ocazie reala chiar acum`, r);
      else { expect(["InsufficientProfit", "PriceDeviationTooHigh"]).to.include(r.error?.name); console.log(`      ${name}: ${ethers.formatEther(r.net)} WETH la ${ethers.formatEther(r.amount)} WETH, respins (${r.error?.name})`); }
      await snapshot.restore(); snapshot = await helpers.takeSnapshot();
    }
  });

  /**
   * Un trader face un schimb tot mai mare, intr-o directie sau alta, pana cand apare o diferenta pe care contractul o accepta.
   * Fondurile Camelot sunt subtiri, deci nu stim dinainte ce suma muta pretul cu cateva zecimi de procent.
   */
  async function adaptive(name: string, a: string, b: string, trades: [string, bigint][], routeFor: (cheap: string) => Hop[], loans: bigint[]) {
    await c.arbitrage.setAssetLimits(T.WETH, ethers.parseEther("50"), ethers.parseEther("500"), minForTest);
    const start = await helpers.takeSnapshot(), router = net.camelot.v3.router, tried: string[] = [];
    for (const [tokenIn, amount] of trades) {
      const tokenOut = tokenIn === a ? b : a;
      await push(router, v3Abi, [tokenIn, tokenOut, whale.address, 2n ** 40n, amount, 0n, 0n], tokenIn, amount);
      const r = await findAndExecute(routeFor(tokenIn), loans, minForTest); // tokenul vandut de trader s-a ieftinit in acest fond
      if (r.ok) { report(name, r); await expectProfit(r); return; }
      tried.push(`${amount} ${r.error?.name}`); await start.restore();
    }
    expect.fail(`${name}: nicio incercare executabila: ${tried.join("; ")}`);
  }
  const minForTest = ethers.parseEther("0.000001"), eth = (l: string[]) => l.map((v) => ethers.parseEther(v)), usd = (l: string[]) => l.map((v) => ethers.parseUnits(v, 6));
  const expectProfit = async (r: any) => expect(r.profit).to.be.greaterThan(0n);
  const uni = (tokenIn: string, tokenOut: string, tier = 500): Hop => ({ dex: UNI, tokenIn, tokenOut, data: fee(tier) }), cam = (tokenIn: string, tokenOut: string, v: number): Hop => ({ dex: CAM, tokenIn, tokenOut, data: ver(v) });
  const small = eth(["0.001", "0.002", "0.005", "0.01", "0.02", "0.05", "0.1", "0.25", "0.5", "1", "2", "4"]);

  /** Balena are nevoie si de USDC: le cumpara dintr-un fond mare. */
  async function whaleGetsUsdc(amount = ethers.parseEther("20")) {
    await (erc20(T.WETH).connect(whale) as any).approve(net.uniswapV3.router, amount);
    await (new ethers.Contract(net.uniswapV3.router, ["function exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160)) returns (uint256)"], whale) as any).exactInputSingle([T.WETH, T.USDC, 500, whale.address, 2n ** 40n, amount, 0n, 0n]);
  }

  it("Camelot V3: dupa schimbul unui trader, arbitrajul complet cu Aave este profitabil", async () => {
    await whaleGetsUsdc();
    const trades: [string, bigint][] = [
      ...eth(["0.02", "0.1", "0.3", "0.6", "1", "2", "3", "4", "6"]).map((x): [string, bigint] => [T.WETH, x]),
      ...usd(["20", "100", "400", "1000", "2000", "4000", "8000", "15000"]).map((x): [string, bigint] => [T.USDC, x]),
    ];
    await adaptive("Uniswap / Camelot V3", T.WETH, T.USDC, trades, (cheap) => (cheap === T.WETH ? [uni(T.WETH, T.USDC), cam(T.USDC, T.WETH, 3)] : [cam(T.WETH, T.USDC, 3), uni(T.USDC, T.WETH)]), small);
  });

  it("Camelot V4: adaptorul lucreaza cu routerul adevarat (Algebra Integral)", async () => {
    // Fondurile V4 au acum taxe mari si lichiditate mica, deci verificam schimbul in sine, nu un arbitraj profitabil.
    const amount = ethers.parseEther("0.01"), before = await erc20(T.USDC).balanceOf(whale.address);
    await (new ethers.Contract(T.WETH, ["function transfer(address,uint256) returns (bool)"], whale) as any).transfer(c.camelotAdapter.target, amount);
    await (c.camelotAdapter.connect(whale) as any).swap([T.WETH, T.USDC, amount, 1n, whale.address, 2n ** 40n, ver(4)]);
    const got = (await erc20(T.USDC).balanceOf(whale.address)) - before;
    expect(got).to.be.greaterThan(0n);
    expect(await erc20(T.WETH).balanceOf(c.camelotAdapter.target)).to.equal(0n);
    console.log(`      0,01 WETH -> ${ethers.formatUnits(got, 6)} USDC prin Camelot V4`);
  });

  it("Camelot V2: arbitraj cu USDC.e", async () => {
    const abi = "function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256,uint256,address[],address,address,uint256)", amount = ethers.parseEther("0.35");
    await (erc20(T.WETH).connect(whale) as any).approve(net.camelot.v2.router, amount);
    await (new ethers.Contract(net.camelot.v2.router, [abi], whale) as any).swapExactTokensForTokensSupportingFeeOnTransferTokens(amount, 0n, [T.WETH, T["USDC.e"]], whale.address, ethers.ZeroAddress, 2n ** 40n);
    const r = await findAndExecute([{ dex: UNI, tokenIn: T.WETH, tokenOut: T["USDC.e"], data: fee(500) }, { dex: CAM, tokenIn: T["USDC.e"], tokenOut: T.WETH, data: ver(2) }], ["0.02", "0.05", "0.1", "0.15", "0.2", "0.3"].map((v) => ethers.parseEther(v)));
    expect(r.ok, String((r as any).error?.name)).to.equal(true); report("Uniswap -> Camelot V2", r);
  });

  it("triunghi: WETH -> USDC -> USDT -> WETH", async () => {
    const trades = eth(["0.02", "0.05", "0.1", "0.2", "0.3", "0.5", "0.8", "1.2"]).map((x): [string, bigint] => [T.WETH, x]);
    await adaptive("trei schimburi, doua DEX-uri", T.WETH, T.USDT, trades, () => [uni(T.WETH, T.USDC), uni(T.USDC, T.USDT, 100), cam(T.USDT, T.WETH, 3)], small);
  });

  it("oprirea de urgenta functioneaza si pe contractul publicat pe fork", async () => {
    await (c.arbitrage.connect(guardian) as any).pause();
    const r = { opportunityId: ethers.id("x"), asset: T.WETH, amount: 1n, minProfit: 1n, deadline: 2n ** 40n, steps: [], guards: [] };
    await expect((c.arbitrage.connect(executor) as any).execute(r)).to.be.revertedWithCustomError(c.arbitrage, "EnforcedPause");
  });
});
