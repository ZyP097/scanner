import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { WebSocketServer } from "ws";
import { Analyzer, type GapEvent } from "../ai-analyzer/analyzer.js";
import { evaluate, LogisticModel, wilson } from "../ai-analyzer/model.js";
import { loadEnv } from "../config/env.js";
import { defaultSettings, looserThan, settingsSchema } from "../config/settings.js";
import { opportunityId, poolGuards } from "../executor/request.js";
import { liveChecklist } from "../executor/live-gate.js";
import { loadNetwork } from "../config/network.js";
import { auctionBid } from "../mev-protection/auction.js";
import { Alerts } from "../monitoring/alerts.js";
import { chain, impactBps, legCurve, marginBps, optimalInput, output, virtualReserves } from "../price-engine/amm.js";
import { minOut } from "../profit-engine/profit.js";
import { CircuitBreaker } from "../risk-manager/breaker.js";
import { assess, type RiskContext } from "../risk-manager/risk.js";
import { FailoverProvider } from "../rpc/client.js";
import { HeadStream } from "../rpc/heads.js";
import { findRoutes, strategyOf } from "../scanner/routes.js";
import { Bus } from "../shared/events.js";
import type { AiAnalysis, CostBreakdown, Leg, Pool, PoolState, Token } from "../shared/types.js";
import { errorText, fromNumber, sleep, toNumber } from "../shared/util.js";

const token = (symbol: string, n: number, decimals = 18): Token => ({ symbol, address: "0x" + String(n).padStart(40, "0"), decimals, feed: "0x" + "f".repeat(40), heartbeat: 90_000 });
const WETH = token("WETH", 1), USDC = token("USDC", 2, 6), ARB = token("ARB", 3);
const pool = (id: string, dex: Pool["dex"], a: Token, b: Token, liquidityUsd = 1e6): Pool => ({ id, dex, label: `${dex} ${id}`, token0: a, token1: b, liquidityUsd, feeTier: dex === "UNISWAP_V3" ? 500 : undefined });
const state = (x: number, y: number, fee = 0.0005): PoolState => ({ x, y, feeXY: fee, feeYX: fee });

describe("Motorul de pret", () => {
  const A = pool("a", "UNISWAP_V3", WETH, USDC), B = pool("b", "CAMELOT_V3", WETH, USDC), sa = state(1_000, 1_565_000), sb = state(800, 1_240_000, 0.0001);
  const legs: Leg[] = [{ pool: A, tokenIn: WETH, tokenOut: USDC }, { pool: B, tokenIn: USDC, tokenOut: WETH }], t = chain(legCurve(legs[0], sa), legCurve(legs[1], sb));
  const direct = (x: number) => { const u = (0.9995 * x * sa.y) / (sa.x + 0.9995 * x); return (0.9999 * u * sb.x) / (sb.y + 0.9999 * u); };

  it("formula compusa este egala cu schimburile facute pe rand", () => { for (const x of [0.001, 1, 25, 400]) assert.ok(Math.abs(output(t, x) - direct(x)) < 1e-9 * x); });
  it("suma optima bate orice alta suma, dupa comisionul Aave", () => {
    const fee = 0.0005, best = optimalInput(t, fee), profit = (x: number) => direct(x) - x * (1 + fee); assert.ok(best > 0 && profit(best) > 0);
    for (let x = 0.05; x < 60; x *= 1.07) assert.ok(profit(best) >= profit(x) - 1e-12, `la ${x}`);
  });
  it("fara diferenta de pret nu propune nicio suma", () => { const flat = chain(legCurve(legs[0], state(1_000, 1_550_000)), legCurve(legs[1], state(800, 1_240_000))); assert.ok(marginBps(flat) < 0); assert.equal(optimalInput(flat, 0.0005), 0); });
  it("o diferenta mai mica decat comisionul Aave nu este o ocazie", () => { const tiny = { a: 1.0003, b: 1, c: 0.001 }; assert.ok(marginBps(tiny) > 0); assert.equal(optimalInput(tiny, 0.0005), 0); });
  it("impactul creste cu suma", () => { assert.ok(impactBps(t, 1) < impactBps(t, 10)); assert.ok(impactBps(t, 1e-9) < 1e-3); });
  it("rezervele virtuale dau pretul din sqrtPriceX96", () => { const r = virtualReserves(BigInt(Math.round(Math.sqrt(1550e6 / 1e18) * 2 ** 96)), 10n ** 18n, 18, 6)!; assert.ok(Math.abs(r.y / r.x - 1550) < 0.01); assert.equal(virtualReserves(0n, 1n, 18, 6), null); });
});

