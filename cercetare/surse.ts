// Sarcina 1: sursele de imprumut fara comision de pe Arbitrum One. Adrese, comision, sold, pauza, imprumut de proba si gas.
import { AbiCoder, Interface, zeroPadValue } from "ethers";
import { loadNetwork } from "../ZyP-ETH-Arbitrage-PRO/backend/config/network.js";
import { Oracle } from "../ZyP-ETH-Arbitrage-PRO/backend/price-engine/oracle.js";
import { Multicall } from "../ZyP-ETH-Arbitrage-PRO/backend/rpc/multicall.js";
import { toNumber } from "../ZyP-ETH-Arbitrage-PRO/backend/shared/util.js";
import { artifact, CALLER, camelotOf, hex, LENDERS, LENS, Reader, Rotation } from "./comun.js";

const net = loadNetwork(), rpc = new Rotation(), multicall = new Multicall(rpc as any, net.multicall3), oracle = new Oracle(net, multicall), reader = new Reader(multicall);
const tokens = Object.values(net.tokens), coder = AbiCoder.defaultAbiCoder(), code = artifact("FreeLens").deployedBytecode, lens = new Interface(artifact("FreeLens").abi), proto = new Interface(artifact("ZyPArbitrageFree").abi);
const errors = [lens, proto, new Interface(["error Error(string)", "error Panic(uint256)", "error BalanceNotSettled()", "error CurrencyNotSettled()", "error E_FlashLoanNotRepaid()", "error E_OperationDisabled()", "error E_InsufficientCash()"])];
const explain = (d: string) => { if (!d || d === "0x") return "fara motiv"; for (const i of errors) try { const e = i.parseError(d); if (e) return e.name === "Error" ? String(e.args[0]) : `${e.name}(${e.args.map(String).join(",")})`; } catch { /* altul */ } return d.slice(0, 10); };
const f = (v: number, d = 2) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: 0 });

await oracle.refresh();
const B = Number(await rpc.send("eth_blockNumber", [])) - 8, head = await rpc.send("eth_getBlockByNumber", [hex(B), false]), usd = (a: string) => oracle.usd(a) ?? 0, when = new Date(Number(head.timestamp) * 1000).toISOString();
console.log(`\n=== SURSE DE IMPRUMUT, blocul ${B}, ${when}, gas ${Number(BigInt(head.baseFeePerGas)) / 1e9} gwei ===`);
console.log("preturi Chainlink: " + tokens.map((t) => `${t.symbol} ${usd(t.address)}`).join(", "));

// ---------- cod, comision, pauza ----------
for (const [k, a] of Object.entries(LENDERS)) { const c = await rpc.send("eth_getCode", [a, hex(B)]); console.log(`cod ${k} ${a}: ${(c.length - 2) / 2} octeti`); }
const [premium, m0, m1, v3p, v3ps, v3w, v3b, v3u, v2p, v2c, v4o, v4c, dm, dOwner, mdFee] = await reader.read([
  [net.aave.pool, "FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)"], [LENDERS.morpho, "owner() view returns (address)"], [LENDERS.morpho, "feeRecipient() view returns (address)"],
  [LENDERS.balancerV3, "isVaultPaused() view returns (bool)"], [LENDERS.balancerV3, "getVaultPausedState() view returns (bool,uint32,uint32)"], [LENDERS.balancerV3, "getPauseWindowEndTime() view returns (uint32)"], [LENDERS.balancerV3, "getBufferPeriodEndTime() view returns (uint32)"], [LENDERS.balancerV3, "areBuffersPaused() view returns (bool)"],
  [LENDERS.balancerV2, "getPausedState() view returns (bool,uint256,uint256)"], [LENDERS.balancerV2, "getProtocolFeesCollector() view returns (address)"],
  [LENDERS.uniswapV4, "owner() view returns (address)"], [LENDERS.uniswapV4, "protocolFeeController() view returns (address)"],
  [LENDERS.dolomite, "getNumMarkets() view returns (uint256)"], [LENDERS.dolomite, "owner() view returns (address)"], [LENDERS.midnight, "owner() view returns (address)"],
], B);
const [v2fee, v2swap] = v2c ? await reader.read([[v2c, "getFlashLoanFeePercentage() view returns (uint256)"], [v2c, "getSwapFeePercentage() view returns (uint256)"]], B) : [null, null], day = (s: any) => (s ? new Date(Number(s) * 1000).toISOString().slice(0, 10) : "?");
console.log(`Aave V3: FLASHLOAN_PREMIUM_TOTAL = ${premium} bps`);
console.log(`Morpho: nu are functie de comision pentru flash loan; owner ${m0}, feeRecipient ${m1}`);
console.log(`Balancer V3: isVaultPaused = ${v3p}, stare ${v3ps}, fereastra de pauza pana la ${day(v3w)}, tampon pana la ${day(v3b)}, buffere oprite ${v3u}; nu are functie de comision pentru flash loan`);
console.log(`Balancer V2: getPausedState = ${v2p ? `${v2p[0]}, fereastra pana la ${day(v2p[1])}, tampon pana la ${day(v2p[2])}` : "?"}; getFlashLoanFeePercentage = ${v2fee} (colector ${v2c}), taxa de schimb ${v2swap}`);
console.log(`Uniswap V4: owner ${v4o}, protocolFeeController ${v4c}; nu are functie de pauza si nici de comision pentru take/settle`);
console.log(`Dolomite: ${dm} piete, owner ${dOwner}; Midnight: owner ${mdFee}`);

