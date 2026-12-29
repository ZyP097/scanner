// Publicarea contractelor pe Arbitrum One. Implicit NU trimite nimic.
//   npx hardhat run scripts/deploy.ts --network arbitrumRead                    verifica adresele si calculeaza costul
//   npx hardhat run scripts/deploy.ts --network fork                            repetitie completa pe o copie a retelei: publica, configureaza, verifica
//   CONFIRM_DEPLOY=PUBLICA npx hardhat run scripts/deploy.ts --network arbitrum publica pe bune
// Adresele oamenilor: ADMIN_ADDRESS (de preferat un multisig Safe), TREASURY_ADDRESS, EXECUTOR_ADDRESS, GUARDIAN_ADDRESS.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { network } from "hardhat";
import { arbitrum as net } from "./lib/config.js";
import { verifyAddresses } from "./lib/onchain.js";
import { configurationSteps, constructorArgs, CONTRACT_NAMES, deployContracts, type Deployment, readOwners, type Owners } from "./lib/system.js";

const { ethers, networkName } = await network.create(), rehearsal = networkName === "fork" || networkName === "localhost", confirmed = process.env.CONFIRM_DEPLOY === "PUBLICA", send = rehearsal || confirmed;
const file = process.env.DEPLOYMENT_FILE ?? `deployments/${rehearsal ? `local-${networkName}` : "arbitrum"}.json`, eth = (v: bigint) => `${Number(ethers.formatEther(v)).toFixed(8)} ETH`;
console.log(`Retea: ${net.name} (${networkName}). ${rehearsal ? "Repetitie: nimic nu ajunge pe reteaua reala." : confirmed ? "PUBLICARE PE BUNE." : "Verificare fara trimitere."}\n`);

// 1. adresele oficiale, confirmate chiar acum pe retea
if (networkName !== "localhost") {
  const checks = await verifyAddresses(ethers, net), bad = checks.filter((c) => !c.ok);
  if (bad.length) { for (const c of bad) console.error(`RAU ${c.group} ${c.name} ${c.address}: ${c.evidence}`); throw new Error("Adrese neconfirmate: nu public nimic"); }
  console.log(`1. Adrese: ${checks.length} din ${checks.length} confirmate pe retea.`);
}

// 2. cine este cine
let owners: Required<Owners>;
if (process.env.ADMIN_ADDRESS || (send && !rehearsal)) owners = readOwners(ethers);
else if (rehearsal) { const s = await ethers.getSigners(); owners = { admin: s[0].address, executor: s[1].address, guardian: s[2].address, treasury: s[3].address }; }
else { const probe = (k: number) => ethers.getAddress("0x" + String(k).repeat(40)); owners = { admin: probe(1), executor: probe(2), guardian: probe(3), treasury: probe(4) }; console.log("   ADMIN_ADDRESS lipseste: folosesc adrese de proba, numai ca sa pot estima costul."); }
const delay = net.limits.adminDelaySeconds, multisig = (await ethers.provider.getCode(owners.admin)).length > 2;
console.log(`2. Administrator ${owners.admin} (${multisig ? "contract, probabil multisig" : "portofel simplu; pentru bani reali foloseste un multisig Safe"}), schimbarea lui dureaza ${delay / 3600} h\n   Trezorerie ${owners.treasury}\n   Executor ${owners.executor}\n   Gardian ${owners.guardian}`);

// 3. costul, estimat de retea (pe Arbitrum include si partea platita catre Ethereum)
const args = constructorArgs(net, owners, delay), price = (await ethers.provider.getFeeData()).gasPrice ?? 0n; let gas = 0n;
for (const k of ["uniswapAdapter", "camelotAdapter", "arbitrage"] as const) { const tx = await (await ethers.getContractFactory(CONTRACT_NAMES[k])).getDeployTransaction(...(args[k] as [])); gas += await ethers.provider.estimateGas({ from: owners.admin, data: tx.data }); }
console.log(`3. Publicarea: ${gas} gas${rehearsal ? " (pretul real al gasului se vede cu --network arbitrumRead)" : ` x ${ethers.formatUnits(price, "gwei")} gwei = ${eth(gas * price)}`}, fara cei ${configurationSteps(ethers, net, { arbitrage: await ethers.getContractAt("ZyPArbitrage", owners.admin), uniswapAdapter: { target: owners.admin }, camelotAdapter: { target: owners.admin } }, owners).length} pasi de configurare.`);
if (!send) { console.log("\nNu am trimis nimic. Ca sa publici: CONFIRM_DEPLOY=PUBLICA ... --network arbitrum, dupa ce exista un audit extern."); process.exit(0); }

// 4. publicarea
if (!rehearsal && existsSync(file)) throw new Error(`${file} exista deja. Muta-l daca vrei cu adevarat o publicare noua.`);
const c = await deployContracts(ethers, net, owners, delay), block = await ethers.provider.getBlockNumber(), entry = (k: keyof typeof CONTRACT_NAMES) => ({ address: String(c[k].target), args: args[k], tx: c[k].deploymentTransaction()?.hash ?? "" });
const record: Deployment = { network: net.name, chainId: net.chainId, deployedAt: new Date().toISOString(), block, owners, adminDelaySeconds: delay, contracts: { arbitrage: entry("arbitrage"), uniswapAdapter: entry("uniswapAdapter"), camelotAdapter: entry("camelotAdapter") } };
mkdirSync("deployments", { recursive: true }); writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
for (const [k, v] of Object.entries(record.contracts)) console.log(`4. ${CONTRACT_NAMES[k as keyof typeof CONTRACT_NAMES]} la ${v.address}`);
if (!(await c.arbitrage.paused())) throw new Error("Contractul trebuia sa porneasca oprit");
console.log(`   Contractul este oprit, cum trebuie. Datele sunt in ${file}.`);

// 5. pe fork facem si configurarea, ca repetitia sa fie completa
if (networkName === "fork") {
  let used = 0n; for (const s of configurationSteps(ethers, net, c, owners)) { const r = await (await s.run()).wait(); used += r.gasUsed; if (!(await s.done())) throw new Error(`Pasul nu a avut efect: ${s.name}`); console.log(`5. ${s.name}: gata`); }
  console.log(`   Configurarea: ${used} gas de executie. Contractul a ramas ${(await c.arbitrage.paused()) ? "oprit" : "PORNIT"}.`);
} else console.log("5. Urmeaza: npx hardhat run scripts/configure.ts, apoi npx hardhat run scripts/verify.ts");