describe("Traseele", () => {
  const pools = [pool("u5", "UNISWAP_V3", WETH, USDC), pool("u30", "UNISWAP_V3", WETH, USDC), pool("c3", "CAMELOT_V3", WETH, USDC), pool("ua", "UNISWAP_V3", WETH, ARB), pool("ca", "CAMELOT_V3", ARB, USDC)];
  const states = new Map([["u5", state(1_000, 1_550_000)], ["u30", state(500, 770_000, 0.003)], ["c3", state(300, 471_000, 0.0001)], ["ua", state(400, 6_200_000)], ["ca", state(3_000_000, 303_000)]]);
  const routes = findRoutes(pools, states, [WETH, USDC], 0.0005, 10_000);
  it("gaseste strategiile directa, inversa, cu mai multe fonduri si triunghiulara", () => { const s = new Set(routes.map((r) => r.route.strategy)); for (const x of ["DIRECT", "REVERSE", "MULTI_POOL", "TRIANGULAR"]) assert.ok(s.has(x as any), x); });
  it("fiecare traseu este inchis, legat si nu trece de doua ori prin acelasi fond", () => {
    for (const { route } of routes) { assert.equal(route.legs[0].tokenIn, route.asset); assert.equal(route.legs.at(-1)!.tokenOut, route.asset); route.legs.slice(1).forEach((l, i) => assert.equal(l.tokenIn, route.legs[i].tokenOut)); assert.equal(new Set(route.legs.map((l) => l.pool.id)).size, route.legs.length); }
  });
  it("cel mai bun traseu cumpara unde este ieftin si vinde unde este scump", () => { const best = routes.filter((r) => r.route.legs.length === 2 && r.route.asset === WETH)[0]; assert.equal(best.route.legs[0].pool.id, "c3"); assert.ok(best.netAfterLoanFee > 0); });
  it("un fond aproape gol nu ocupa locul traseelor adevarate, oricat de mare ii este marja", () => {
    const ghost = pool("gol", "UNISWAP_V3", WETH, USDC, 50_000), s = new Map(states).set("gol", state(0.00001, 0.03)), usd = (a: string) => (a === WETH.address ? 1550 : a === USDC.address ? 1 : 0.1), all = findRoutes([...pools, ghost], s, [WETH, USDC], 0.0005, 10_000, usd);
    const through = (r: (typeof all)[number]) => r.route.legs.some((l) => l.pool.id === "gol"), first = all.findIndex(through);
    assert.ok(all[first].marginBps > all[0].marginBps); assert.ok(all.slice(first).every(through), "dupa primul traseu prin fondul gol nu mai urmeaza niciunul adevarat");
  });
  it("fondurile sub lichiditatea minima vin dupa cele prin care am avea voie sa executam", () => {
    const flat = new Map([["u5", state(1_000, 1_550_000)], ["c3", state(300, 465_000, 0.0001)], ["mic", state(100, 155_060, 0.0001)]]), small = pool("mic", "CAMELOT_V2", WETH, USDC, 4_000), usd = (a: string) => (a === WETH.address ? 1550 : 1);
    const all = findRoutes([pools[0], pools[2], small], flat, [WETH, USDC], 0.0005, 100, usd, 10_000), k = all.findIndex((r) => r.route.legs.some((l) => l.pool.id === "mic")); assert.equal(k, 4); assert.ok(all[k].marginBps > all[0].marginBps);
  });
  it("un fond fara stare este ignorat", () => { const s = new Map(states); s.delete("c3"); assert.ok(!findRoutes(pools, s, [WETH], 0.0005).some((r) => r.route.legs.some((l) => l.pool.id === "c3"))); });
  it("sensul stabileste numele strategiei", () => { const l = (p: Pool): Leg => ({ pool: p, tokenIn: WETH, tokenOut: USDC }); assert.equal(strategyOf([l(pools[0]), l(pools[2])]), "DIRECT"); assert.equal(strategyOf([l(pools[2]), l(pools[0])]), "REVERSE"); });
  it("identificatorul depinde de traseu, suma si bloc", () => { const r = routes[0].route; assert.equal(opportunityId(r, 5n, 1), opportunityId(r, 5n, 1)); assert.notEqual(opportunityId(r, 5n, 1), opportunityId(r, 5n, 2)); assert.notEqual(opportunityId(r, 5n, 1), opportunityId(r, 6n, 1)); });
});

