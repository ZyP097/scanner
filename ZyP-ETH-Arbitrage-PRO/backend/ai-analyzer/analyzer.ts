import type { AiAnalysis, Pool, Route, RouteEstimate } from "../shared/types.js";
import { MIN_WORTH_USD } from "../scanner/routes.js";
import { human, median, percent } from "../shared/util.js";
import { evaluate, LogisticModel, type Metrics, wilson } from "./model.js";

export const FEATURES = ["log marja (bps)", "log lichiditate minimă (USD)", "număr de schimburi", "trece prin Camelot V2", "trece prin Camelot V3", "trece prin Camelot V4", "volatilitate (bps/min)", "log suma optimă (USD)"];

/** O diferenta de pret observata pe piata: cand a aparut, cat a tinut si daca mai exista dupa timpul de executie. */
export interface GapEvent { id: string; startedAt: number; routeId: string; dexes: string; features: number[]; marginBps: number; lifetimeMs: number | null; survived: boolean | null; horizonMs: number; /** Cat ar fi lasat la aparitie, dupa comisionul Aave si inainte de gas. */ worthUsd: number }
interface OpenGap extends GapEvent { pools: string[]; lastSeen: number; floor: number }

export const MIN_FOR_RATE = 20;
const MIN_FOR_MODEL = 200, MIN_PER_CLASS = 20;

/**
 * Analizatorul de oportunitati. Invata numai din diferentele de pret pe care le-a observat singur si isi masoara
 * predictiile pe date noi. Cat timp nu are destule date, spune asta in loc sa inventeze o probabilitate.
 * Nu are acces la setari, la portofel sau la executor: doar analizeaza.
 */
export class Analyzer {
  private open = new Map<string, OpenGap>();
  readonly closed: GapEvent[] = [];
  private model: LogisticModel | null = null;
  metrics: Metrics | null = null;
  trainedAt: number | null = null;
  private lastCount = 0;
  private price: { at: number; value: number } | null = null;
  private variancePerMin: number | null = null;
  private volSamples = 0;
  private history = new Map<string, { ratio: number[]; liquidity: number[] }>();
  onClosed?: (g: GapEvent) => void;

  constructor(private horizonMs: number) {}
  setHorizon(ms: number) { if (ms === this.horizonMs) return; this.horizonMs = ms; this.retrain(true); }

  /** Cat a tinut o diferenta se stie, deci "mai exista dupa X ms" se socoteste pentru orice X: datele raman bune si dupa schimbarea timpului de executie. */
  private outlasted(g: GapEvent) { return g.lifetimeMs! >= this.horizonMs; }
  /** Cate diferente incheiate cunoaste; sub MIN_FOR_RATE nu exista o sansa de executie, iar LIVE nu executa nimic. */
  get observations() { return this.closed.length; }

  /** Datele salvate la rularile anterioare. */
  load(events: GapEvent[]) { this.closed.push(...events); this.retrain(true); }

  // ---------- piata ----------
  observePrice(value: number, at = Date.now()) {
    if (this.price && at > this.price.at) {
      const minutes = (at - this.price.at) / 60_000, r = Math.log(value / this.price.value) * 10_000;
      if (minutes > 0) { const v = r ** 2 / minutes, k = Math.min(1, minutes / 10); this.variancePerMin = this.variancePerMin === null ? v : this.variancePerMin * (1 - k) + v * k; this.volSamples++; }
    }
    this.price = { at, value };
  }
  /** Volatilitatea ETH: radical din varianta pe minut, mediata exponential pe 10 minute. */
  get volatility(): number | null { return this.volSamples >= 30 && this.variancePerMin !== null ? Math.sqrt(this.variancePerMin) : null; }

  /** Fonduri care s-au departat brusc de propriul istoric sau de Chainlink (mediana si abaterea mediana absoluta). */
  observePool(pool: Pool, deviationBps: number | null, virtualUsd: number): string[] {
    const h = this.history.get(pool.id) ?? { ratio: [], liquidity: [] }, out: string[] = [];
    this.history.set(pool.id, h);
    const odd = (list: number[], v: number) => { if (list.length < 60) return false; const m = median(list)!, mad = median(list.map((x) => Math.abs(x - m)))! || Math.abs(m) * 1e-3 || 1; return Math.abs(v - m) / (1.4826 * mad) > 8; };
    if (deviationBps !== null) { if (odd(h.ratio, deviationBps) && Math.abs(deviationBps) > 50) out.push(`${pool.label} ${pool.token0.symbol}/${pool.token1.symbol}: prețul s-a depărtat brusc de Chainlink (${percent(deviationBps)})`); h.ratio.push(deviationBps); }
    if (h.liquidity.length >= 60 && virtualUsd < median(h.liquidity)! * 0.5) out.push(`${pool.label} ${pool.token0.symbol}/${pool.token1.symbol}: lichiditatea activă a scăzut sub jumătate`);
    h.liquidity.push(virtualUsd);
    for (const l of [h.ratio, h.liquidity]) if (l.length > 300) l.shift();
    return out;
  }

