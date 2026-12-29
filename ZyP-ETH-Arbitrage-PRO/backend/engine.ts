import { Wallet } from "ethers";
import { Analyzer } from "./ai-analyzer/analyzer.js";
import type { Cache } from "./cache/redis.js";
import type { Env } from "./config/env.js";
import type { NetworkConfig } from "./config/network.js";
import { defaultSettings, type Settings, looserThan, settingsSchema } from "./config/settings.js";
import type { Database } from "./db/database.js";
import { Executor, revertData } from "./executor/executor.js";
import { CONFIRMATION_PHRASE, type GateItem, liveChecklist } from "./executor/live-gate.js";
import { buildRequest, opportunityId } from "./executor/request.js";
import { GasEngine } from "./gas-engine/gas.js";
import { auctionBid } from "./mev-protection/auction.js";
import { assessMev, checkSequencerEndpoint } from "./mev-protection/mev.js";
import { Metrics } from "./monitoring/metrics.js";
import { verifyNetworkAddresses } from "./monitoring/addresses.js";
import { chain, impactBps, legCurve } from "./price-engine/amm.js";
import { Oracle } from "./price-engine/oracle.js";
import { Lens } from "./profit-engine/lens.js";
import { computeCosts } from "./profit-engine/profit.js";
import { CircuitBreaker } from "./risk-manager/breaker.js";
import { assess } from "./risk-manager/risk.js";
import { FailoverProvider } from "./rpc/client.js";
import { HeadStream } from "./rpc/heads.js";
import { Multicall } from "./rpc/multicall.js";
import { discoverPools, parseState, refreshLiquidity, spotPrice, stateCalls } from "./scanner/pools.js";
import { findRoutes, pathText } from "./scanner/routes.js";
import { Bus } from "./shared/events.js";
import { log } from "./shared/logger.js";
import type { MarketRow, Mode, Opportunity, Pool, PoolState, RouteEstimate } from "./shared/types.js";
import { dollars, errorText, fromNumber, human, percent, sleep, toNumber } from "./shared/util.js";

const logger = log("motor");
const ZERO_ADAPTERS = { uniswap: "0x0000000000000000000000000000000000000001", camelot: "0x0000000000000000000000000000000000000002" };
const TYPICAL_GAS = 900_000n; // un arbitraj cu doua schimburi, masurat pe fork; filtreaza diferentele care nu acopera nici gasul
const CONTRACT_OVERHEAD = 230_000n; // verificarile contractului principal peste schimburi; masurat in teste, folosit doar la afisare

/** Leaga toate modulele: citeste piata, cauta trasee, simuleaza, analizeaza, verifica riscul si, daca este permis, executa. */
export class Engine {
  readonly bus = new Bus();
  readonly metrics = new Metrics();
  readonly provider: FailoverProvider;
  readonly multicall: Multicall;
  readonly oracle: Oracle;
  readonly lens: Lens;
  readonly gas: GasEngine;
  readonly analyzer: Analyzer;
  readonly breaker: CircuitBreaker;
  readonly executor: Executor;
  settings: Settings = defaultSettings();
  pools: Pool[] = [];
  readonly states = new Map<string, PoolState>();
  readonly volumes = new Map<string, number>();
  readonly rows = new Map<string, MarketRow>();
  readonly recent: Opportunity[] = [];
  estimates: RouteEstimate[] = [];
  scans = 0; changes = 0; startedAt = Date.now(); lastScanAt = 0; lastBlock: number | null = null; scanMs = 0; running = false;
  addressChecks: Awaited<ReturnType<typeof verifyNetworkAddresses>> | null = null;
  sequencerEndpoint: { ok: boolean; detail: string } | null = null;
  lastSimulation: { ok: boolean; at: number; detail: string } | null = null;
  aaveLiquidity: Record<string, number> = {};
  infrastructureUsd = 0;
  heads: HeadStream | null = null;
  /** Cotatii exacte care nu au reusit la ultima actualizare a tabelului, cu motivul lor. */
  quoteFailures: Record<string, number> = {};
  private anomalies = new Map<string, { text: string; until: number }>();
  private lastRaw = ""; private readonly cooldown = new Map<string, number>(); private readonly timers: NodeJS.Timeout[] = []; private stopping = false; private rpcErrors = 0; private deciding = false; private readonly known = new Map<string, { signature: string; netUsd: number }>();

  constructor(readonly env: Env, readonly net: NetworkConfig, readonly db: Database, readonly cache: Cache) {
    this.provider = new FailoverProvider(env.EXECUTION_MODE === "TEST" ? [env.TEST_RPC_URL] : env.RPC_URLS, net.chainId, env.EXECUTION_MODE === "TEST" ? 60_000 : 6_000);
    this.provider.onError = (host, message) => { this.rpcErrors++; this.metrics.inc("zyp_rpc_errors_total", "Erori ale serverelor RPC", { host }); logger.debug({ host }, message); };
    this.multicall = new Multicall(this.provider, net.multicall3);
    this.oracle = new Oracle(net, this.multicall); this.lens = new Lens(this.provider, net); this.gas = new GasEngine(this.provider);
    this.analyzer = new Analyzer(this.settings.executionLatencyMs);
    this.breaker = new CircuitBreaker(this.bus, () => this.settings.maxFailedTransactions);
    this.executor = new Executor({ env, net, provider: this.provider, lens: this.lens, gas: this.gas, oracle: this.oracle, db, cache, breaker: this.breaker, bus: this.bus, metrics: this.metrics, settings: () => this.settings, explorer: net.explorer });
    this.analyzer.onClosed = (g) => { if (db.ok) void db.saveGap(g, this.practice).catch((e) => logger.warn(errorText(e))); };
    this.infrastructureUsd = this.infrastructureShare(0);
    if (env.WS_RPC_URL && env.EXECUTION_MODE !== "TEST") this.heads = new HeadStream(env.WS_RPC_URL, () => this.wakeUp());
    this.breaker.onChange = (s) => { if ((s.open || s.emergencyStop) && this.executor.mode === "LIVE") this.executor.mode = "SIMULATION"; if (db.ok && this.restored) void db.putSetting("breaker", s, "sistem").catch((e) => logger.warn(errorText(e))); };
    this.bus.on("system", (e) => void cache.publish("events", e)); // alte servicii pot asculta canalul zyp:events
    this.bus.on("opportunity", (o) => { if (!this.recent.includes(o)) { this.recent.unshift(o); this.recent.length = Math.min(this.recent.length, 200); } });
  }