describe("Sume exacte", () => {
  it("minimul acceptat respecta mereu limita din contract", () => { for (let i = 0; i < 2_000; i++) { const q = BigInt(Math.floor(Math.random() * 1e15)) + 1n, m = minOut(q, 50); assert.ok(m <= q && m > 0n && m * 10_000n >= q * 9_950n); } });
  it("conversiile nu inventeaza precizie", () => { assert.equal(fromNumber(1.5, 18), 1_500000000_000000000n); assert.equal(fromNumber(12.345678, 6), 12_345678n); assert.equal(fromNumber(-1, 18), 0n); assert.equal(fromNumber(NaN, 6), 0n); assert.equal(toNumber(1_500_000n, 6), 1.5); });
});

describe("AI Analyzer", () => {
  it("fara date spune ca nu stie, nu inventeaza o probabilitate", () => { const p = new Analyzer(500).probability({ id: "x", asset: WETH, legs: [], strategy: "DIRECT" }, []); assert.equal(p.executionProbability, null); assert.match(p.method, /insuficiente/); });
  const gap = (i: number, survived: boolean, margin: number): GapEvent => ({ id: String(i), startedAt: i, routeId: "r", dexes: "UNISWAP_V3", features: [Math.log1p(margin), 5, 2, 0, 0, 0, 3, 2], marginBps: margin, lifetimeMs: survived ? 2_000 : 200, survived, horizonMs: 500, worthUsd: 0.5 });
  const route = { id: "x", asset: WETH, strategy: "MULTI_POOL" as const, legs: [{ pool: pool("u", "UNISWAP_V3", WETH, USDC), tokenIn: WETH, tokenOut: USDC }] };
  it("cu putine date foloseste frecventa observata, cu interval de incredere", () => {
    const a = new Analyzer(500); a.load(Array.from({ length: 40 }, (_, i) => gap(i, i % 4 === 0, 3))); const p = a.probability(route, gap(0, true, 3).features);
    assert.equal(p.executionProbability, 0.25); assert.ok(p.probabilityInterval![0] < 0.25 && p.probabilityInterval![1] > 0.25); assert.match(p.method, /10 din 40/); assert.equal(a.report().status, "FRECVENTE OBSERVATE");
  });
  it("cand se schimba timpul de executie, observatiile raman bune si sansa se socoteste din nou", () => {
    const a = new Analyzer(500); a.load(Array.from({ length: 40 }, (_, i) => gap(i, i % 4 === 0, 3))); const p = () => a.probability(route, gap(0, true, 3).features).executionProbability;
    a.setHorizon(100); assert.equal(p(), 1); a.setHorizon(3_000); assert.equal(p(), 0); a.setHorizon(500); assert.equal(p(), 0.25); assert.equal(a.observations, 40);
  });
  it("modelul invata o regula reala si o masoara pe date pe care nu le-a vazut", () => {
    const a = new Analyzer(500), rnd = lcg(7), data = Array.from({ length: 1_200 }, (_, i) => { const m = rnd() * 40; return gap(i, rnd() < 1 / (1 + Math.exp(-(m - 20) / 4)), m); }); a.load(data);
    assert.equal(a.report().status, "MODEL ACTIV"); assert.ok(a.metrics!.brier < a.metrics!.baselineBrier * 0.7); assert.ok(a.metrics!.auc! > 0.85);
    assert.ok(a.probability(route, gap(0, true, 38).features).executionProbability! > 0.8); assert.ok(a.probability(route, gap(0, true, 2).features).executionProbability! < 0.2);
  });
  it("daca datele sunt zgomot, modelul nu este folosit", () => { const a = new Analyzer(500), rnd = lcg(11); a.load(Array.from({ length: 800 }, (_, i) => gap(i, rnd() < 0.5, rnd() * 40))); if (a.report().status === "MODEL ACTIV") assert.ok(a.metrics!.brier < a.metrics!.baselineBrier); assert.ok(Math.abs(a.probability(route, gap(0, true, 20).features).executionProbability! - 0.5) < 0.1); });
  it("durata unei diferente se masoara o singura data, chiar daca apare pe mai multe trasee", () => {
    const a = new Analyzer(500), e = (id: string, pools: string[], m: number) => ({ route: { id, asset: WETH, strategy: "DIRECT" as const, legs: pools.map((p) => ({ pool: pool(p, "UNISWAP_V3", WETH, USDC), tokenIn: WETH, tokenOut: USDC })) }, marginBps: m, optimalAmount: 1, grossProfit: 0, netAfterLoanFee: m / 10_000 }), usd = () => 1550;
    a.observeGaps([e("r1", ["a", "b"], 5), e("r2", ["a", "c"], 4)], usd, 0.03, 0); a.observeGaps([e("r1", ["a", "b"], 5)], usd, 0.03, 300); a.observeGaps([e("r1", ["a", "b"], 5)], usd, 0.03, 700); a.observeGaps([], usd, 0.03, 900);
    assert.equal(a.closed.length, 1); assert.equal(a.closed[0].survived, true); assert.equal(a.closed[0].lifetimeMs, 900);
    a.observeGaps([e("r1", ["a", "b"], 5)], usd, 0.03, 1_000); a.observeGaps([], usd, 0.03, 1_200); assert.equal(a.closed[1].survived, false); assert.ok(Math.abs(a.closed[0].worthUsd - 0.775) < 1e-9);
  });
  it("in datele de invatare intra numai diferentele care acopera gasul, iar pragul ramane cel de la aparitie", () => {
    const a = new Analyzer(500), e = (net: number) => [{ route: { id: "p", asset: WETH, strategy: "DIRECT" as const, legs: [{ pool: pool("a", "UNISWAP_V3", WETH, USDC), tokenIn: WETH, tokenOut: USDC }] }, marginBps: 900, optimalAmount: 1, grossProfit: net, netAfterLoanFee: net }], usd = () => 1_500, seen = (net: number, gas: number, at: number) => a.observeGaps(e(net), usd, gas, at);
    seen(1e-7, 0.03, 0); seen(0.0000133, 0.03, 100); a.observeGaps([], usd, 0.03, 900); assert.equal(a.closed.length, 0); // praf, apoi doi centi: sub gasul de trei centi
    seen(0.001, 0, 1_000); a.observeGaps([], usd, 0, 1_900); assert.equal(a.closed.length, 0); // pretul gasului nu se stie inca
    seen(0.00004, 0.03, 2_000); seen(0.00004, 5, 2_700); assert.equal(a.closed.length, 0); a.observeGaps([], usd, 5, 2_800); assert.equal(a.closed.length, 1); assert.equal(a.closed[0].lifetimeMs, 800); // gasul s-a scumpit intre timp, diferenta nu a disparut
  });
  it("AUC, Brier si intervalul Wilson au valorile cunoscute", () => { const m = evaluate([0.9, 0.8, 0.3, 0.1], [1, 1, 0, 0], 0.5); assert.equal(m.auc, 1); assert.ok(Math.abs(m.brier - 0.0375) < 1e-12); assert.equal(evaluate([0.5, 0.5], [1, 0], 0.5).auc, 0.5); const [lo, hi] = wilson(5, 10); assert.ok(Math.abs(lo - 0.2366) < 1e-3 && Math.abs(hi - 0.7634) < 1e-3); });
  it("modelul poate fi explicat", () => { const m = new LogisticModel(["a", "b"]).train([[0, 1], [1, 1], [2, 1], [3, 1]], [0, 0, 1, 1]); assert.equal(m.explain([3, 1])[0].name, "a"); assert.ok(m.explain([3, 1])[0].effect > 0); });
});
function lcg(seed: number) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }

describe("Blocuri noi prin WebSocket", () => {
  const node = (port = 0) => new Promise<WebSocketServer>((ok) => { const w: WebSocketServer = new WebSocketServer({ host: "127.0.0.1", port }, () => ok(w)); w.on("connection", (c) => c.on("message", (m) => { const q = JSON.parse(String(m)); assert.equal(q.method, "eth_subscribe"); assert.deepEqual(q.params, ["newHeads"]); c.send(JSON.stringify({ jsonrpc: "2.0", id: q.id, result: "0xabc" })); })); });
  const block = (w: WebSocketServer, n: number) => w.clients.forEach((c) => c.send(JSON.stringify({ jsonrpc: "2.0", method: "eth_subscription", params: { subscription: "0xabc", result: { number: "0x" + n.toString(16) } } })));
  const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await sleep(20); assert.ok(f()); };
  it("anunta fiecare bloc si se reconecteaza singur dupa o intrerupere", async () => {
    let w = await node(); const port = (w.address() as AddressInfo).port, seen: number[] = [], h = new HeadStream(`ws://127.0.0.1:${port}`, (n) => seen.push(n), 50); h.start();
    await until(() => h.connected); block(w, 41); block(w, 42); await until(() => seen.length === 2); assert.deepEqual(seen, [41, 42]);
    w.clients.forEach((c) => c.terminate()); await new Promise((r) => w.close(r)); await until(() => !h.connected);
    w = await node(port); await until(() => h.connected); block(w, 43); await until(() => seen.length === 3); assert.equal(h.blocks, 3);
    h.stop(); await until(() => w.clients.size === 0); assert.equal(h.connected, false); await new Promise((r) => w.close(r));
  });
  it("o conexiune care tace este inchisa si reluata", async () => {
    const w = await node(); let opened = 0; w.on("connection", () => opened++); const h = new HeadStream(`ws://127.0.0.1:${(w.address() as AddressInfo).port}`, () => {}, 20, 120); h.start();
    await until(() => opened >= 2); h.stop(); await new Promise((r) => w.close(r));
  });
});

