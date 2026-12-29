// Cap-coada, pe o retea locala cu fondurile originale: motorul gaseste singur diferenta, trimite tranzactia si verifica soldul.
// Are nevoie de PostgreSQL si Redis: TEST_DATABASE_URL si TEST_REDIS_URL. Fara ele testul pica, nu se sare peste el.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Contract, type JsonRpcProvider, parseEther, parseUnits } from "ethers";
import WebSocket from "ws";
import { createServer } from "../api/server.js";
import { Cache } from "../cache/redis.js";
import { loadEnv } from "../config/env.js";
import { loadNetwork } from "../config/network.js";
import { Database } from "../db/database.js";
import { Engine } from "../engine.js";
import { Alerts } from "../monitoring/alerts.js";
import { sleep } from "../shared/util.js";
import { ADMIN, type Chain, emptyDatabase, erc20 as token, EXECUTOR, startChain, trade as sell, until, type World } from "./support.js";

const DB = process.env.TEST_DATABASE_URL, REDIS = process.env.TEST_REDIS_URL, PORT = Number(process.env.TEST_RPC_PORT ?? 18545);
let chain: Chain, world: World, rpc: JsonRpcProvider, db: Database, cache: Cache, engine: Engine, api: Awaited<ReturnType<typeof createServer>>, trader: any;

const erc20 = (a: string, by: any = rpc) => token(a, by), T = () => world.network.tokens, trade = (tokenIn: string, tokenOut: string, amount: bigint) => sell(chain, trader, tokenIn, tokenOut, amount);
const newEngine = async () => { const env = loadEnv({ EXECUTION_MODE: "TEST", TEST_RPC_URL: world.rpc, DATABASE_URL: DB, REDIS_URL: REDIS, CONTRACT_ADDRESS: world.contract, EXECUTOR_PRIVATE_KEY: EXECUTOR, ADMIN_TOKEN: ADMIN, SCAN_INTERVAL_MS: "150" }); return new Engine(env, loadNetwork("local", chain.file.replace(".json", ".network.json")), db, cache); };
/** Asteapta pana cand motorul nu mai are nimic de trimis: o diferenta mare se inchide uneori din doua tranzactii. */
const quiet = async () => { for (let last = -1, n = (await transactions()).length; n !== last; n = (await transactions()).length) { last = n; await sleep(1_200); } };
const transactions = () => db.transactions(50), get = async (url: string) => (await api.inject({ url })).json();

