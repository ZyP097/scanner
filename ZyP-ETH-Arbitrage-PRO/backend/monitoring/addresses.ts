import type { NetworkConfig } from "../config/network.js";
import { Multicall, addressAt, word } from "../rpc/multicall.js";
import type { FailoverProvider } from "../rpc/client.js";

export interface AddressCheck { name: string; address: string; ok: boolean; detail: string }
const text = (h: string | null) => { if (!h) return ""; const len = Number(word(h, 1)); return Buffer.from(h.slice(130, 130 + len * 2), "hex").toString(); };

/** La pornire si apoi din ora in ora: contractele oficiale se recunosc reciproc pe retea? */
export async function verifyNetworkAddresses(provider: FailoverProvider, net: NetworkConfig): Promise<AddressCheck[]> {
  const same = (a: string | null, b: string) => a?.toLowerCase() === b.toLowerCase(), checks: { name: string; address: string; data: string; test: (h: string | null) => [boolean, string] }[] = [];
  const link = (name: string, address: string, data: string, expected: string) => checks.push({ name, address, data, test: (h) => [same(addressAt(h), expected), `${addressAt(h) ?? "fara raspuns"}`] });
  link("Aave PoolAddressesProvider -> Pool", net.aave.addressesProvider, "0x026b1d5f", net.aave.pool);
  link("Aave Pool -> PoolAddressesProvider", net.aave.pool, "0x0542975c", net.aave.addressesProvider);
  link("Uniswap SwapRouter -> Factory", net.uniswapV3.router, "0xc45a0155", net.uniswapV3.factory);
  for (const v of ["v2", "v3", "v4"] as const) link(`Camelot ${v.toUpperCase()} Router -> Factory`, net.camelot[v].router, "0xc45a0155", net.camelot[v].factory);
  for (const t of Object.values(net.tokens)) {
    checks.push({ name: `Zecimale ${t.symbol}`, address: t.address, data: "0x313ce567", test: (h) => [Number(word(h, 0)) === t.decimals, String(word(h, 0))] });
    const wanted = (t as any).feedDescription as string | undefined;
    checks.push({ name: `Oracol ${t.symbol}`, address: t.feed, data: "0x7284e416", test: (h) => [!!h && (!wanted || text(h) === wanted), text(h)] });
  }
  const { results } = await new Multicall(provider, net.multicall3).read(checks.map((c) => ({ target: c.address, data: c.data })));
  return checks.map((c, i) => { const [ok, detail] = c.test(results[i]); return { name: c.name, address: c.address, ok, detail }; });
}