// ---------- solduri ----------
const aTokens = (await reader.read(tokens.map((t) => [net.aave.dataProvider, "getReserveTokensAddresses(address) view returns (address,address,address)", [t.address]]), B)).map((r) => r?.[0] as string | undefined);
const flags = await reader.read(tokens.flatMap((t): any => [[net.aave.dataProvider, "getFlashLoanEnabled(address) view returns (bool)", [t.address]], [net.aave.dataProvider, "getPaused(address) view returns (bool)", [t.address]]]), B);
console.log("Aave, flash loan pornit/pauza: " + tokens.map((t, i) => `${t.symbol} ${flags[2 * i]}/${flags[2 * i + 1]}`).join(", "));
const balance = "balanceOf(address) view returns (uint256)", holders: [string, (i: number) => string | undefined][] = [["Aave V3", (i) => aTokens[i]], ["Morpho", () => LENDERS.morpho], ["Balancer V3", () => LENDERS.balancerV3], ["Balancer V2", () => LENDERS.balancerV2], ["Uniswap V4", () => LENDERS.uniswapV4], ["Dolomite", () => LENDERS.dolomite], ["Morpho Midnight", () => LENDERS.midnight]];
const got = await reader.read(holders.flatMap(([, h]) => tokens.map((t, i): any => [t.address, balance, [h(i) ?? LENS]])), B), have = new Map<string, bigint[]>();
holders.forEach(([name], k) => have.set(name, tokens.map((_, i) => got[k * tokens.length + i] ?? 0n)));
const [v4eth, ...v3res] = await reader.read([[net.multicall3, "getEthBalance(address) view returns (uint256)", [LENDERS.uniswapV4]], ...tokens.map((t): any => [LENDERS.balancerV3, "getReservesOf(address) view returns (uint256)", [t.address]])], B);
// Euler V2: cate un fond (vault) pentru fiecare token; imprumutul se face dintr-un singur vault
const n = Number((await reader.read([[LENDERS.eulerFactory, "getProxyListLength() view returns (uint256)"]], B))[0] ?? 0), vaults: string[] = [];
for (let i = 0; i < n; i += 200) vaults.push(...((await reader.read([[LENDERS.eulerFactory, "getProxyListSlice(uint256,uint256) view returns (address[])", [i, Math.min(n, i + 200)]]], B))[0] ?? []));
const ev = await reader.read(vaults.flatMap((v): any => [[v, "asset() view returns (address)"], [v, "cash() view returns (uint256)"], [v, "hookConfig() view returns (address,uint32)"], [v, "symbol() view returns (string)"]]), B), euler = tokens.map(() => ({ vault: "", cash: 0n, symbol: "", total: 0n, count: 0 }));
vaults.forEach((v, k) => { const i = tokens.findIndex((t) => t.address.toLowerCase() === String(ev[4 * k]).toLowerCase()); if (i < 0) return; const cash = ev[4 * k + 1] ?? 0n, hooked = Number(ev[4 * k + 2]?.[1] ?? 0) & (1 << 12), e = euler[i]; e.count++; if (hooked) return; e.total += cash; if (cash > e.cash) Object.assign(e, { vault: v, cash, symbol: ev[4 * k + 3] }); });
have.set("Euler V2 (cel mai mare vault)", euler.map((e) => e.cash));
console.log(`\nSOLDURI (token | USD), blocul ${B}`); console.log(["sursa", ...tokens.map((t) => t.symbol), "total USD"].join(" | "));
for (const [name, l] of have) console.log([name, ...l.map((v, i) => `${f(toNumber(v, tokens[i].decimals), 4)} (${f(toNumber(v, tokens[i].decimals) * usd(tokens[i].address), 0)} $)`), f(l.reduce((s, v, i) => s + toNumber(v, tokens[i].decimals) * usd(tokens[i].address), 0), 0) + " $"].join(" | "));
console.log(`Uniswap V4, ETH nativ: ${f(toNumber(v4eth ?? 0n, 18), 4)} ETH (${f(toNumber(v4eth ?? 0n, 18) * (oracle.eth ?? 0), 0)} $)`);
console.log("Balancer V3 getReservesOf: " + tokens.map((t, i) => `${t.symbol} ${f(toNumber(v3res[i] ?? 0n, t.decimals), 4)}`).join(", "));
console.log(`Euler V2: ${n} vault-uri; ` + tokens.map((t, i) => `${t.symbol}: ${euler[i].count} vault-uri, ${euler[i].symbol} ${euler[i].vault}`).join("; "));

