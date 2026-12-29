// Proba pe reteaua locala (scripts/local-world.ts): pune imprumutatorii de proba la adresele adevarate si face schimburi care deschid si inchid diferente.
import { Contract, JsonRpcProvider, parseEther, parseUnits } from "ethers";
import { readFileSync } from "node:fs";
import { artifact, LENDERS, sleep } from "./comun.js";
const w = JSON.parse(readFileSync(process.env.LOCAL_WORLD_FILE!, "utf8")), p = new JsonRpcProvider(w.rpc, 42161, { staticNetwork: true, cacheTimeout: -1 }), art = (n: string) => JSON.parse(readFileSync(new URL(`../ZyP-ETH-Arbitrage-PRO/artifacts/contracts/cercetare/MockLenders.sol/${n}.json`, import.meta.url), "utf8")).deployedBytecode;
for (const [a, n] of [[LENDERS.morpho, "MockMorpho"], [LENDERS.balancerV3, "MockBalancerV3"], [LENDERS.uniswapV4, "MockUniswapV4"]]) await p.send("hardhat_setCode", [a, art(n)]);
const me = await p.getSigner(5), T = w.network.tokens, mint = ["function mint(address,uint256)", "function approve(address,uint256) returns (bool)"], weth = new Contract(T.WETH.address, mint, me), usdc = new Contract(T.USDC.address, mint, me);
for (const a of [LENDERS.morpho, LENDERS.balancerV3, LENDERS.uniswapV4]) { await (await weth.mint(a, parseEther("100"))).wait(); await (await usdc.mint(a, parseUnits("200000", 6))).wait(); }
const bal = new Contract(LENDERS.balancerV3, ["function fund(address)"], me); await (await bal.fund(T.WETH.address)).wait(); await (await bal.fund(T.USDC.address)).wait();
await (await weth.mint(me.address, parseEther("100000"))).wait(); await (await usdc.mint(me.address, parseUnits("100000000", 6))).wait();
const cam = new Contract(w.network.camelot.v3.router, ["function exactInputSingle((address tokenIn,address tokenOut,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 limitSqrtPrice)) returns (uint256)"], me);
await (await weth.approve(cam.target, 2n ** 255n)).wait(); await (await usdc.approve(cam.target, 2n ** 255n)).wait();
console.log("GATA"); const until = Date.now() + Number(process.env.SECONDS ?? 40) * 1000;
for (let k = 0; Date.now() < until; k++) { // o diferenta la fiecare 4 secunde, inchisa dupa 0,6 sau 1,8 secunde
  await (await cam.exactInputSingle([T.WETH.address, T.USDC.address, me.address, 2n ** 40n, parseEther("2.2"), 0n, 0n])).wait(); await sleep(k % 2 ? 600 : 1800);
  await (await cam.exactInputSingle([T.USDC.address, T.WETH.address, me.address, 2n ** 40n, parseUnits("3400", 6), 0n, 0n])).wait(); await sleep(2_000);
}