  get mode(): Mode { return this.executor.mode; }

  // ---------- pornire si oprire ----------
  async start() {
    if (this.db.ok) await this.restore();
    if (this.env.EXECUTION_MODE === "TEST") {
      if (!(await Executor.isLocalFork(this.provider))) throw new Error("Modul TEST cere un fork local (Hardhat sau Anvil). Nodul configurat nu este unul.");
      this.executor.mode = "TEST";
    }
    await this.until("prețurile Chainlink", async () => { await this.oracle.refresh(); if (this.oracle.eth === null) throw new Error("ETH/USD nu are preț proaspăt"); });
    await this.until("fondurile", async () => { this.pools = await discoverPools(this.net, this.multicall, this.oracle, 300); if (!this.pools.length) throw new Error("niciun fond găsit"); });
    await this.executor.refreshContract().catch((e) => logger.warn(errorText(e)));
    if (this.db.ok) await this.executor.recover();
    this.running = true; this.startedAt = Date.now();
    this.every(10_000, () => this.oracle.refresh());
    this.every(600_000, async () => { this.pools = await discoverPools(this.net, this.multicall, this.oracle, 300); await this.refreshVolumes(); if (this.db.ok) await this.db.savePools(this.pools, this.volumes); }, true);
    this.every(60_000, () => refreshLiquidity(this.pools, this.multicall, this.oracle));
    this.every(5_000, () => this.refreshRows(), true);
    this.every(60_000, () => this.sample());
    this.every(15_000, () => this.health(), true);
    this.every(60_000, () => this.refreshAave(), true);
    this.every(3_600_000, async () => { this.addressChecks = await verifyNetworkAddresses(this.provider, this.net); if (this.env.EXECUTION_MODE !== "TEST") this.sequencerEndpoint = await checkSequencerEndpoint(this.net); if (this.db.ok) await this.db.prune(); }, true);
    this.every(30_000, () => this.executor.refreshContract());
    this.every(5_000, () => this.executor.recover()); // o tranzactie ramasa fara rezultat este cautata pana cand il are
    this.heads?.start(); void this.loop();
    void sleep(1_500).then(() => this.refreshRows()).catch((e) => logger.warn(errorText(e))); // tabelul apare imediat dupa prima scanare
    logger.info({ fonduri: this.pools.length, mod: this.mode, servere: this.provider.endpoints.length }, "motor pornit");
    this.bus.notify("BOT_STARTED", "info", `Bot pornit în modul ${this.mode}, ${this.pools.length} fonduri urmărite`);
  }
  /** Setarile, opririle si istoricul analizatorului. Daca baza de date porneste mai greu decat motorul, se citesc cand apare; pana atunci nu se executa nimic. */
  private restored = false; private changed = false;
  private async restore() {
    await this.db.migrate(); const saved = settingsSchema.safeParse(await this.db.getSetting<Settings>("settings")), b = await this.db.getSetting<any>("breaker");
    if (saved.success && !this.changed) this.settings = saved.data; else if (this.changed) await this.db.putSetting("settings", this.settings, "sistem");
    const stopped = this.breaker.blocked; if (b && !stopped) this.breaker.restore(b); // o oprire facuta intre timp ramane
    this.analyzer.setHorizon(this.settings.executionLatencyMs); this.analyzer.load(await this.db.loadGaps(this.practice)); await this.db.saveTokens(Object.values(this.net.tokens));
    this.restored = true; if (stopped) await this.db.putSetting("breaker", this.breaker.state(), "sistem");
  }
  /** Retea de proba: ce se intampla aici nu spune nimic despre concurenta de pe piata reala. */
  private get practice() { return this.env.EXECUTION_MODE === "TEST"; }

  async stop() {
    this.stopping = true; this.running = false; this.executor.closed = true; this.heads?.stop(); this.wake?.(); for (const t of this.timers) clearInterval(t);
    for (let i = 0; i < 240 && this.executor.working; i++) await sleep(250); // o tranzactie trimisa isi primeste rezultatul; altfel il cautam la pornire
    this.bus.notify("BOT_STOPPED", "info", `Bot oprit după ${this.scans} scanări`);
    await sleep(300);
  }
  private async until(what: string, f: () => Promise<void>) {
    for (let k = 0; !this.stopping; k++) try { return await f(); } catch (e) { logger.warn(`${what}: ${errorText(e)}`); if (k === 5) this.bus.notify("RPC_ERROR", "critical", `Nu pot citi ${what} din rețea`); await sleep(Math.min(30_000, 1_000 * 2 ** k)); }
  }
  private every(ms: number, f: () => Promise<unknown>, now = false) {
    let busy = false; const run = async () => { if (busy || this.stopping) return; busy = true; try { await f(); } catch (e) { logger.warn(errorText(e)); } finally { busy = false; } };
    this.timers.push(setInterval(run, ms)); if (now) void run();
  }

