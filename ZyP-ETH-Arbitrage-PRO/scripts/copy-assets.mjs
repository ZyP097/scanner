// Dupa compilarea backendului: pune langa codul JavaScript tot ce citeste la rulare (migrari SQL, configurarea retelei,
// codul contractelor si raportul testelor), ca imaginea Docker sa nu mai aiba nevoie de Hardhat.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), dist = join(root, "backend/dist");
const copy = (from, to) => { const a = join(root, from), b = join(dist, to); mkdirSync(dirname(b), { recursive: true }); cpSync(a, b, { recursive: true }); console.log(`${from} -> backend/dist/${to}`); };

copy("backend/db/migrations", "backend/db/migrations");
copy("config/arbitrum.json", "config/arbitrum.json");
rmSync(join(dist, "contracts-artifacts"), { recursive: true, force: true });
for (const path of ["ZyPArbitrage.sol/ZyPArbitrage.json", "UniswapAdapter.sol/UniswapAdapter.json", "CamelotAdapter.sol/CamelotAdapter.json", "lens/SimulationLens.sol/SimulationLens.json"]) {
  if (!existsSync(join(root, "artifacts/contracts", path))) { console.error(`Lipseste artifacts/contracts/${path}. Ruleaza intai "npm run build" in radacina proiectului.`); process.exit(1); }
  copy(`artifacts/contracts/${path}`, `contracts-artifacts/${path}`);
}
if (existsSync(join(root, "reports/tests.json"))) copy("reports/tests.json", "reports/tests.json"); else console.warn("Fara reports/tests.json: verificarea testelor va ramane rosie in lista de activare LIVE (npm run test:report).");