describe("Licitatia pentru ordine", () => {
  const offer = (surplusUsd: number, p: Partial<Parameters<typeof auctionBid>[0]> = {}) => auctionBid({ surplusUsd, shareBps: 5_000, maxUsd: 2, units: 600_000n, ethUsd: 1_550, ...p });
  it("ofera o parte din castigul de peste minim, pana la plafon", () => {
    assert.ok(Math.abs(offer(1).usd - 0.5) < 1e-4); assert.ok(Math.abs(offer(100).usd - 2) < 1e-4); assert.ok(Math.abs(offer(1, { shareBps: 9_000 }).usd - 0.9) < 1e-4);
    const b = offer(1); assert.ok(Math.abs(Number(b.perGasWei) * 600_000 * 1_550 / 1e18 - b.usd) < 1e-9); // aceeasi suma, pe unitatea de gas
  });
  it("fara castig peste minim nu ofera nimic, iar profitul net nu coboara niciodata sub minim", () => {
    for (const s of [0, -1, -50]) assert.deepEqual(offer(s), { perGasWei: 0n, usd: 0 }); assert.equal(offer(1, { units: 0n }).perGasWei, 0n);
    const rnd = lcg(3); for (let i = 0; i < 500; i++) { const surplus = rnd() * 50, b = offer(surplus, { shareBps: Math.floor(rnd() * 9_500), maxUsd: rnd() * 100 }); assert.ok(b.usd <= surplus && b.usd >= 0); }
  });
});

describe("Protectia dinaintea imprumutului", () => {
  const leg = (dex: Pool["dex"], sellsToken0: boolean) => ({ pool: pool("0x" + "ab".repeat(20), dex, WETH, USDC), tokenIn: sellsToken0 ? WETH : USDC, tokenOut: sellsToken0 ? USDC : WETH }), hex = (v: bigint) => "0x" + v.toString(16).padStart(64, "0"), ANY = 2n ** 256n - 1n;
  const guard = (dex: Pool["dex"], sellsToken0: boolean, room = 0.002) => poolGuards({ id: "g", asset: WETH, strategy: "DIRECT", legs: [leg(dex, sellsToken0)] }, [hex(10n ** 18n)], room)[0];
  it("limita este pusa numai in directia care ne strica pretul", () => {
    for (const dex of ["UNISWAP_V3", "CAMELOT_V3", "CAMELOT_V4"] as const) { const sell = guard(dex, true), buy = guard(dex, false); assert.equal(sell.kind, dex === "UNISWAP_V3" ? 0 : 1); assert.equal(sell.min, 999n * 10n ** 15n); assert.equal(sell.max, ANY); assert.equal(buy.min, 0n); assert.equal(buy.max, 1001n * 10n ** 15n); }
    const sell = guard("CAMELOT_V2", true), buy = guard("CAMELOT_V2", false); assert.equal(sell.kind, 2); assert.equal(sell.min, 0n); assert.equal(sell.max, 1001n * 10n ** 15n); assert.equal(buy.min, 999n * 10n ** 15n); assert.equal(buy.max, ANY);
  });
  it("loc pentru o miscare mai mica decat castigul, impartit la schimburi; un fond care nu a raspuns nu este pazit", () => {
    const [a, b] = poolGuards({ id: "g", asset: WETH, strategy: "DIRECT", legs: [leg("UNISWAP_V3", true), leg("CAMELOT_V3", false)] }, [hex(10n ** 18n), hex(10n ** 18n)], 0.004); assert.equal(a.min, 999n * 10n ** 15n); assert.equal(b.max, 1001n * 10n ** 15n);
    assert.ok(guard("UNISWAP_V3", true, 0).min < 10n ** 18n); assert.deepEqual(poolGuards({ id: "g", asset: WETH, strategy: "DIRECT", legs: [leg("UNISWAP_V3", true)] }, [null], 0.01), []);
  });
});