  // ---------- scanarea ----------
  private async loop() {
    let failures = 0;
    while (!this.stopping) {
      const t = performance.now();
      try { await this.scan(); failures = 0; } catch (e) {
        if (++failures === 5) this.bus.notify("RPC_ERROR", "warning", `Scanarea eșuează: ${errorText(e)}`);
        logger.debug(errorText(e));
      }
      this.scanMs = performance.now() - t;
      await this.pause(Math.max(20, this.env.SCAN_INTERVAL_MS - this.scanMs) + (failures > 3 ? 1_000 : 0));
    }
  }

  private wake: (() => void) | null = null; private newBlock = false;
  /** Un bloc nou, anuntat prin WebSocket, porneste scanarea imediat. */
  private wakeUp() { this.newBlock = true; this.wake?.(); }
  private pause(ms: number) {
    if (this.newBlock) { this.newBlock = false; return Promise.resolve(); }
    return new Promise<void>((r) => { const done = () => { clearTimeout(t); this.wake = null; this.newBlock = false; r(); }, t = setTimeout(done, ms); this.wake = done; });
  }

  async scan() {
    const pools = this.pools, calls = pools.map(stateCalls), read = await this.newest(calls.flat());
    this.scans++; this.metrics.inc("zyp_scans_total", "Scanări făcute"); if (!read) return;
    const { blockNumber, results } = read; this.lastScanAt = Date.now(); this.lastBlock = blockNumber;
    const raw = results.join(), now = Date.now();
    if (raw !== this.lastRaw) {
      this.lastRaw = raw; this.changes++;
      let i = 0;
      pools.forEach((p, k) => { const s = parseState(p, results.slice(i, (i += calls[k].length))); if (s) this.states.set(p.id, s); else this.states.delete(p.id); });
      this.observe(pools);
      const assets = Object.keys(this.net.loanAssets).map((s) => this.net.tokens[s]);
      this.estimates = findRoutes(pools, this.states, assets, 0.0005, 400, (a) => this.oracle.usd(a), this.settings.minPoolLiquidityUsd);
      const alive = new Set(this.estimates.filter((e) => e.netAfterLoanFee > 0).map((e) => this.gapKey(e)));
      for (const k of this.known.keys()) if (!alive.has(k)) this.known.delete(k); // diferenta s-a inchis: data viitoare este alta oportunitate
    }
    const gasUsd = toNumber(this.gas.lastPriceWei * TYPICAL_GAS, 18) * (this.oracle.eth ?? 0);
    this.analyzer.observeGaps(this.estimates, (a) => this.oracle.usd(a), gasUsd, now);
    // o diferenta care persista este reluata la 3 secunde, chiar daca preturile nu s-au mai miscat
    if (this.deciding) return;
    const good = this.estimates.filter((e) => e.netAfterLoanFee > 0 && this.netUsd(e) > gasUsd * 0.5 && (this.cooldown.get(e.route.id) ?? 0) < now).sort((a, b) => this.netUsd(b) - this.netUsd(a)).slice(0, 3);
    if (!good.length) return;
    for (const e of good) this.cooldown.set(e.route.id, now + 3_000);
    if (this.cooldown.size > 2_000) for (const [k, v] of this.cooldown) if (v < now) this.cooldown.delete(k);
    this.deciding = true;
    void this.decide(good, blockNumber).catch((x) => logger.warn(errorText(x))).finally(() => { this.deciding = false; });
  }
  /**
   * Arbitrum face un bloc la 250 ms. Daca numarul blocului sta pe loc sau scade la trei citiri la rand, serverul a ramas probabil in urma:
   * intrebam altul si il credem pe cel mai nou. Zece citiri la rand sub numarul retinut inseamna ca numarul retinut era gresit.
   */
  private async newest(calls: Parameters<Multicall["read"]>[0]) {
    let r = await this.multicall.read(calls); const last = this.lastBlock; if (r.blockNumber === null || last === null || r.blockNumber > last) { this.standing = 0; return r; }
    if (++this.standing % 3 === 0 && this.provider.endpoints.length > 1) {
      const other = await this.multicall.read(calls, "latest", r.host).catch(() => null);
      if (other && (other.blockNumber ?? 0) > r.blockNumber!) { this.provider.setAside(r.host, `a rămas la blocul ${r.blockNumber}`); r = other; }
    }
    return r.blockNumber! >= last || this.standing >= 10 ? r : null;
  }
  private standing = 0;
  private gapKey(e: RouteEstimate) { return e.route.legs.map((l) => l.pool.id).sort().join(); }