  // ---------- date de invatare ----------
  features(r: RouteEstimate, assetUsd: number): number[] {
    const dex = new Set(r.route.legs.map((l) => l.pool.dex)), liq = Math.min(...r.route.legs.map((l) => l.pool.liquidityUsd));
    return [Math.log1p(Math.max(0, r.marginBps)), Math.log10(Math.max(1, liq)), r.route.legs.length, +dex.has("CAMELOT_V2"), +dex.has("CAMELOT_V3"), +dex.has("CAMELOT_V4"), this.volatility ?? 0, Math.log10(1 + r.optimalAmount * assetUsd)];
  }
  private static dexes(r: Route) { return [...new Set(r.legs.map((l) => l.pool.dex))].sort().join("+"); }

  /**
   * Se apeleaza la fiecare stare noua, cu toate traseele estimate. O diferenta se numara o singura data, chiar daca apare pe mai multe trasee.
   * Se numara numai cele care acopera comisionul Aave si gasul. Cele mai mici raman deschise multe secunde fiindca nu le vrea nimeni si ar face ca
   * sansele celor adevarate sa para mult mai mari decat sunt: pe retea, cele care acopera gasul sunt luate in cel mult un bloc (docs/PIATA.md).
   * O diferenta se considera inchisa cand scade sub jumatate din pragul de la aparitie. Fara pretul gasului nu stim ce merita numarat.
   */
  observeGaps(estimates: RouteEstimate[], usd: (address: string) => number | null, gasUsd: number, now = Date.now()) {
    const worth = (e: RouteEstimate) => e.netAfterLoanFee * (usd(e.route.asset.address) ?? 0), value = new Map(estimates.map((e) => [e.route.id, worth(e)])), floor = gasUsd > 0 ? Math.max(MIN_WORTH_USD, gasUsd) : Infinity;
    for (const [id, g] of this.open) {
      const age = now - g.startedAt, still = (value.get(id) ?? 0) >= g.floor / 2;
      if (still) { g.lastSeen = now; if (g.survived === null && age >= g.horizonMs) g.survived = true; if (age > 600_000) this.close(id, g, age); } // peste 10 minute nu mai este o ocazie, este o diferenta permanenta
      else { if (g.survived === null) g.survived = age >= g.horizonMs; this.close(id, g, age); }
    }
    for (const e of estimates.filter((e) => worth(e) >= floor).sort((a, b) => worth(b) - worth(a))) {
      const pools = e.route.legs.map((l) => l.pool.id), price = usd(e.route.asset.address);
      if (price === null || this.open.has(e.route.id) || [...this.open.values()].some((g) => g.pools.some((p) => pools.includes(p)))) continue;
      this.open.set(e.route.id, { id: `${e.route.id}@${now}`, startedAt: now, routeId: e.route.id, dexes: Analyzer.dexes(e.route), features: this.features(e, price), marginBps: e.marginBps, lifetimeMs: null, survived: null, horizonMs: this.horizonMs, worthUsd: worth(e), pools, lastSeen: now, floor });
    }
    this.retrain();
  }
  private close(id: string, g: OpenGap, age: number) {
    this.open.delete(id);
    const { pools: _p, lastSeen: _l, floor: _f, ...event } = g, done = { ...event, lifetimeMs: age };
    this.closed.push(done); if (this.closed.length > 5_000) this.closed.shift();
    this.onClosed?.(done);
  }

  /** Antreneaza pe primele 75% din istoric si masoara pe ultimele 25%. Modelul este folosit doar daca bate media simpla. */
  private retrain(force = false) {
    const data = this.closed;
    if (!force && data.length - this.lastCount < 100) return;
    this.lastCount = data.length;
    const y = data.map((g) => +this.outlasted(g)), pos = y.reduce((a, b) => a + b, 0);
    if (data.length < MIN_FOR_MODEL || pos < MIN_PER_CLASS || data.length - pos < MIN_PER_CLASS) return;
    const cut = Math.floor(data.length * 0.75), X = data.map((g) => g.features), base = y.slice(0, cut).reduce((a, b) => a + b, 0) / cut;
    const m = new LogisticModel(FEATURES).train(X.slice(0, cut), y.slice(0, cut));
    this.metrics = evaluate(X.slice(cut).map((x) => m.predict(x)), y.slice(cut), base);
    this.trainedAt = Date.now();
    this.model = this.metrics.brier < this.metrics.baselineBrier ? new LogisticModel(FEATURES).train(X, y) : null;
  }