describe("Risk Manager", () => {
  const costs = (o: Partial<CostBreakdown> = {}): CostBreakdown => ({ loanAmount: 1n, finalAmount: 2n, flashLoanFee: 0n, flashLoanFeeBps: 5, dexFeesUsd: 1, priceImpactBps: 10, slippageReserveUsd: 1, gasUnits: 1n, gasPriceWei: 20_000_000n, gasCostEth: 0, gasCostUsd: 0.02, priorityFeeWei: 0n, priorityFeeUsd: 0.2, infrastructureUsd: 0, mevExposureUsd: 0, grossProfitUsd: 5, netProfitUsd: 3, netProfitAsset: 1n, priceSource: "", ...o });
  const ai = (o: Partial<AiAnalysis> = {}): AiAnalysis => ({ classification: "", executionProbability: 0.9, probabilityInterval: null, method: "", samples: 100, recommendation: "", anomalies: [], volatilityBpsPerMin: 2, survivalMs: { median: 1, samples: 1 }, ...o });
  const route = { id: "r", asset: WETH, strategy: "DIRECT" as const, legs: [{ pool: pool("a", "UNISWAP_V3", WETH, USDC), tokenIn: WETH, tokenOut: USDC }, { pool: pool("b", "CAMELOT_V3", WETH, USDC, 50_000), tokenIn: USDC, tokenOut: WETH }] };
  const base = (): RiskContext => ({ mode: "LIVE", settings: defaultSettings(), route, costs: costs(), contractMinProfit: 1n, ai: ai(), loanUsd: 1_000, ageMs: 100, simulation: { ok: true, reason: null }, deviationsBps: [5, -20], sequencerUp: true, emergencyStop: false, breakerOpen: false, today: { gasUsd: 0, exposureUsd: 0 }, failedInARow: 0, pending: 0, states: new Map() });
  it("aproba o oportunitate buna", () => { const r = assess(base()); assert.deepEqual(r.reasons, []); assert.equal(r.approved, true); assert.equal(Math.round(r.factors.reduce((a, f) => a + f.points, 0)), r.score); });
  const cases: [string, string, Partial<RiskContext>][] = [
    ["profit sub prag", "profit", { costs: costs({ netProfitUsd: 0.1 }) }], ["castig sub minimul din contract", "contractMinimum", { contractMinProfit: 2n }], ["incercarile pierdute costa mai mult decat castiga", "expected", { settings: settingsSchema.parse({ minExecutionProbability: 0.1, maxPriorityFeeUsd: 10 }), costs: costs({ netProfitUsd: 0.6, priorityFeeUsd: 4 }), ai: ai({ executionProbability: 0.3 }) }],
    ["oferta trece de bugetul zilnic", "gasBudget", { costs: costs({ priorityFeeUsd: 5 }) }], ["imprumut prea mare", "loan", { loanUsd: 30_000 }], ["impact prea mare", "impact", { costs: costs({ priceImpactBps: 150 }) }], ["gas prea scump", "gasPrice", { costs: costs({ gasPriceWei: 2_000_000_000n }) }],
    ["buget de gas epuizat", "gasBudget", { today: { gasUsd: 4.99, exposureUsd: 0 } }], ["expunere zilnica depasita", "exposure", { today: { gasUsd: 0, exposureUsd: 249_500 } }], ["prea multe esecuri", "failures", { failedInARow: 3 }], ["tranzactie in asteptare", "pending", { pending: 1 }],
    ["pret departe de Chainlink", "oracle", { deviationsBps: [0, 350] }], ["abatere necunoscuta", "oracle", { deviationsBps: [5, null] }], ["sequencer oprit", "sequencer", { sequencerUp: false }], ["sequencer necunoscut", "sequencer", { sequencerUp: null }], ["simulare esuata", "simulation", { simulation: { ok: false, reason: "InsufficientProfit" } }], ["oportunitate veche", "age", { ageMs: 5_000 }],
    ["oprire de urgenta", "emergency", { emergencyStop: true }], ["siguranta declansata", "breaker", { breakerOpen: true }], ["anomalie de pret", "anomaly", { ai: ai({ anomalies: ["x"] }) }], ["sansa mica", "probability", { ai: ai({ executionProbability: 0.2 }) }], ["sansa necunoscuta in LIVE", "probability", { ai: ai({ executionProbability: null }) }],
  ];
  for (const [name, id, change] of cases) it(`respinge: ${name}`, () => { const r = assess({ ...base(), ...change }); assert.equal(r.approved, false); assert.ok(r.checks.find((c) => c.id === id && !c.ok), JSON.stringify(r.reasons)); });
  it("respinge lichiditatea mica, tokenurile si DEX-urile neaprobate", () => {
    const small = { ...route, legs: [route.legs[0], { ...route.legs[1], pool: pool("b", "CAMELOT_V3", WETH, USDC, 500) }] }; assert.ok(assess({ ...base(), route: small }).checks.find((c) => c.id === "liquidity" && !c.ok));
    const s = settingsSchema.parse({ tokenWhitelist: ["WETH"], dexWhitelist: ["UNISWAP_V3"] }), r = assess({ ...base(), settings: s }); assert.ok(r.checks.find((c) => c.id === "tokens" && !c.ok)); assert.ok(r.checks.find((c) => c.id === "dexes" && !c.ok));
  });
  it("in simulare, lipsa datelor AI nu blocheaza", () => assert.equal(assess({ ...base(), mode: "SIMULATION", ai: ai({ executionProbability: null }) }).approved, true));
  it("siguranta se declanseaza dupa esecuri la rand si nu se reface singura", () => { const b = new CircuitBreaker(new Bus(), () => 3); b.failure("a"); b.success(); b.failure("a"); b.failure("b"); assert.equal(b.open, false); b.failure("c"); assert.equal(b.open, true); b.success(); assert.equal(b.blocked, true); b.reset("admin"); assert.equal(b.blocked, false); });
  it("maximele nu pot fi depasite din dashboard", () => { for (const bad of [{ maxLoanUsd: 1e9 }, { maxSlippageBps: 500 }, { minNetProfitUsd: 0 }, { maxFailedTransactions: 0 }]) assert.throws(() => settingsSchema.parse(bad)); });
});