  /** Trasee diferite pot folosi aceeasi diferenta de pret, deci se alege unul singur: cel cu profitul net cel mai mare. */
  private async decide(list: RouteEstimate[], blockNumber: number | null) {
    const results = await Promise.all(list.map((e) => this.process(e, blockNumber).catch((x) => { logger.warn(errorText(x)); return null; })));
    const approved = results.filter((x): x is NonNullable<typeof x> => !!x && x.o.risk.approved).sort((a, b) => b.o.costs.netProfitUsd - a.o.costs.netProfitUsd), [best, ...rest] = approved;
    for (const { o, fresh } of rest) {
      o.status = "EXPIRED"; o.timeline.push({ step: "Alegerea traseului", at: Date.now(), ok: false, detail: `același moment, alt traseu mai bun: ${pathText(best.o.route)}` });
      if (fresh && this.db.ok) await this.db.setOpportunityStatus(o.id, o.status, o.timeline).catch((x) => logger.warn(errorText(x)));
    }
    if (!best || (this.mode === "SIMULATION" && !best.fresh)) return; // in simulare, o diferenta care persista se numara o singura data
    await this.executor.handle(best.o);
    if (best.o.status === "CONFIRMED") this.cooldown.clear(); // preturile s-au schimbat: cautam din nou imediat
  }
  /** Pe un fork local ceasul retelei poate fi inaintea ceasului nostru; pe Arbitrum ajunge ora ultimului bloc. */
  private networkTime() { return this.mode === "TEST" ? this.executor.networkTime() : Promise.resolve(Math.max(this.gas.blockTime, Math.floor(Date.now() / 1000))); }
  private netUsd(e: RouteEstimate) { return e.netAfterLoanFee * (this.oracle.usd(e.route.asset.address) ?? 0); }

  /** Pretul fiecarui fond fata de Chainlink, in puncte de baza. */
  deviation(p: Pool): number | null {
    const s = this.states.get(p.id), a = this.oracle.usd(p.token0.address), b = this.oracle.usd(p.token1.address);
    return s && a !== null && b !== null ? ((spotPrice(s) * b) / a - 1) * 10_000 : null;
  }
  private observe(pools: Pool[]) {
    const main = pools.find((p) => this.states.has(p.id) && [p.token0.symbol, p.token1.symbol].sort().join() === "USDC,WETH");
    if (main) { const v = spotPrice(this.states.get(main.id)!); this.analyzer.observePrice(main.token0.symbol === "WETH" ? v : 1 / v); }
    const now = Date.now();
    for (const p of pools) {
      const s = this.states.get(p.id); if (!s) continue;
      const found = this.analyzer.observePool(p, this.deviation(p), s.x * (this.oracle.usd(p.token0.address) ?? 0));
      if (found.length) this.anomalies.set(p.id, { text: found.join("; "), until: now + 30_000 });
      if (p.liquidityUsd >= this.settings.minPoolLiquidityUsd) for (const f of found) if (f.includes("lichiditatea activă")) this.bus.notify("LOW_LIQUIDITY", "warning", f, { fond: p.id });
    }
    for (const [k, v] of this.anomalies) if (v.until < now) this.anomalies.delete(k);
  }
  currentAnomalies() { return [...this.anomalies].map(([pool, v]) => ({ pool, text: v.text })); }

  // ---------- o oportunitate, de la estimare la decizie ----------
  /** Costul lunar al serverului, impartit la tranzactiile reusite din ultimele 30 de zile (cel putin una pe zi). */
  private infrastructureShare(trades30: number) { return this.env.INFRASTRUCTURE_USD_PER_MONTH / Math.max(30, trades30); }
  /** Oferta la licitatia pentru ordine, din ce ramane dupa toate celelalte costuri. */
  private bid(netUsd: number, units: bigint, ethUsd: number) { const s = this.settings; return auctionBid({ surplusUsd: netUsd - s.minNetProfitUsd, shareBps: s.priorityFeeShareBps, maxUsd: s.maxPriorityFeeUsd, units, ethUsd }); }
  private maxLoan(symbol: string, usd: number) { return Math.min(this.settings.maxLoanUsd / usd, Number(this.net.loanAssets[symbol].maxLoan)); }

