import { existsSync, readFileSync } from "node:fs";
import { keccak256 } from "ethers";
import { MIN_FOR_RATE } from "../ai-analyzer/analyzer.js";
import type { Env } from "../config/env.js";
import { loadArtifact, type NetworkConfig } from "../config/network.js";
import type { Settings } from "../config/settings.js";
import { human, percent, toNumber } from "../shared/util.js";
import type { ContractState } from "./contract.js";

export interface GateItem { id: string; label: string; ok: boolean; detail: string }
export const CONFIRMATION_PHRASE = "ACTIVEZ LIVE PE ARBITRUM ONE";

/** Raportul scris de "npm run test:report": ce teste au trecut si pentru ce cod exact. */
function testReport(): { ok: boolean; detail: string } {
  for (const p of ["../../reports/tests.json", "../../../reports/tests.json"]) {
    const u = new URL(p, import.meta.url);
    if (!existsSync(u)) continue;
    const r = JSON.parse(readFileSync(u, "utf8")), current = keccak256(loadArtifact("ZyPArbitrage").deployedBytecode);
    if (r.contractHash !== current) return { ok: false, detail: "testele au rulat pe altă versiune a contractului" };
    const failed = Object.entries<any>(r.suites).filter(([, s]) => s.failed > 0 || s.passed === 0).map(([k]) => k), missing = ["unit", "integration", "security", "fork"].filter((k) => !r.suites[k]);
    if (failed.length || missing.length) return { ok: false, detail: `teste picate sau lipsă: ${[...failed, ...missing].join(", ")}` };
    return { ok: true, detail: `${Object.values<any>(r.suites).reduce((a, s) => a + s.passed, 0)} teste trecute la ${r.at}` };
  }
  return { ok: false, detail: "lipsește reports/tests.json; rulează npm run test:report" };
}

export interface GateInput { env: Env; net: NetworkConfig; settings: Settings; contract: ContractState | null; wallet: { address: string; balanceWei: bigint } | null; addressChecks: { ok: boolean; name: string }[] | null; lastSimulation: { ok: boolean; at: number; detail: string } | null; localCopy: boolean; observations: number; databaseOk: boolean; cacheOk: boolean; blocked: string | null }

/** Lista completa ceruta inainte de LIVE. Fiecare punct este verificat, nu declarat. */
export function liveChecklist(g: GateInput): GateItem[] {
  const { env, contract: c, wallet, settings } = g, items: GateItem[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string) => items.push({ id, label, ok, detail });
  add("server", "Serverul permite LIVE", env.LIVE_TRADING_ALLOWED, env.LIVE_TRADING_ALLOWED ? "LIVE_TRADING_ALLOWED=true" : "LIVE_TRADING_ALLOWED este false");
  add("network", "Rețeaua este cea adevărată, nu o copie de probă", !g.localCopy, g.localCopy ? "serverul RPC este un nod local de dezvoltare; folosește modul TEST" : `${g.net.name}, chainId ${g.net.chainId}`);
  add("deployment", "Contract publicat și identic cu codul din proiect", !!c?.codeMatches, !c ? "CONTRACT_ADDRESS nu este configurat" : !c.hasCode ? "nu există cod la această adresă" : c.codeMatches ? c.address : "codul din rețea diferă de cel compilat");
  const audited = !!env.AUDIT_REPORT_URL && !!env.AUDIT_CODEHASH && !!c?.codehash && env.AUDIT_CODEHASH.toLowerCase() === c.codehash.toLowerCase();
  add("audit", "Audit extern pentru exact acest cod", audited, audited ? env.AUDIT_REPORT_URL! : !env.AUDIT_REPORT_URL ? "nu există raport de audit" : "codul publicat nu este cel auditat");
  const t = testReport(); add("tests", "Teste de integrare trecute", t.ok, t.detail);
  const bad = g.addressChecks?.filter((x) => !x.ok) ?? [];
  add("addresses", "Adresele Aave, Uniswap, Camelot și Chainlink confirmate pe rețea", !!g.addressChecks && !bad.length, !g.addressChecks ? "neverificate" : bad.length ? `neconfirmate: ${bad.map((b) => b.name).join(", ")}` : `${g.addressChecks.length} adrese confirmate`);
  add("wallet", "Portofelul botului este autorizat", !!wallet && !!c?.executorAuthorized, !wallet ? "lipsește cheia executorului pe server" : c?.executorAuthorized ? wallet.address : "portofelul nu are rolul de executor");
  const eth = wallet ? toNumber(wallet.balanceWei, 18) : 0;
  add("gas", "Portofelul are ETH pentru gas", eth >= 0.001, `${human(eth, 5)} ETH`);
  add("adapters", "Adaptoarele au codul din proiect și duc la routerele oficiale", !!c?.adapters.uniswap && !!c?.adapters.camelot, c ? `Uniswap ${c.adapters.uniswap ?? "lipseste"}, Camelot ${c.adapters.camelot ?? "lipseste"}` : "necunoscut");
  const limits = c ? Object.entries(c.limits) : [];
  add("limits", "Limite de risc configurate în contract", limits.length > 0 && limits.every(([, l]) => l.maxLoan > 0n && l.minProfit > 0n) && settings.maxSlippageBps <= (c?.maxSlippageBps ?? 0), limits.length ? `slippage cel mult ${percent(c?.maxSlippageBps ?? 0)} în contract și ${percent(settings.maxSlippageBps)} în motor, ${limits.length} tokenuri împrumutabile` : "neconfigurate");
  const goes = c?.profitRecipient, mine = env.TREASURY_ADDRESS;
  add("treasury", "Profitul merge la trezoreria ta", !!goes && !!mine && goes.toLowerCase() === mine.toLowerCase(), !mine ? "TREASURY_ADDRESS nu este configurat pe server" : goes ? `contractul trimite la ${goes}` : "necunoscut");
  add("unpaused", "Contractul este pornit de administrator", c?.paused === false, c?.paused === false ? "pornit" : "oprit sau necunoscut");
  const fresh = !!g.lastSimulation?.ok && Date.now() - g.lastSimulation.at < 300_000;
  add("simulation", "Simulare finală reușită prin contractul publicat", fresh, g.lastSimulation ? `${g.lastSimulation.detail}, acum ${Math.round((Date.now() - g.lastSimulation.at) / 1000)} s` : "nu s-a făcut");
  add("analyzer", "Analizatorul are destule observații de pe piață", g.observations >= MIN_FOR_RATE, `${g.observations} diferențe de preț peste costul gasului, observate; sub ${MIN_FOR_RATE} nu se poate estima șansa de execuție, deci LIVE nu ar executa nimic`);
  add("services", "Baza de date și Redis funcționează", g.databaseOk && g.cacheOk, `PostgreSQL ${g.databaseOk ? "da" : "nu"}, Redis ${g.cacheOk ? "da" : "nu"}`);
  add("breaker", "Nicio oprire activă", !g.blocked, g.blocked ?? "normal");
  return items;
}
