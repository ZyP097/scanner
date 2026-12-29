// Verificarea pe retea a fiecarei adrese din config/arbitrum.json. Contractele trebuie sa se confirme reciproc.
import type { HardhatEthers } from "@nomicfoundation/hardhat-ethers/types";
import type { NetworkConfig } from "./config.js";

export interface Check { group: string; name: string; address: string; ok: boolean; evidence: string }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function verifyAddresses(ethers: HardhatEthers, net: NetworkConfig): Promise<Check[]> {
  const out: Check[] = [];
  const at = (address: string, abi: string[]) => new ethers.Contract(address, abi, ethers.provider);
  const add = async (group: string, name: string, address: string, test: () => Promise<[boolean, string]>) => {
    let ok = false, evidence = "";
    try {
      if ((await ethers.provider.getCode(address)).length <= 2) throw new Error("nu exista cod la aceasta adresa");
      [ok, evidence] = await test();
    } catch (e: any) { evidence = (e.shortMessage ?? e.message).slice(0, 160); }
    out.push({ group, name, address, ok, evidence });
  };
  const now = Math.floor(Date.now() / 1000);

  await add("Aave V3", "PoolAddressesProvider", net.aave.addressesProvider, async () => {
    const pool = await at(net.aave.addressesProvider, ["function getPool() view returns (address)"]).getPool();
    return [same(pool, net.aave.pool), `getPool() = ${pool}`];
  });
  await add("Aave V3", "Pool", net.aave.pool, async () => {
    const c = at(net.aave.pool, ["function ADDRESSES_PROVIDER() view returns (address)", "function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)"]);
    const provider = await c.ADDRESSES_PROVIDER(), premium = await c.FLASHLOAN_PREMIUM_TOTAL();
    return [same(provider, net.aave.addressesProvider) && premium <= 100n, `ADDRESSES_PROVIDER() = ${provider}, comision flash loan ${Number(premium) / 100}%`];
  });
  await add("Uniswap V3", "Factory", net.uniswapV3.factory, async () => {
    const c = at(net.uniswapV3.factory, ["function feeAmountTickSpacing(uint24) view returns (int24)"]);
    const s = await Promise.all(net.uniswapV3.feeTiers.map((f) => c.feeAmountTickSpacing(f)));
    return [s.join() === "1,10,60,200", `feeAmountTickSpacing(${net.uniswapV3.feeTiers.join("/")}) = ${s.join("/")}`];
  });
  await add("Uniswap V3", "SwapRouter", net.uniswapV3.router, async () => {
    const c = at(net.uniswapV3.router, ["function factory() view returns (address)", "function WETH9() view returns (address)"]);
    const [f, w] = [await c.factory(), await c.WETH9()];
    return [same(f, net.uniswapV3.factory) && same(w, net.tokens.WETH.address), `factory() = ${f}, WETH9() = ${w}`];
  });
  for (const v of ["v2", "v3", "v4"] as const) {
    const { factory, router } = net.camelot[v], native = v === "v2" ? "WETH" : "WNativeToken";
    await add("Camelot", `${v.toUpperCase()} Router`, router, async () => {
      const c = at(router, ["function factory() view returns (address)", `function ${native}() view returns (address)`]);
      const [f, w] = [await c.factory(), await c[native]()];
      return [same(f, factory) && same(w, net.tokens.WETH.address), `factory() = ${f}, ${native}() = ${w}`];
    });
    await add("Camelot", `${v.toUpperCase()} Factory`, factory, async () => {
      const fn = v === "v2" ? "getPair" : "poolByPair", stable = v === "v2" ? net.tokens["USDC.e"] : net.tokens.USDC;
      const p = await at(factory, [`function ${fn}(address,address) view returns (address)`])[fn](net.tokens.WETH.address, stable.address);
      return [!/^0x0+$/.test(p), `fondul WETH/USDC = ${p}`];
    });
  }
  await add("Chainlink", "Sequencer Uptime Feed", net.chainlink.sequencerUptimeFeed, async () => {
    const c = at(net.chainlink.sequencerUptimeFeed, ["function description() view returns (string)", "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"]);
    const [d, r] = [await c.description(), await c.latestRoundData()];
    return [/Sequencer Uptime/.test(d) && r[1] === 0n && r[2] > 0n, `"${d}", raspuns ${r[1]}, functioneaza din ${new Date(Number(r[2]) * 1000).toISOString().slice(0, 10)}`];
  });
  for (const [symbol, t] of Object.entries(net.tokens)) {
    await add("Tokenuri", symbol, t.address, async () => {
      const c = at(t.address, ["function symbol() view returns (string)", "function decimals() view returns (uint8)"]);
      const [s, d] = [await c.symbol(), await c.decimals()];
      return [Number(d) === t.decimals, `symbol() = ${s}, decimals() = ${d}`];
    });
    await add("Chainlink", `${t.feedDescription}${symbol === "USDC.e" ? " (USDC.e)" : ""}`, t.feed, async () => {
      const c = at(t.feed, ["function description() view returns (string)", "function decimals() view returns (uint8)", "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"]);
      const [d, dec, r] = [await c.description(), await c.decimals(), await c.latestRoundData()], age = now - Number(r[3]);
      return [d === t.feedDescription && r[1] > 0n && age < t.heartbeat, `"${d}", pret ${(Number(r[1]) / 10 ** Number(dec)).toPrecision(8)}, actualizat acum ${age} s`];
    });
  }
  return out;
}