  /** Intoarce null daca, la schimburile reale, diferenta nu acopera nici macar comisionul Aave. fresh = nu a mai fost inregistrata. */
  async process(e: RouteEstimate, blockNumber: number | null): Promise<{ o: Opportunity; fresh: boolean } | null> {
    const detectedAt = Date.now(), { route } = e, asset = route.asset, usd = this.oracle.usd(asset.address), eth = this.oracle.eth;
    if (usd === null || eth === null) return null;
    const cap = this.maxLoan(asset.symbol, usd), sizes = [...new Set([0.2, 0.4, 0.6, 0.8, 1, 1.25].map((k) => fromNumber(Math.min(cap, e.optimalAmount * k), asset.decimals)))].filter((v) => v > 0n);
    const [quotes] = await Promise.all([this.lens.quote(sizes.map((amount) => ({ route, amount }))), this.gas.gasPrice()]);
    let best = -1, bestNet = 0n;
    quotes.forEach((q, i) => { if (!q.ok) return; const net = q.outs[q.outs.length - 1] - sizes[i] - q.premium; if (best < 0 || net > bestNet) { best = i; bestNet = net; } });
    this.metrics.inc("zyp_candidates_total", "Trasee verificate cu schimburi reale");
    if (best < 0 || bestNet <= 0n) return null; // formula a fost prea optimista: nu este o oportunitate
    const q = quotes[best], amount = sizes[best], block = blockNumber ?? 0, id = opportunityId(route, amount, block), s = this.settings;
    const c = this.executor.contractState?.adapters, adapters = c?.uniswap && c?.camelot ? { uniswap: c.uniswap, camelot: c.camelot } : ZERO_ADAPTERS;
    const floor = fromNumber(Number(this.net.loanAssets[asset.symbol].minProfit), asset.decimals), deadline = (await this.networkTime()) + s.txDeadlineSeconds;
    const request = (minProfit: bigint) => buildRequest({ id, route, amount, outs: q.outs, minProfit, deadline, slippageBps: s.maxSlippageBps, adapters });
    const data = this.lens.contract.encodeFunctionData("execute", [request(floor)]), simulation = this.lens.simulate(route, request(1n), { maxSlippageBps: s.maxSlippageBps, maxPriceDeviationBps: this.net.limits.maxPriceDeviationBps });
    const [sim, gas, today] = await Promise.all([simulation, this.gas.estimate(this.executor.contract?.address ?? ZERO_ADAPTERS.uniswap, data, simulation.then((x) => x.gasUsed)), this.db.ok ? this.db.today(this.mode) : { gasUsd: 0, exposureUsd: 0, trades30: 0 }]);
    this.infrastructureUsd = this.infrastructureShare(today.trades30);
    // profitul minim cerut in contract acopera gasul si oferta pentru ordine: daca nu se atinge, tranzactia se anuleaza
    const gasUsd = toNumber(gas.costWei, 18) * eth, bid = this.bid(toNumber(bestNet, asset.decimals) * usd - gasUsd - this.infrastructureUsd, gas.units, eth), wanted = fromNumber((s.minNetProfitUsd + gasUsd + bid.usd + this.infrastructureUsd) / usd, asset.decimals);
    const costs = computeCosts({ route, amount, outs: q.outs, premium: q.premium, gas, bid, states: this.states, oracle: this.oracle, slippageBps: s.maxSlippageBps, minProfitAsset: wanted > floor ? wanted : floor, infrastructureUsd: this.infrastructureUsd });
    if (costs.netProfitUsd < -0.5 * gasUsd) return null; // nu acopera nici jumatate din gas: zgomot, nu oportunitate
    const amountText = `${human(toNumber(amount, asset.decimals), asset.decimals === 6 ? 2 : 4)} ${asset.symbol}`, anomalies = route.legs.map((l) => this.anomalies.get(l.pool.id)?.text).filter((x): x is string => !!x);
    const ai = this.analyzer.analyze({ estimate: e, assetUsd: usd, netProfitUsd: costs.netProfitUsd, amountText, triedSizes: sizes.length, anomalies });
    const loanUsd = toNumber(amount, asset.decimals) * usd;
    const contractMinProfit = this.executor.contractState?.limits[asset.symbol]?.minProfit ?? floor;
    const risk = assess({ mode: this.mode, settings: s, route, costs, contractMinProfit, ai, loanUsd, ageMs: Date.now() - detectedAt, simulation: { ok: sim.ok, reason: sim.reason }, deviationsBps: route.legs.map((l) => this.deviation(l.pool)), sequencerUp: this.oracle.sequencerUp, emergencyStop: this.breaker.emergencyStop, breakerOpen: this.breaker.open, today, failedInARow: this.breaker.failedInARow, pending: this.executor.pending, states: this.states });
    const mev = assessMev(costs, s.minNetProfitUsd, this.env.USE_SEQUENCER_ENDPOINT);
    const o: Opportunity = { id, detectedAt, blockNumber: block, route, strategy: route.strategy, asset, amount, outs: q.outs, costs, risk, ai, status: risk.approved ? "APPROVED" : "REJECTED", mode: this.mode, timeline: [
      { step: "Detectată", at: detectedAt, ok: true, detail: `diferență de ${percent(e.marginBps, 3)} după taxele DEX` },
      { step: "Simulată prin contract", at: Date.now(), ok: sim.ok, detail: sim.ok ? `profit după comisionul Aave: ${human(toNumber(sim.profit, asset.decimals), 6, 0)} ${asset.symbol}` : sim.reason ?? "eșuată" },
      { step: "Verificarea riscului", at: Date.now(), ok: risk.approved, detail: risk.approved ? `aprobată, scor ${risk.score}` : risk.reasons.join("; ") },
      { step: "Expunere MEV", at: Date.now(), ok: true, detail: `cel mult ${dollars(mev.exposureUsd)}; în cel mai rău caz rămân ${dollars(mev.worstCaseProfitUsd)}. Trimitere ${mev.channel}` },
    ] };
    const key = this.gapKey(e), signature = `${o.mode}|${o.status}|${risk.checks.filter((x) => !x.ok).map((x) => x.id).join()}`, before = this.known.get(key);
    const fresh = !before || before.signature !== signature || Math.abs(costs.netProfitUsd - before.netUsd) > 0.25 * Math.abs(before.netUsd) + 0.01;
    if (!fresh && !(risk.approved && this.mode !== "SIMULATION")) return { o, fresh };
    this.known.set(key, { signature, netUsd: costs.netProfitUsd });
    this.bus.emit("opportunity", o);
    if (this.db.ok) await this.db.saveOpportunity(o, pathText(route), toNumber(q.premium, asset.decimals) * usd).catch((x) => logger.warn(errorText(x)));
    const info = { net: dollars(costs.netProfitUsd), suma: amountText, mod: this.mode, stare: o.status };
    if (costs.netProfitUsd >= s.highProfitUsd) this.bus.notify("HIGH_PROFIT_OPPORTUNITY", "info", `${pathText(route)}, bloc ${block}`, info); else if (costs.netProfitUsd > 0) this.bus.notify("OPPORTUNITY_DETECTED", "info", `${pathText(route)}, bloc ${block}`, info);
    if (!risk.approved) this.metrics.inc("zyp_opportunities_total", "Oportunități după rezultat", { status: "REJECTED", mode: this.mode });
    return { o, fresh: true };
  }