  // ---------- analiza unei oportunitati ----------
  probability(route: Route, x: number[]): Pick<AiAnalysis, "executionProbability" | "probabilityInterval" | "method" | "samples"> {
    const all = this.closed, similar = all.filter((g) => g.dexes === Analyzer.dexes(route)), pool = similar.length >= MIN_FOR_RATE ? similar : all;
    const wins = pool.filter((g) => this.outlasted(g)).length, interval = pool.length ? wilson(wins, pool.length) : null;
    if (this.model && this.metrics) return { executionProbability: this.model.predict(x), probabilityInterval: interval, samples: all.length, method: `regresie logistică pe ${all.length} diferențe observate; eroare Brier ${human(this.metrics.brier, 3)} pe date noi, față de ${human(this.metrics.baselineBrier, 3)} pentru media simplă` };
    if (pool.length >= MIN_FOR_RATE) return { executionProbability: wins / pool.length, probabilityInterval: interval, samples: pool.length, method: `frecvența observată: ${wins} din ${pool.length} diferențe ${pool === similar ? "pe aceleași DEX-uri" : "pe toate DEX-urile"} mai existau după ${this.horizonMs} ms` };
    return { executionProbability: null, probabilityInterval: null, samples: pool.length, method: `date insuficiente: ${pool.length} observații, minimum ${MIN_FOR_RATE}` };
  }

  analyze(input: { estimate: RouteEstimate; assetUsd: number; netProfitUsd: number; amountText: string; triedSizes: number; anomalies: string[] }): AiAnalysis {
    const { estimate, netProfitUsd } = input, x = this.features(estimate, input.assetUsd), p = this.probability(estimate.route, x);
    const lives = this.closed.filter((g) => g.dexes === Analyzer.dexes(estimate.route) && g.lifetimeMs !== null).map((g) => g.lifetimeMs!), med = median(lives);
    const classification = input.anomalies.length ? "Anomalie de preț" : netProfitUsd <= 0 ? "Sub cost" : med !== null && lives.length >= MIN_FOR_RATE ? (med < this.horizonMs ? "Profitabilă, dispare repede" : "Profitabilă, persistentă") : "Profitabilă, durată necunoscută";
    const recommendation = input.anomalies.length ? "Nu executa: prețurile se comportă neobișnuit." : netProfitUsd <= 0 ? "Nu executa: costurile depășesc câștigul." :
      p.executionProbability === null ? `Suma cu cel mai bun rezultat simulat: ${input.amountText} (din ${input.triedSizes} mărimi). Șansa de execuție nu se poate estima încă.` :
      `Suma cu cel mai bun rezultat simulat: ${input.amountText} (din ${input.triedSizes} mărimi). Șansa ca diferența să mai existe după ${this.horizonMs} ms: ${percent(p.executionProbability * 10_000, 0)}.`;
    return { classification, ...p, recommendation, anomalies: input.anomalies, volatilityBpsPerMin: this.volatility, survivalMs: { median: med, samples: lives.length } };
  }

  /** Tot ce afiseaza pagina AI Analytics, cu metoda si numarul de observatii. */
  report() {
    const data = this.closed, byDex = new Map<string, GapEvent[]>();
    for (const g of data) byDex.set(g.dexes, [...(byDex.get(g.dexes) ?? []), g]);
    return {
      status: this.model ? "MODEL ACTIV" : data.length >= MIN_FOR_RATE ? "FRECVENTE OBSERVATE" : "STRANGE DATE",
      horizonMs: this.horizonMs, observations: data.length, openGaps: this.open.size, neededForModel: MIN_FOR_MODEL, trainedAt: this.trainedAt, metrics: this.metrics,
      weights: this.model ? this.model.features.map((name, i) => ({ name, weight: this.model!.weights[i] })) : null,
      volatilityBpsPerMin: this.volatility,
      byDex: [...byDex].map(([dexes, l]) => { const s = l.filter((g) => this.outlasted(g)).length; return { dexes, samples: l.length, survivalRate: s / l.length, interval: wilson(s, l.length), medianLifetimeMs: median(l.map((g) => g.lifetimeMs!)), medianMarginBps: median(l.map((g) => g.marginBps)) }; }).sort((a, b) => b.samples - a.samples),
    };
  }
}
