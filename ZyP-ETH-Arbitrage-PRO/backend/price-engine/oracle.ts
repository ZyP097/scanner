import type { NetworkConfig } from "../config/network.js";
import { type Call, type Multicall, word } from "../rpc/multicall.js";

export interface OraclePrice { usd: number; updatedAt: number; feed: string; description: string }
const DECIMALS = "0x313ce567", LATEST = "0xfeaf968c";

/** Preturile Chainlink folosite la conversia in USD si la verificarea fondurilor. Nu inventam: fara pret proaspat, tokenul nu are pret. */
export class Oracle {
  private prices = new Map<string, OraclePrice>();
  private decimals = new Map<string, number>();
  sequencerUp: boolean | null = null;
  lastUpdate = 0;

  constructor(private readonly net: NetworkConfig, private readonly multicall: Multicall) {}

  calls(): Call[] {
    return [{ target: this.net.chainlink.sequencerUptimeFeed, data: LATEST }, ...Object.values(this.net.tokens).map((t) => ({ target: t.feed, data: LATEST }))];
  }

  async refresh(): Promise<void> {
    const tokens = Object.values(this.net.tokens);
    if (!this.decimals.size) {
      const r = await this.multicall.read(tokens.map((t) => ({ target: t.feed, data: DECIMALS })));
      tokens.forEach((t, i) => { if (r.results[i]) this.decimals.set(t.feed, Number(word(r.results[i], 0))); });
    }
    this.apply((await this.multicall.read(this.calls())).results);
  }

  apply(results: (string | null)[]): void {
    const now = Math.floor(Date.now() / 1000), [seq, ...rest] = results;
    this.sequencerUp = seq ? word(seq, 1) === 0n && now - Number(word(seq, 2)) > 3_600 : null;
    Object.values(this.net.tokens).forEach((t, i) => {
      const r = rest[i], d = this.decimals.get(t.feed), answer = r ? BigInt.asIntN(256, word(r, 1)) : 0n, updatedAt = r ? Number(word(r, 3)) : 0;
      if (d === undefined || answer <= 0n || now - updatedAt > t.heartbeat) this.prices.delete(t.address);
      else this.prices.set(t.address, { usd: Number(answer) / 10 ** d, updatedAt, feed: t.feed, description: `Chainlink ${t.symbol}/USD` });
    });
    this.lastUpdate = Date.now();
  }

  usd(address: string): number | null { return this.prices.get(address)?.usd ?? null; }
  price(address: string): OraclePrice | null { return this.prices.get(address) ?? null; }
  get eth(): number | null { return this.usd(this.net.tokens.WETH.address); }
  all() { return Object.values(this.net.tokens).map((t) => ({ symbol: t.symbol, address: t.address, ...(this.prices.get(t.address) ?? { usd: null, updatedAt: null, feed: t.feed, description: null }) })); }
}
