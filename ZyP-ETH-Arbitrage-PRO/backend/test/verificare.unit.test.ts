// Probe ale verificarii adverse (ramura verificare-live). Fiecare test descrie comportamentul CORECT; cat timp pica, defectul exista.
//   node --import tsx --test test/verificare.unit.test.ts
import assert from "node:assert/strict";
import { createServer as http } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { AbiCoder } from "ethers";
import { createServer } from "../api/server.js";
import { Cache } from "../cache/redis.js";
import { loadEnv } from "../config/env.js";
import { loadNetwork } from "../config/network.js";
import { defaultSettings, type Settings } from "../config/settings.js";
import { Database } from "../db/database.js";
import { Engine } from "../engine.js";
import { liveChecklist } from "../executor/live-gate.js";
import { Alerts } from "../monitoring/alerts.js";
import { FailoverProvider } from "../rpc/client.js";
import { Bus } from "../shared/events.js";
import { sleep } from "../shared/util.js";

const ADMIN = "token-de-administrator-pentru-teste-0123456789", KEY = "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"; // cheia publica de test nr. 1 din Hardhat
const make = (extra: Record<string, string> = {}) => new Engine(loadEnv({ ADMIN_TOKEN: ADMIN, RPC_URLS: "http://127.0.0.1:1", ...extra }), loadNetwork("arbitrum", ""), new Database("postgres://x@127.0.0.1:1/x"), new Cache("redis://127.0.0.1:1"));
const serve = async (answer: (b: any) => object | Promise<object>) => { const s = http(async (q, r) => { let d = ""; for await (const c of q) d += c; const b = JSON.parse(d); r.end(JSON.stringify({ jsonrpc: "2.0", id: b.id, ...(b.method === "eth_chainId" ? { result: "0xa4b1" } : await answer(b)) })); }); await new Promise<void>((f) => s.listen(0, "127.0.0.1", f)); return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => { s.close(); s.closeAllConnections(); } }; };

describe("Verificare: API", () => {
  it("V01 un strain nu poate bloca oprirea de urgenta a administratorului (toti vin prin acelasi proxy)", async () => {
    const e = make(), api = await createServer(e, new Alerts(e.bus, e.db, () => e.settings)), proxy = "172.18.0.7"; // adresa containerului Caddy, aceeasi pentru toata lumea
    try {
      for (let i = 0; i < 20; i++) await api.inject({ method: "POST", url: "/api/emergency-stop", remoteAddress: proxy, headers: { "x-forwarded-for": "203.0.113.66" } }); // fara token
      const r = await api.inject({ method: "POST", url: "/api/emergency-stop", remoteAddress: proxy, headers: { "x-forwarded-for": "198.51.100.7", "x-admin-token": ADMIN } });
      assert.equal(r.statusCode, 200, `administratorul a primit ${r.statusCode}: ${r.body}`); assert.equal(e.breaker.emergencyStop, true);
    } finally { await api.close(); e.provider.destroy(); }
  });
});

describe("Verificare: limitele in LIVE", () => {
  const looser: Partial<Settings>[] = [{ maxLoanUsd: 100_000 }, { minPoolLiquidityUsd: 100 }, { minExecutionProbability: 0 }, { tokenWhitelist: ["WETH", "USDC", "ARB"] }, { dexWhitelist: ["UNISWAP_V3", "CAMELOT_V2"] }, { opportunityTtlMs: 30_000 }, { txDeadlineSeconds: 300 }, { maxPendingTransactions: 3 }, { executionLatencyMs: 50 }];
  for (const patch of looser) it(`V02 in LIVE nu se poate relaxa: ${JSON.stringify(patch)}`, async () => {
    const e = make(); e.executor.mode = "LIVE"; e.settings = { ...defaultSettings(), tokenWhitelist: ["WETH", "USDC"], dexWhitelist: ["UNISWAP_V3"] };
    try { await assert.rejects(e.updateSettings(patch, "administrator"), /LIVE/); } finally { e.provider.destroy(); }
  });
  it("V03 un motor mai strict decat contractul poate porni LIVE, unul mai permisiv nu", () => {
    const contract: any = { codeMatches: true, limits: { WETH: { maxLoan: 1n, minProfit: 1n } }, maxSlippageBps: 50, adapters: {}, codehash: "0x" }, ok = (maxSlippageBps: number) => liveChecklist({ env: loadEnv({}), net: loadNetwork("arbitrum", ""), settings: { ...defaultSettings(), maxSlippageBps }, contract, wallet: null, addressChecks: null, lastSimulation: null, localCopy: false, observations: 0, databaseOk: true, cacheOk: true, blocked: null }).find((i) => i.id === "limits")!.ok;
    assert.equal(ok(30), true, "contractul primeste cereri cu 0,3% cand maximul lui este 0,5%"); assert.equal(ok(150), false, "contractul refuza (SlippageTooHigh) orice cerere cu 1,5%");
  });
});