// ---------- imprumut de proba: suma ceruta, inapoiata fara niciun ban in plus ----------
type Hop = { dex: number; tokenIn: string; tokenOut: string; data: string };
async function probe(kind: number, target: string, extra: bigint, asset: string, amount: bigint, hops: Hop[] = [], cushion = 0n) {
  const data = lens.encodeFunctionData("probe", [{ kind, target, extra, asset, amount, uni: zeroPadValue("0x01", 20), cam: zeroPadValue("0x02", 20), hops }, net.uniswapV3.router, camelotOf(net), cushion]);
  try { const raw = await rpc.callWithOverride({ from: CALLER, to: LENS, data, gas: "0x2faf080" }, hex(B), { [LENS]: { code, balance: "0x3635c9adc5dea00000" } }), p = lens.decodeFunctionResult("probe", raw)[0]; return { ok: p.ok as boolean, gas: Number(p.gasUsed), paid: (p.before as bigint) - (p.afterwards as bigint), out: p.out as bigint, reason: p.ok ? "" : explain(p.reason) }; }
  catch (e: any) { return { ok: false, gas: 0, paid: 0n, out: 0n, reason: `apel: ${String(e.message).slice(0, 60)}` }; }
}
const markets = await reader.read(tokens.map((t): any => [LENDERS.dolomite, "getMarketIdByTokenAddress(address) view returns (uint256)", [t.address]]), B);
const kinds: [string, number, (i: number) => string, (i: number) => bigint][] = [["Morpho", 1, () => LENDERS.morpho, () => 0n], ["Balancer V3", 2, () => LENDERS.balancerV3, () => 0n], ["Balancer V2", 3, () => LENDERS.balancerV2, () => 0n], ["Uniswap V4", 4, () => LENDERS.uniswapV4, () => 0n], ["Euler V2 (cel mai mare vault)", 6, (i) => euler[i].vault, () => 0n], ["Dolomite", 7, () => LENDERS.dolomite, (i) => markets[i] ?? 0n], ["Morpho Midnight", 8, () => LENDERS.midnight, () => 0n]];
console.log("\nIMPRUMUT DE PROBA prin eth_call: tot soldul, inapoiat exact, fara bani proprii (ok = nu se cere comision)");
for (const [name, kind, target, extra] of kinds) {
  const list = await Promise.all(tokens.map(async (t, i) => { const all = have.get(name)![i]; if (all === 0n || !target(i)) return `${t.symbol} -`; const r = await probe(kind, target(i), extra(i), t.address, all); return `${t.symbol} ${r.ok ? `ok, platit ${r.paid}` : `NU: ${r.reason}`}`; }));
  console.log(`${name}: ${list.join(" | ")}`);
}
// ---------- gasul imprumutului, in acelasi bloc si cu aceeasi suma ----------
const W = net.tokens.WETH.address, U = net.tokens.USDC.address, one = 10n ** 18n, wi = tokens.findIndex((t) => t.symbol === "WETH"), fee = (v: number) => coder.encode(["uint24"], [v]), ver = (v: number) => coder.encode(["uint8"], [v]);
const pools = await reader.read([[net.uniswapV3.factory, "getPool(address,address,uint24) view returns (address)", [W, U, 500]], [net.camelot.v3.factory, "poolByPair(address,address) view returns (address)", [W, U]]], B);
const route: Hop[] = [{ dex: 0, tokenIn: W, tokenOut: U, data: fee(500) }, { dex: 1, tokenIn: U, tokenOut: W, data: ver(3) }], back: Hop[] = [{ dex: 1, tokenIn: W, tokenOut: U, data: ver(3) }, { dex: 0, tokenIn: U, tokenOut: W, data: fee(500) }];
const all: [string, number, string, bigint][] = [["Aave V3 flashLoanSimple", 0, net.aave.pool, 0n], ["Morpho flashLoan", 1, LENDERS.morpho, 0n], ["Balancer V3 unlock/sendTo/settle", 2, LENDERS.balancerV3, 0n], ["Balancer V2 flashLoan", 3, LENDERS.balancerV2, 0n], ["Uniswap V4 unlock/take/settle, WETH", 4, LENDERS.uniswapV4, 0n], ["Uniswap V4, ETH nativ impachetat", 5, LENDERS.uniswapV4, 0n], ["Euler V2 flashLoan", 6, euler[wi].vault || W, 0n], ["Dolomite operate", 7, LENDERS.dolomite, markets[wi] ?? 0n], ["Morpho Midnight flashLoan", 8, LENDERS.midnight, 0n]];
for (const amount of [one / 100n, one]) {
  console.log(`\nGAS (gasleft in lens, fara 21.000, calldata si rambursari de gas), imprumut ${toNumber(amount, 18)} WETH, blocul ${B}`);
  const rows = await Promise.all([...all.map(async ([name, kind, target, extra]) => ({ name, bare: await probe(kind, target, extra, W, amount, [], one), full: await probe(kind, target, extra, W, amount, route, one) })), (async () => ({ name: "Fara imprumut: flash swap Uniswap V3 -> Camelot V3", bare: null, full: await probe(9, pools[0], BigInt(W) < BigInt(U) ? 1n : 0n, W, amount, route, one) }))(), (async () => ({ name: "Fara imprumut: flash swap Camelot V3 -> Uniswap V3", bare: null, full: await probe(9, pools[1], BigInt(W) < BigInt(U) ? 1n : 0n, W, amount, back, one) }))()]);
  const base = rows[0];
  for (const r of rows) console.log(`${r.name}: ${r.bare ? (r.bare.ok ? `imprumut gol ${r.bare.gas} gas (${r.bare.gas - base.bare!.gas >= 0 ? "+" : ""}${r.bare.gas - base.bare!.gas} fata de Aave), platit in plus ${r.bare.paid} wei` : `imprumut gol NU: ${r.bare.reason}`) : "-"} | cu doua schimburi ${r.full.ok ? `${r.full.gas} gas (${r.full.gas - base.full.gas >= 0 ? "+" : ""}${r.full.gas - base.full.gas}), pierdut ${r.full.paid} wei` : `NU: ${r.full.reason}`}`);
}
console.log("\nservere:\n  " + rpc.report());