  // ---------- tabelul pietei, cu cotatii exacte ----------
  async refreshRows() {
    const seen = new Set<string>(), pick: RouteEstimate[] = [], room = { pair: 12, longer: 8 };
    for (const e of this.estimates) { // cel mai bun traseu pentru fiecare combinatie de perechi si DEX-uri; 12 locuri pentru doua schimburi, 8 pentru trasee mai lungi
      const k = `${e.route.legs.map((l) => `${l.pool.dex}${l.tokenOut.symbol}`).join()}|${e.route.asset.symbol}`, kind = e.route.legs.length === 2 ? "pair" : "longer"; if (seen.has(k) || !room[kind]) continue;
      seen.add(k); room[kind]--; pick.push(e); if (!room.pair && !room.longer) break;
    }
    if (!pick.length) return;
    const items = pick.map((e) => {
      const usd = this.oracle.usd(e.route.asset.address) ?? 1, thin = Math.min(...e.route.legs.map((l) => { const s = this.states.get(l.pool.id); return s ? s.x * (this.oracle.usd(l.pool.token0.address) ?? 0) : 0; }));
      const amount = Math.min(e.optimalAmount * usd >= 20 ? e.optimalAmount : Math.min(1_000, Math.max(20, thin * 0.002)) / usd, this.maxLoan(e.route.asset.symbol, usd)); return { e, usd, amount: fromNumber(amount, e.route.asset.decimals) };
    }).filter((x) => x.amount > 0n);
    const quotes = await this.lens.quote(items.map((x) => ({ route: x.e.route, amount: x.amount }))), price = await this.gas.gasPrice(), eth = this.oracle.eth ?? 0;
    this.rows.clear(); this.quoteFailures = {};
    items.forEach(({ e, usd, amount }, i) => {
      const q = quotes[i], { route } = e, a = toNumber(amount, route.asset.decimals);
      if (!q.ok) { const why = `${pathText(route)}: ${q.reason}`; this.quoteFailures[why] = (this.quoteFailures[why] ?? 0) + 1; return; }
      const outs = q.outs.map((v, k) => toNumber(v, route.legs[k].tokenOut.decimals)), final = outs[outs.length - 1], gross = (final - a) * usd, fee = toNumber(q.premium, route.asset.decimals) * usd, units = q.gasUsed + CONTRACT_OVERHEAD + 30_000n, gasUsd = toNumber(units * price, 18) * eth;
      const curves = route.legs.map((l) => { const s = this.states.get(l.pool.id); return s ? legCurve(l, s) : null; }), impact = curves.every(Boolean) ? impactBps(curves.slice(1).reduce((c, m) => chain(c!, m!), curves[0])!, a) : null;
      const two = route.legs.length === 2, stable = route.asset.symbol !== "WETH", buy = two ? (stable ? a / outs[0] : outs[0] / final) : null, sell = two ? (stable ? final / outs[0] : outs[0] / a) : null;
      const volumes = route.legs.map((l) => this.volumes.get(l.pool.id)), beforeBid = gross - fee - gasUsd - this.infrastructureUsd, bidUsd = eth ? this.bid(beforeBid, units, eth).usd : 0, net = beforeBid - bidUsd;
      this.rows.set(route.id, { routeId: route.id, pair: route.legs.map((l) => l.tokenIn.symbol).join("/"), path: pathText(route), strategy: route.strategy, dexA: route.legs[0].pool.label, dexB: route.legs[route.legs.length - 1].pool.label, dexes: route.legs.map((l) => l.pool.label), buyPrice: buy, sellPrice: sell, differenceBps: (final / a - 1) * 10_000, liquidityUsd: Math.min(...route.legs.map((l) => l.pool.liquidityUsd)), volumeUsd: volumes.every((v) => v !== undefined) ? Math.min(...(volumes as number[])) : null, amount: a, assetSymbol: route.asset.symbol, priceImpactBps: impact, estimatedGasUsd: gasUsd, priorityFeeUsd: bidUsd, flashLoanFeeUsd: fee, infrastructureUsd: this.infrastructureUsd, grossProfitUsd: gross, netProfitUsd: net, netBps: (net / (a * usd)) * 10_000, exact: true, riskScore: this.recent.find((o) => o.route.id === route.id)?.risk.score ?? null, status: net > this.settings.minNetProfitUsd ? "PROFITABILA" : net > 0 ? "SUB PRAG" : "SUB COST", updatedAt: Date.now() });
    });
    this.bus.emit("market"); await this.cache.put("market", this.marketRows(), 60);
  }
  /** Intai cele pe plus, dupa suma; apoi cele carora le lipseste cel mai putin, raportat la suma imprumutata. */
  marketRows() { return [...this.rows.values()].sort((a, b) => Number(b.netProfitUsd > 0) - Number(a.netProfitUsd > 0) || (a.netProfitUsd > 0 ? b.netProfitUsd - a.netProfitUsd : b.netBps - a.netBps)); }