describe("Motorul cap-coada", { timeout: 240_000 }, () => {
  before(async () => {
    assert.ok(DB && REDIS, "seteaza TEST_DATABASE_URL si TEST_REDIS_URL");
    await emptyDatabase(DB); chain = await startChain("scripts/local-world.ts", PORT); ({ world, rpc } = chain); trader = await rpc.getSigner(6);
    db = new Database(DB); assert.deepEqual(await db.migrate(), ["001_init.sql", "002_licitatie_si_probe.sql", "003_diferente_peste_gas.sql"]); assert.deepEqual(await db.migrate(), []); cache = new Cache(REDIS); assert.ok(await cache.connect()); await cache.client.flushdb();
    engine = await newEngine(); api = await createServer(engine, new Alerts(engine.bus, db, () => engine.settings)); await engine.start(); await engine.updateSettings({ minNetProfitUsd: 0.5, maxRiskScore: 90, minExecutionProbability: 0 }, "test");
  });
  after(async () => { await engine?.stop(); await api?.close(); await cache?.close(); await db?.close(); chain?.stop(); });

  it("piata echilibrata: urmareste fondurile, nu trimite nimic", async () => {
    await until("scanari", () => engine.scans > 5 && engine.marketRows().length > 0); assert.equal(engine.mode, "TEST"); assert.equal(engine.pools.length, 5); assert.equal((await transactions()).length, 0);
    const rows = engine.marketRows(); assert.ok(rows.every((r) => r.exact && r.netProfitUsd < 0 && r.status === "SUB COST"), JSON.stringify(rows[0]));
  });

  it("un trader muta pretul: motorul gaseste diferenta, executa si verifica soldul", async () => {
    const before = await erc20(T().WETH.address).balanceOf(world.treasury), usdcBefore = await erc20(T().USDC.address).balanceOf(world.treasury);
    await trade(T().WETH.address, T().USDC.address, parseEther("2.5")); // ~1% mai ieftin pe Camelot
    const tx = await until("tranzactia", async () => (await transactions()).find((t) => t.status === "SUCCESS"));
    assert.equal(tx.mode, "TEST"); assert.equal(tx.balance_verified, true); assert.ok(tx.net_profit_usd >= 0.5);
    const gained = tx.asset === "WETH" ? (await erc20(T().WETH.address).balanceOf(world.treasury)) - before : (await erc20(T().USDC.address).balanceOf(world.treasury)) - usdcBefore; assert.ok(gained >= BigInt(tx.profit));
    const r = await rpc.getTransactionReceipt(tx.hash); assert.equal(r!.status, 1); assert.equal(BigInt(tx.gas_used), r!.gasUsed);
    const [o] = (await db.opportunities(50)).filter((x) => x.id === tx.opportunity_id); assert.equal(o.status, "CONFIRMED"); assert.ok(o.timeline.length >= 9 && o.timeline.every((s: any) => s.ok)); assert.ok(o.ai && o.ai.method);
    assert.ok(Math.abs(o.net_profit_usd - tx.net_profit_usd) / tx.net_profit_usd < 0.2, `estimat ${o.net_profit_usd}, realizat ${tx.net_profit_usd}`); // estimarea este aproape de realitate
    const events = (await db.events(50)).map((e) => e.type); for (const t of ["TRADE_EXECUTED", "FLASH_LOAN_REPAID", "BOT_STARTED"]) assert.ok(events.includes(t), t);
  });

  it("dupa arbitraj nu mai exista o alta tranzactie pentru aceeasi oportunitate", async () => {
    await sleep(2_500); const t = await transactions(); assert.equal(new Set(t.map((x) => x.opportunity_id)).size, t.length); const s = await engine.executor.refreshContract(); assert.equal(s!.codeMatches, true); const id = t[0].opportunity_id; assert.equal(await cache.claim(id), false);
  });

  it("profitul din TEST nu apare niciodata ca profit realizat", async () => { const a = await get("/api/analytics"); assert.equal(a.live.realizedProfitUsd, 0); assert.equal(a.live.successful, 0); assert.ok(a.test.successful >= 1); assert.equal(a.live.successRate, null); });

  it("API: citire libera, administrare numai cu token", async () => {
    const o = await get("/api/overview"); assert.equal(o.mode, "TEST"); assert.equal(o.status.scanner, "ONLINE"); assert.equal(o.status.live, "DEZACTIVAT"); assert.ok(!JSON.stringify([o, await get("/api/settings"), await get("/api/live/checklist")]).toLowerCase().includes(EXECUTOR.slice(2)));
    for (const h of [{}, { authorization: "Bearer gresit" }]) assert.equal((await api.inject({ method: "POST", url: "/api/emergency-stop", headers: h })).statusCode, 401); assert.equal(engine.breaker.emergencyStop, false);
    const auth = { authorization: `Bearer ${ADMIN}` }; assert.equal((await api.inject({ method: "PUT", url: "/api/settings", headers: auth, payload: { maxLoanUsd: 1e9 } })).statusCode, 400); assert.equal((await api.inject({ method: "PUT", url: "/api/settings", headers: auth, payload: { minNetProfitUsd: 0.6 } })).statusCode, 200); assert.equal(engine.settings.minNetProfitUsd, 0.6);
    assert.equal((await api.inject({ url: "/api/security-logs", headers: { "x-admin-token": ADMIN } })).statusCode, 200); assert.equal((await api.inject({ url: "/api/security-logs", headers: { "x-admin-token": "gresit" } })).statusCode, 401);
    assert.equal((await api.inject({ url: "/api/security-logs" })).statusCode, 401); const logs = (await api.inject({ url: "/api/security-logs", headers: auth })).json(); assert.ok(logs.some((l: any) => !l.ok && l.action.includes("emergency-stop"))); assert.match((await api.inject({ url: "/metrics" })).body, /zyp_scans_total \d+/);
  });

  it("WebSocket: dashboardul de la aceeasi adresa primeste starea; o pagina straina este refuzata", async () => {
    const address = await api.listen({ host: "127.0.0.1", port: 0 }), open = (origin: string) => new WebSocket(address.replace("http", "ws") + "/ws", { origin, headers: { host: "zyp.exemplu.ro" } }), good = open("https://zyp.exemplu.ro");
    const frame = await new Promise<any>((ok) => good.on("message", (m: Buffer) => ok(JSON.parse(m.toString())))); assert.equal(frame.type, "state"); assert.equal(frame.overview.mode, "TEST"); assert.ok(frame.market.length > 0); good.terminate();
    const bad = open("https://alt-site.ro"), code = await new Promise((ok) => bad.on("close", ok)); assert.equal(code, 1008);
  });

  it("evenimentele ajung si la alte servicii, prin Redis", async () => {
    const sub = cache.client.duplicate(); await sub.connect(); await sub.subscribe("zyp:events"); const got = new Promise<any>((ok) => sub.on("message", (_c, m) => ok(JSON.parse(m))));
    engine.bus.notify("RPC_ERROR", "warning", "eveniment de proba"); const e = await got; assert.equal(e.type, "RPC_ERROR"); assert.equal(e.message, "eveniment de proba"); sub.disconnect();
  });

  it("LIVE este refuzat, chiar cu token si fraza corecta, cat timp lipsesc verificarile", async () => {
    const auth = { authorization: `Bearer ${ADMIN}` }, r = await api.inject({ method: "POST", url: "/api/live/activate", headers: auth, payload: { phrase: "ACTIVEZ LIVE PE ARBITRUM ONE" } }); assert.equal(r.statusCode, 409); assert.equal(engine.mode, "TEST");
    const items = r.json().items as any[]; for (const id of ["server", "audit"]) assert.equal(items.find((i) => i.id === id).ok, false, id); for (const id of ["deployment", "wallet", "adapters", "limits", "unpaused", "addresses", "services"]) assert.equal(items.find((i) => i.id === id).ok, true, `${id}: ${items.find((i) => i.id === id).detail}`);
    assert.equal(items.find((i) => i.id === "simulation").ok, true, items.find((i) => i.id === "simulation").detail);
  });

  it("oprirea de urgenta blocheaza executia, dar scanarea continua", async () => {
    await quiet(); const auth = { authorization: `Bearer ${ADMIN}` }, count = (await transactions()).length; await api.inject({ method: "POST", url: "/api/emergency-stop", headers: auth }); const scans = engine.scans;
    await trade(T().USDC.address, T().WETH.address, parseUnits("7000", 6)); await until("oportunitate respinsa", async () => (await db.opportunities(5)).find((o) => o.status === "REJECTED" && o.risk.checks.some((x: any) => x.id === "emergency" && !x.ok))); assert.equal((await transactions()).length, count); assert.ok(engine.scans > scans);
    assert.equal((await db.getSetting<any>("breaker")).emergencyStop, true); await api.inject({ method: "POST", url: "/api/resume", headers: auth }); await until("executia reia", async () => (await transactions()).filter((t) => t.status === "SUCCESS").length > count); // diferenta era inca acolo
  });

  it("contract oprit de gardian: nu se trimite nimic", async () => {
    const guardian = await rpc.getSigner(2), admin = await rpc.getSigner(0), z = (by: any) => new Contract(world.contract, ["function pause()", "function unpause()"], by) as any; await quiet(); const count = (await transactions()).length; await (await z(guardian).pause()).wait();
    try { await trade(T().WETH.address, T().USDC.address, parseEther("3")); await until("respinsa de starea contractului", async () => (await db.opportunities(10)).find((o) => o.timeline.some((s: any) => /contract oprit|EnforcedPause/.test(s.detail)))); assert.equal((await transactions()).length, count); } finally { await (await z(admin).unpause()).wait(); }
    await until("dupa repornire executa", async () => (await transactions()).filter((t) => t.status === "SUCCESS").length > count);
  });

  it("alt bot ia ocazia inaintea noastra: tranzactia se anuleaza si se pierde doar gasul", async () => {
    const auth = { authorization: `Bearer ${ADMIN}` }; await quiet(); const t0 = (await transactions()).length, treasury = await erc20(T().WETH.address).balanceOf(world.treasury), usdc = await erc20(T().USDC.address).balanceOf(world.treasury);
    await api.inject({ method: "POST", url: "/api/emergency-stop", headers: auth }); await trade(T().WETH.address, T().USDC.address, parseEther("2.5"));
    const router = world.network.camelot.v3.router, amount = parseUnits("3900", 6); await (await erc20(T().USDC.address, trader).mint(trader.address, amount)).wait(); await (await erc20(T().USDC.address, trader).approve(router, amount)).wait();
    await rpc.send("evm_setAutomine", [false]); await api.inject({ method: "POST", url: "/api/resume", headers: auth });
    try {
      await until("tranzactia noastra este trimisa", async () => (await transactions()).length > t0);
      await (new Contract(router, ["function exactInputSingle((address,address,address,uint256,uint256,uint256,uint160)) returns (uint256)"], trader) as any).exactInputSingle([T().USDC.address, T().WETH.address, trader.address, 2n ** 40n, amount, 0n, 0n], { maxPriorityFeePerGas: 5_000_000_000n, maxFeePerGas: 20_000_000_000n, gasLimit: 1_000_000 });
      await rpc.send("evm_mine", []);
    } finally { await rpc.send("evm_setAutomine", [true]); }
    const tx = await until("tranzactia anulata", async () => (await transactions()).find((t) => t.status === "REVERTED")); assert.ok(tx.net_profit_usd < 0 && Math.abs(tx.net_profit_usd + tx.gas_usd) < 1e-12); assert.ok(tx.gas_usd < engine.settings.maxPriorityFeeUsd + 0.1, `gas ${tx.gas_usd}`); console.log(`      incercarea pierduta a costat ${tx.gas_usd.toFixed(2)} $ (${tx.gas_used} gas), oprita inainte de imprumut`); assert.ok(BigInt(tx.gas_used) < 150_000n, `${tx.gas_used} gas`);
    assert.equal(await erc20(T().WETH.address).balanceOf(world.treasury), treasury); assert.equal(await erc20(T().USDC.address).balanceOf(world.treasury), usdc); assert.equal(engine.breaker.failedInARow, 1); assert.ok((await db.events(20)).some((e) => e.type === "TRADE_FAILED" && e.data.hash === tx.hash));
  });

  it("licitatia pentru ordine: oferta noastra trece inaintea unui bot care a trimis primul, dar a oferit mai putin", async () => {
    const auth = { authorization: `Bearer ${ADMIN}` }, wins = async () => (await transactions()).filter((t) => t.status === "SUCCESS").length; await quiet(); const before = await wins(), sent = (await transactions()).length;
    await api.inject({ method: "POST", url: "/api/emergency-stop", headers: auth }); await trade(T().WETH.address, T().USDC.address, parseEther("2.5"));
    const router = world.network.camelot.v3.router, amount = parseUnits("3900", 6); await (await erc20(T().USDC.address, trader).mint(trader.address, amount)).wait(); await (await erc20(T().USDC.address, trader).approve(router, amount)).wait();
    await rpc.send("evm_setAutomine", [false]); let rival: any;
    try {
      rival = await (new Contract(router, ["function exactInputSingle((address,address,address,uint256,uint256,uint256,uint160)) returns (uint256)"], trader) as any).exactInputSingle([T().USDC.address, T().WETH.address, trader.address, 2n ** 40n, amount, 0n, 0n], { maxPriorityFeePerGas: 1_000_000n, maxFeePerGas: 20_000_000_000n, gasLimit: 1_000_000 });
      await api.inject({ method: "POST", url: "/api/resume", headers: auth }); await until("tranzactia noastra este trimisa", async () => (await transactions()).length > sent); await rpc.send("evm_mine", []);
    } finally { await rpc.send("evm_setAutomine", [true]); }
    await until("confirmata", async () => (await wins()) > before); const [t] = await transactions(), [ours, theirs] = await Promise.all([t.hash, rival.hash].map((h) => rpc.getTransactionReceipt(h))), block = await rpc.getBlock(ours!.blockNumber);
    assert.equal(ours!.blockNumber, theirs!.blockNumber); assert.ok(ours!.index < theirs!.index, `${ours!.index} si ${theirs!.index}`); const tip = ours!.gasPrice - block!.baseFeePerGas!; assert.ok(tip > 1_000_000n);
    const [o] = (await db.opportunities(50)).filter((x) => x.id === t.opportunity_id), paid = Number(tip * ours!.gasUsed) / 1e18 * engine.oracle.eth!; assert.ok(o.costs.priorityFeeUsd > 0 && paid <= engine.settings.maxPriorityFeeUsd + 1e-6 && Math.abs(t.priority_fee_usd - paid) < 1e-6);
    const spent = await db.today("TEST"), all = await transactions(); assert.ok(Math.abs(spent.gasUsd - all.reduce((v, x) => v + (x.gas_usd ?? 0) - (x.status === "SUCCESS" ? x.priority_fee_usd : 0), 0)) < 1e-9); // oferta castigatoare nu consuma bugetul zilnic assert.ok(t.net_profit_usd >= engine.settings.minNetProfitUsd);
  });

  it("un raspuns cu eroare la trimitere nu este crezut pe cuvant: hotaraste receipt-ul", async () => {
    const p = engine.provider as any, send = p.send, wins = async () => (await transactions()).filter((t) => t.status === "SUCCESS").length, before = await wins(); let failed = 0;
    p.send = async function (m: string, a: unknown[]) { const r = await send.call(this, m, a); if (m === "eth_sendRawTransaction") { failed++; throw new Error("timeout"); } return r; };
    try { await trade(T().WETH.address, T().USDC.address, parseEther("3")); await until("confirmata desi serverul a raspuns cu eroare", async () => (await wins()) > before); } finally { p.send = send; }
    assert.ok(failed >= 1); assert.equal((await transactions()).filter((t) => t.status === "PENDING").length, 0); const [t] = await transactions(), [o] = (await db.opportunities(50)).filter((x) => x.id === t.opportunity_id); assert.equal(t.balance_verified, true); assert.equal(o.status, "CONFIRMED"); assert.ok(o.timeline.some((s: any) => !s.ok && /timeout/.test(s.detail)));
  });

  it("dupa repornire pastreaza istoricul, setarile si datele analizatorului", async () => {
    const seen = engine.analyzer.closed.length; await until("diferente inregistrate", () => engine.analyzer.closed.length > 0 || seen > 0, 15_000); await engine.stop(); await sleep(300); const next = await newEngine(); await next.start(); assert.equal(next.settings.minNetProfitUsd, 0.6); assert.ok(next.analyzer.closed.length > 0); engine = next; assert.ok((await transactions()).length >= 3);
  });

  it("fara Redis nu se executa nimic: nu putem garanta ca nu dublam", async () => { const c = new Cache("redis://127.0.0.1:1"); assert.equal(await c.connect(), false); assert.equal(await c.claim("0x1"), false); c.client.disconnect(); });
});