describe("Verificare: secrete", () => {
  it("V04 o cheie de portofel scrisa gresit nu apare in eroarea care ajunge in loguri", () => {
    for (const [name, k] of Object.entries({ "litera O in loc de zero": "0x" + KEY.replace("0", "O"), "un caracter lipsa": "0x" + KEY.slice(0, -1), "ghilimele ramase": `"0x${KEY}"` })) {
      let text = ""; try { make({ EXECUTOR_PRIVATE_KEY: k }).provider.destroy(); } catch (e: any) { text = `${e.stack} ${JSON.stringify(e)}`; } // exact ce scrie Node cand main.ts cade
      assert.ok(!text.includes(KEY.slice(30, 60)), `${name}: cheia este in eroare`);
    }
  });
  it("V05 o adresa RPC scrisa fara https:// nu isi arata cheia in raspunsul public /api/overview", async () => {
    const good = await serve(() => ({ result: "0x1" })), p = new FailoverProvider(["arb-mainnet.g.alchemy.com/v2/CHEIE-SECRETA", good.url], 42161, 500);
    try { await p.send("eth_blockNumber", []); assert.ok(!JSON.stringify(p.status()).includes("CHEIE-SECRETA"), JSON.stringify(p.status()[0])); } finally { p.destroy(); good.close(); }
  });
});

describe("Verificare: alerte si scanare", () => {
  it("V06 o problema care se repeta la 9 minute este anuntata din nou dupa 10 minute", () => {
    const bus = new Bus(), a = new Alerts(bus, { ok: false } as any, () => defaultSettings()), at = (minute: number) => bus.emit("system", { type: "SERVICE_DOWN", severity: "critical", message: "PostgreSQL nu răspunde", at: 1e12 + minute * 60_000 });
    for (let m = 0; m <= 63; m += 9) at(m); assert.ok(a.recent.length >= 4, `8 caderi in 63 de minute, anuntate: ${a.recent.length}`);
  });
  it("V07 doua tranzactii diferite pe acelasi traseu inseamna doua alerte", () => {
    const bus = new Bus(), a = new Alerts(bus, { ok: false } as any, () => defaultSettings()); for (const hash of ["0xaa", "0xbb"]) bus.notify("TRADE_FAILED", "warning", "Tranzacție anulată: WETH → USDC → WETH", { hash }); assert.equal(a.recent.length, 2);
  });
  it("V08 un singur numar de bloc gresit nu opreste scanarea pentru totdeauna, cu starea pe verde", async () => {
    const e = make(), m = e.multicall as any; let block = 100;
    try { m.read = async () => ({ blockNumber: 9_999_999_999, results: [] }); await e.scan(); m.read = async () => ({ blockNumber: block++, results: [`0x${block}`] }); const before = e.changes; for (let i = 0; i < 100; i++) await e.scan(); assert.ok(e.changes > before, `100 de scanari bune dupa cea gresita, folosite: ${e.changes - before}; lastBlock ${e.lastBlock}`); } finally { e.provider.destroy(); }
  });
  it("V09 o taxa maxima prea mica este o problema a cererii, nu a serverelor RPC", async () => {
    const s = await serve((b) => (b.method === "eth_sendRawTransaction" ? { error: { code: -32000, message: "max fee per gas less than block base fee: address 0x70997970C51812dc3A010C7d01b50e0d17dc79C8, maxFeePerGas: 20000000, baseFee: 41000000" } } : { result: "0x1" })), p = new FailoverProvider([s.url + "/a", s.url + "/b"], 42161, 500);
    try { await p.send("eth_blockNumber", []); await assert.rejects(p.send("eth_sendRawTransaction", ["0x00"])); assert.ok(p.status().every((x) => x.ok), JSON.stringify(p.status().map((x) => [x.ok, x.failures]))); } finally { p.destroy(); s.close(); }
  });
  it("V10 un server RPC blocat la un bloc vechi, dar rapid, nu lasa motorul orb cat timp altul merge", async () => {
    const block = (n: number) => ({ result: AbiCoder.defaultAbiCoder().encode(["tuple(bool,bytes)[]"], [[[true, AbiCoder.defaultAbiCoder().encode(["uint256"], [n])]]]) }), start = Date.now();
    const frozen = await serve(() => block(100)), healthy = await serve(async () => { await sleep(15); return block(100 + Math.floor((Date.now() - start) / 50)); }), e = make({ RPC_URLS: `${frozen.url},${healthy.url}` });
    try { for (const end = Date.now() + 9_000; Date.now() < end && !(e.lastBlock! > 100); await sleep(20)) await e.scan().catch(() => {}); assert.ok(e.lastBlock! > 100, `dupa ${e.scans} de scanari in 9 secunde motorul crede ca suntem la blocul ${e.lastBlock}; reteaua este la ${100 + Math.floor((Date.now() - start) / 50)}; cereri pe server: ${e.provider.status().map((x) => x.requests)}; stare: ${e.provider.status().map((x) => x.ok)}`); } finally { e.provider.destroy(); frozen.close(); healthy.close(); }
  });
  it("V11 o eroare trecatoare la Telegram nu pierde o alerta critica", async () => {
    let n = 0; const got: string[] = [], s = http(async (q, r) => { let d = ""; for await (const c of q) d += c; if (++n === 1) { r.statusCode = 502; return void r.end("{}"); } got.push(JSON.parse(d).text); r.end('{"ok":true}'); }); await new Promise<void>((f) => s.listen(0, "127.0.0.1", f));
    const bus = new Bus(); new Alerts(bus, { ok: false } as any, () => defaultSettings(), "1:T", "42", `http://127.0.0.1:${(s.address() as AddressInfo).port}`);
    bus.notify("SECURITY_ALERT", "critical", "Siguranța automată a oprit execuția"); for (let i = 0; i < 60 && !got.length; i++) await sleep(100); s.close(); s.closeAllConnections(); assert.equal(got.length, 1, `Telegram a raspuns o data cu 502; mesajul nu a mai fost trimis (${n} incercari)`);
  });
});