describe("RPC Failure", () => {
  const servers: ReturnType<typeof createServer>[] = [];
  const fake = async (answer: (body: any, n: number) => { status?: number; body?: any; delay?: number }, chain = 42161) => { let n = 0; const s = createServer(async (q: IncomingMessage, r) => { let d = ""; for await (const c of q) d += c; const b = JSON.parse(d); if (b.method === "eth_chainId") { r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ jsonrpc: "2.0", id: b.id, result: "0x" + chain.toString(16) })); return; } const a = answer(b, ++n); if (a.delay) await sleep(a.delay); r.statusCode = a.status ?? 200; r.end(JSON.stringify({ jsonrpc: "2.0", id: b.id, ...a.body })); }); await new Promise<void>((f) => s.listen(0, "127.0.0.1", f)); servers.push(s); return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, calls: () => n }; };
  after(() => servers.forEach((s) => s.close()));
  it("trece la urmatorul server la eroare HTTP, limita sau lipsa de raspuns", async () => {
    const bad = await fake(() => ({ status: 429, body: {} })), slow = await fake(() => ({ delay: 2_000, body: { result: "0x1" } })), good = await fake(() => ({ body: { result: "0x2a" } })), p = new FailoverProvider([bad.url, slow.url, good.url], 42161, 300);
    assert.equal(await p.send("eth_blockNumber", []), "0x2a"); assert.equal(await p.send("eth_blockNumber", []), "0x2a"); assert.equal(bad.calls(), 1); const st = p.status(); assert.equal(st[0].ok, false); assert.equal(st[2].ok, true); p.destroy();
  });
  it("o tranzactie anulata de contract nu este tratata ca problema de server", async () => { const a = await fake(() => ({ body: { error: { code: 3, message: "execution reverted", data: "0x12345678" } } })), b = await fake(() => ({ body: { result: "0x1" } })), p = new FailoverProvider([a.url, b.url], 42161); await assert.rejects(p.send("eth_call", [{}, "latest"])); assert.equal(b.calls(), 0); p.destroy(); });
  it("un server de pe alta retea nu este folosit niciodata", async () => {
    const other = await fake(() => ({ body: { result: "0xbad" } }), 1), good = await fake(() => ({ body: { result: "0x2a" } })), p = new FailoverProvider([other.url, good.url], 42161, 300);
    for (let i = 0; i < 5; i++) assert.equal(await p.send("eth_blockNumber", []), "0x2a"); assert.equal(other.calls(), 0); const [st] = p.status(); assert.equal(st.ok, false); assert.match(st.lastError!, /altă rețea \(chainId 1\)/); p.destroy();
    const alone = new FailoverProvider([other.url], 42161, 300); await assert.rejects(alone.send("eth_blockNumber", []), /Toate serverele RPC au eșuat/); alone.destroy();
  });
  it("daca toate cad, spune asta in loc sa ramana agatat", async () => { const a = await fake(() => ({ status: 500, body: {} })), p = new FailoverProvider([a.url], 42161, 300); await assert.rejects(p.send("eth_blockNumber", []), /Toate serverele RPC au eșuat/); p.destroy(); });
  it("adresele cu chei nu apar in mesajele de eroare", () => assert.equal(errorText(new Error("nu raspunde https://rpc.example.com/v2/CHEIE-SECRETA acum")), "nu raspunde rpc.example.com acum"));
});