  /** Volumul pe 24 h nu se poate citi direct din contracte; il luam din DexScreener si il aratam ca atare. */
  private async refreshVolumes() {
    if (this.env.EXECUTION_MODE === "TEST") return;
    for (let i = 0; i < this.pools.length; i += 30) {
      const r = await fetch(`https://api.dexscreener.com/latest/dex/pairs/arbitrum/${this.pools.slice(i, i + 30).map((p) => p.id).join(",")}`, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) return;
      for (const p of ((await r.json()) as any).pairs ?? []) if (p.volume?.h24 !== undefined) this.volumes.set(p.pairAddress.toLowerCase(), Number(p.volume.h24));
      await sleep(300);
    }
  }
  private async refreshAave() {
    const { word, addressAt, pad } = await import("./rpc/multicall.js"), assets = Object.keys(this.net.loanAssets).map((s) => this.net.tokens[s]);
    const tokens = (await this.multicall.read(assets.map((t) => ({ target: this.net.aave.dataProvider, data: "0xd2493b6c" + pad(t.address) })))).results.map((r) => addressAt(r));
    const balances = (await this.multicall.read(assets.map((t, i) => ({ target: t.address, data: "0x70a08231" + pad(tokens[i] ?? "0x0") })))).results;
    assets.forEach((t, i) => { if (tokens[i]) this.aaveLiquidity[t.symbol] = toNumber(word(balances[i], 0), t.decimals); });
    for (const t of assets) { const have = this.aaveLiquidity[t.symbol], usd = this.oracle.usd(t.address); if (have !== undefined && usd !== null && have < this.maxLoan(t.symbol, usd)) this.bus.notify("LOW_LIQUIDITY", "warning", `Aave mai are doar ${human(have, 2)} ${t.symbol}, sub împrumutul maxim`); }
  }

  // ---------- sanatate si mostre ----------
  private down = new Set<string>();
  private async health() {
    const [db, redis] = await Promise.all([this.db.ping(), this.cache.ping()]); if (db && !this.restored) await this.restore().catch((e) => logger.warn(`baza de date: ${errorText(e)}`));
    const scan = Date.now() - this.lastScanAt < 30_000 || Date.now() - this.startedAt < 60_000, rpc = this.provider.status().some((e) => e.ok);
    for (const [name, ok] of Object.entries({ PostgreSQL: db, Redis: redis, Scanner: scan, RPC: rpc })) {
      this.metrics.set("zyp_service_up", "1 = serviciul funcționează", ok ? 1 : 0, { service: name });
      if (!ok && !this.down.has(name)) { this.down.add(name); this.bus.notify("SERVICE_DOWN", "critical", `${name} nu răspunde`); }
      if (ok && this.down.delete(name)) this.bus.notify("SERVICE_RECOVERED", "info", `${name} funcționează din nou`);
    }
    this.metrics.set("zyp_execution_blocked", "1 = executia este oprita de siguranta sau de administrator", this.breaker.blocked ? 1 : 0); this.metrics.set("zyp_live_mode", "1 = modul LIVE este pornit", this.mode === "LIVE" ? 1 : 0);
    const gwei = Number(this.gas.lastPriceWei) / 1e9; this.metrics.set("zyp_gas_price_gwei", "Prețul gasului", gwei); this.metrics.set("zyp_pools", "Fonduri urmărite", this.pools.length); this.metrics.set("zyp_pending_transactions", "Tranzacții în așteptare", this.executor.pending);
    if (gwei > this.settings.maxGasPriceGwei) this.bus.notify("GAS_TOO_EXPENSIVE", "warning", `Gasul costă ${human(gwei, 3)} gwei, peste limita de ${human(this.settings.maxGasPriceGwei, 3, 0)}`);
    await this.cache.put("health", { at: Date.now(), db, redis, scan, rpc, mode: this.mode }, 60);
  }
  async sample() {
    if (!this.db.ok) return;
    const best = this.marketRows()[0];
    await this.db.sampleMarket({ ethUsd: this.oracle.eth, bestNetUsd: best?.netProfitUsd ?? null, bestRoute: best?.path ?? null, bestNetBps: best?.netBps ?? null, pools: this.pools.length, routes: this.estimates.length, scans: this.scans });
    const gwei = Number(await this.gas.gasPrice()) / 1e9; await this.db.sampleGas(gwei, this.lastBlock);
    if (best) this.metrics.set("zyp_best_net_bps", "Cel mai bun rezultat net din piata, in puncte de baza din suma", best.netBps);
    this.metrics.set("zyp_realized_profit_usd", "Profit realizat in LIVE, dupa gas", await this.db.realized());
  }

  // ---------- administrare ----------
  async updateSettings(patch: unknown, actor: string): Promise<Settings> {
    const next = settingsSchema.parse({ ...this.settings, ...(patch as object) });
    if (this.mode === "LIVE") { // in LIVE limitele pot fi doar inasprite; relaxarea cere oprirea modului LIVE
      const looser = looserThan(next, this.settings);
      if (looser.length) throw new Error(`În modul LIVE limitele pot fi doar înăsprite: ${looser.join(", ")}`);
    }
    this.settings = next; this.analyzer.setHorizon(next.executionLatencyMs); this.forget(); if (!this.restored) this.changed = true;
    if (this.db.ok) { await this.db.putSetting("settings", next, actor); await this.db.security(actor, "settings.update", true, patch); }
    return next;
  }
  /** Orice oprire, de urgenta sau automata, inchide si modul LIVE (vezi breaker.onChange). Dupa resume, LIVE se activeaza din nou cu toata lista. */
  emergencyStop(actor: string) { this.activation++; this.breaker.stop(actor); this.forget(); if (this.db.ok) void this.db.security(actor, "emergency.stop", true); }
  resume(actor: string) { this.breaker.reset(actor); this.forget(); if (this.db.ok) void this.db.security(actor, "emergency.resume", true); }

