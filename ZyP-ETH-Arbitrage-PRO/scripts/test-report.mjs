// npm run test:report
// Ruleaza toate testele contractelor si scrie reports/tests.json: ce a trecut si pentru ce cod exact.
// Lista de activare LIVE citeste acest fisier si il respinge daca contractul s-a schimbat intre timp.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256 } from "ethers";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SUITES = {
  unit: [["test", "mocha", "test/unit/ZyPArbitrage.test.ts"]],
  integration: [["test", "mocha", "test/integration/realDex.test.ts"]],
  security: [["test", "mocha", "test/security/reentrancy.test.ts"], ["test", "solidity"]],
  fork: [["test", "mocha", "test/fork/arbitrum.test.ts"]],
};
const run = (args) => new Promise((done) => {
  const p = spawn("npx", ["hardhat", ...args], { cwd: root, env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } }); let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; process.stdout.write(d); });
  p.on("close", (code) => done({ code, out: out.replace(/\x1b\[[0-9;]*m/g, "") }));
});
const last = (text, re) => { const all = [...text.matchAll(re)]; return all.length ? Number(all.at(-1)[1]) : 0; };

const suites = {}, skipFork = process.argv.includes("--fara-fork");
for (const [name, runs] of Object.entries(SUITES)) {
  if (name === "fork" && (skipFork || !process.env.ARBITRUM_FORK_RPC_URL)) { console.log("\nTestele pe fork nu au rulat: lipseste ARBITRUM_FORK_RPC_URL. LIVE ramane blocat."); continue; }
  const s = (suites[name] = { passed: 0, failed: 0 });
  for (const args of runs) {
    const { code, out } = await run(args), passed = last(out, /(\d+) passing/g), failed = last(out, /(\d+) failing/g);
    s.passed += passed; s.failed += code !== 0 && failed === 0 ? 1 : failed; // o rulare care se opreste cu eroare este o picare, chiar daca nu a numarat-o
  }
}
const contractHash = keccak256(JSON.parse(readFileSync(join(root, "artifacts/contracts/ZyPArbitrage.sol/ZyPArbitrage.json"), "utf8")).deployedBytecode);
mkdirSync(join(root, "reports"), { recursive: true });
writeFileSync(join(root, "reports/tests.json"), JSON.stringify({ contractHash, at: new Date().toISOString(), commit: process.env.GITHUB_SHA ?? null, suites }, null, 2) + "\n");
console.log(`\nreports/tests.json: ${Object.entries(suites).map(([k, s]) => `${k} ${s.passed} trecute${s.failed ? `, ${s.failed} picate` : ""}`).join(" | ")}`);
process.exit(Object.values(suites).some((s) => s.failed) ? 1 : 0);