describe("Configurare si LIVE", () => {
  it("in LIVE nimic nu poate deveni mai permisiv: maxime, minime si liste", () => {
    const now = defaultSettings(), looser = (p: Partial<typeof now>) => looserThan({ ...now, ...p }, now); assert.deepEqual(looser({}), []);
    for (const [k, v] of Object.entries(now)) { // fiecare setare numerica este ori un maxim, ori un minim; pragurile de anuntare nu tin de risc
      if (typeof v !== "number" || k === "highProfitUsd") continue; const up = looser({ [k]: v * 1.5 + 1 }), down = looser({ [k]: v / 2 }); assert.deepEqual([...up, ...down], [k], k); assert.equal(up.length === 1, k.startsWith("max") || ["opportunityTtlMs", "txDeadlineSeconds", "priorityFeeShareBps"].includes(k), k);
    }
    assert.deepEqual(looser({ dexWhitelist: ["UNISWAP_V3"], tokenWhitelist: ["WETH"] }), []); assert.deepEqual(looser({ tokenWhitelist: [...now.tokenWhitelist, "NOU"] }), ["tokenWhitelist"]);
  });
  it("secretele pot veni din fisiere, fara sa apara in mediu", () => { const f = join(mkdtempSync(join(tmpdir(), "zyp-")), "token"); writeFileSync(f, "un-token-de-administrator-destul-de-lung-1234\n"); assert.equal(loadEnv({ ADMIN_TOKEN_FILE: f }).ADMIN_TOKEN, "un-token-de-administrator-destul-de-lung-1234"); });
  it("LIVE nu se poate porni din variabile de mediu", () => { assert.throws(() => loadEnv({ EXECUTION_MODE: "LIVE" }), /LIVE nu se pornește/); assert.equal(loadEnv({}).EXECUTION_MODE, "SIMULATION"); assert.equal(loadEnv({}).LIVE_TRADING_ALLOWED, false); });
  it("tokenul de administrator scurt este refuzat", () => assert.throws(() => loadEnv({ ADMIN_TOKEN: "scurt" }), /32/));
  it("lista de verificari este plina de refuzuri cat timp nimic nu este pregatit", () => {
    const items = liveChecklist({ env: loadEnv({}), net: loadNetwork("arbitrum", ""), settings: defaultSettings(), contract: null, wallet: null, addressChecks: null, lastSimulation: null, localCopy: true, observations: 0, databaseOk: true, cacheOk: true, blocked: null });
    // raportul testelor este in proiect, pentru codul compilat acum; restul nu poate trece fara contract, portofel si audit
    assert.deepEqual(items.filter((i) => i.ok && i.id !== "tests").map((i) => i.id).sort(), ["breaker", "services"]); for (const id of ["network", "analyzer", "audit", "deployment", "wallet", "limits", "simulation", "addresses"]) assert.ok(items.some((i) => i.id === id && !i.ok), id);
  });
});

describe("Alerte", () => {
  it("trimite pe Telegram date reale, o singura data, si nu scapa tokenul in erori", async () => {
    const got: any[] = [], s = createServer(async (q, r) => { let d = ""; for await (const c of q) d += c; got.push({ url: q.url, body: JSON.parse(d) }); r.end('{"ok":true}'); }); await new Promise<void>((f) => s.listen(0, "127.0.0.1", f));
    const bus = new Bus(), a = new Alerts(bus, { ok: false } as any, () => defaultSettings(), "123:SECRET", "42", `http://127.0.0.1:${(s.address() as AddressInfo).port}`);
    bus.notify("TRADE_EXECUTED", "info", "Arbitraj executat", { hash: "0xabc" }); bus.notify("TRADE_EXECUTED", "info", "Arbitraj executat", { hash: "0xabc" }); bus.notify("OPPORTUNITY_DETECTED", "info", "nu este in lista de notificat"); await sleep(400);
    assert.equal(got.length, 1); assert.equal(got[0].body.chat_id, "42"); assert.match(got[0].body.text, /hash: 0xabc/); assert.equal(a.recent.length, 2); s.close(); s.closeAllConnections();
    const down = new Alerts(bus, { ok: false } as any, () => defaultSettings(), "123:SECRET", "42", "http://127.0.0.1:1"); bus.notify("RPC_ERROR", "critical", "alt mesaj"); await sleep(300); assert.ok(down.telegram.lastError && !down.telegram.lastError.includes("SECRET"));
  });
});