  /** Lista pentru dashboard: oricine o poate cere, deci nu citeste reteaua mai des de o data la zece secunde. Orice actiune a administratorului o reimprospateaza. */
  private listed: { at: number; items: Promise<GateItem[]> } | null = null;
  private forget() { this.listed = null; }
  currentChecklist(): Promise<GateItem[]> { if (!this.listed || Date.now() - this.listed.at > 10_000) { const items = this.checklist(); items.catch(() => this.forget()); this.listed = { at: Date.now(), items }; } return this.listed.items; }

  async checklist(): Promise<GateItem[]> {
    const w = this.executor.wallet, wallet = w ? { address: w.address, balanceWei: await this.provider.getBalance(w.address).catch(() => 0n) } : null;
    return liveChecklist({ env: this.env, net: this.net, settings: this.settings, contract: await this.executor.refreshContract().catch(() => null), wallet, addressChecks: this.addressChecks, lastSimulation: this.lastSimulation, localCopy: this.practice || (await Executor.isLocalFork(this.provider)), observations: this.analyzer.observations, databaseOk: this.db.ok && this.restored, cacheOk: this.cache.ok, blocked: this.breaker.blocked ? this.breaker.reason : null });
  }

  /** Simularea finala: cererea reala, prin contractul publicat, de la portofelul botului. Lipsa profitului este un raspuns bun: inseamna ca restul drumului functioneaza. */
  async finalSimulation() {
    const c = await this.executor.refreshContract(), w = this.executor.wallet as Wallet | null, tried: string[] = [];
    const done = (ok: boolean, detail: string) => { this.forget(); return (this.lastSimulation = { ok, at: Date.now(), detail }); };
    if (!c?.codeMatches || !w || !c.adapters.uniswap || !c.adapters.camelot) return done(false, "contractul sau portofelul nu este configurat");
    if (!this.estimates.length) return done(false, "piața nu a fost citită încă");
    // numai trasee prin care am avea voie sa executam; daca unul nu merge din motive de piata, il incercam pe urmatorul
    const allowed = this.estimates.filter((e) => e.route.legs.every((l) => l.pool.liquidityUsd >= this.settings.minPoolLiquidityUsd && this.settings.dexWhitelist.includes(l.pool.dex))).slice(0, 10);
    for (const { route } of allowed) {
      const usd = this.oracle.usd(route.asset.address) ?? 1, amount = fromNumber(100 / usd, route.asset.decimals), [q] = await this.lens.quote([{ route, amount }]);
      if (!q.ok) { tried.push(q.reason ?? "cotația a eșuat"); continue; }
      const request = buildRequest({ id: opportunityId(route, amount, Date.now()), route, amount, outs: q.outs, minProfit: c.limits[route.asset.symbol].minProfit, deadline: (await this.networkTime()) + 60, slippageBps: this.settings.maxSlippageBps, adapters: { uniswap: c.adapters.uniswap, camelot: c.adapters.camelot } });
      try { await this.provider.send("eth_call", [{ from: w.address, to: c.address, data: this.lens.contract.encodeFunctionData("execute", [request]) }, "latest"]); return done(true, "arbitraj reușit în simulare"); }
      catch (x) { const reason = this.lens.explain(revertData(x)); if (/^InsufficientProfit/.test(reason)) return done(true, "împrumutul și schimburile funcționează; acum nu există profit"); tried.push(reason || errorText(x)); }
    }
    return done(false, tried[0] ?? "niciun traseu cu lichiditate destulă");
  }
  /** Fiecare oprire creste numarul: o activare inceputa inainte de ea nu mai are voie sa se termine. */
  private activation = 0;
  async activateLive(phrase: string, actor: string): Promise<GateItem[]> {
    const started = ++this.activation; await this.finalSimulation();
    const items = await this.checklist(), confirmed = phrase === CONFIRMATION_PHRASE, failed = () => items.filter((i) => !i.ok);
    if (this.db.ok) await this.db.security(actor, "live.activate", !failed().length && confirmed, { picate: failed().map((b) => b.id), confirmed });
    if (this.breaker.blocked || started !== this.activation) Object.assign(items.find((i) => i.id === "breaker")!, { ok: false, detail: this.breaker.reason ?? "oprită cât rulau verificările" }); // oprirea apasata intre timp castiga
    this.forget();
    const bad = failed();
    if (bad.length || !confirmed) { this.bus.notify("SECURITY_ALERT", "warning", `Activarea LIVE a fost refuzată: ${confirmed ? bad.map((b) => b.label).join("; ") : "fraza de confirmare greșită"}`); return items; }
    this.executor.mode = "LIVE"; void this.executor.prepare().catch((e) => logger.warn(errorText(e))); this.bus.notify("SECURITY_ALERT", "critical", "Modul LIVE a fost activat din dashboard"); return items;
  }
  deactivateLive(actor: string) { this.activation++; this.forget(); this.executor.mode = this.env.EXECUTION_MODE === "TEST" ? "TEST" : "SIMULATION"; if (this.db.ok) void this.db.security(actor, "live.deactivate", true); this.bus.notify("BOT_STOPPED", "info", "Modul LIVE a fost oprit; botul continuă în simulare"); }
}
