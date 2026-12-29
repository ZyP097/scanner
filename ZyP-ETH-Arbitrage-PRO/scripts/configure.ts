// Configurarea contractelor publicate. Implicit doar arata ce lipseste.
//   npx hardhat run scripts/configure.ts --network arbitrumRead                       arata pasii ramasi si scrie fisierul pentru multisig
//   CONFIRM_CONFIGURE=CONFIGUREAZA npx hardhat run scripts/configure.ts --network arbitrum   trimite pasii, daca portofelul este administrator
// Nu porneste contractul: unpause() este o decizie separata, luata de administrator dupa audit (docs/LANSARE.md).
import { readFileSync, writeFileSync } from "node:fs";
import { network } from "hardhat";
import { arbitrum as net } from "./lib/config.js";
import { attach, configurationSteps, type Deployment, safeBatch } from "./lib/system.js";

const { ethers, networkName } = await network.create(), file = process.env.DEPLOYMENT_FILE ?? "deployments/arbitrum.json", d: Deployment = JSON.parse(readFileSync(file, "utf8"));
if (d.chainId !== net.chainId) throw new Error("Fisierul de publicare este pentru alta retea");
const c = await attach(ethers, d), left: ReturnType<typeof configurationSteps> = [];
if ((await ethers.provider.getCode(d.contracts.arbitrage.address)).length <= 2) throw new Error("Nu exista contract la adresa din fisier");
for (const s of configurationSteps(ethers, net, c, d.owners)) { const ok = await s.done().catch(() => false); console.log(`${ok ? "facut " : "lipsa "} ${s.name}`); if (!ok) left.push(s); }
console.log(`\nContractul este ${(await c.arbitrage.paused()) ? "oprit" : "PORNIT"}. Pasi ramasi: ${left.length}.`);
if (left.length) {
  const batch = file.replace(/\.json$/, "-safe.json"); writeFileSync(batch, JSON.stringify(safeBatch(net.chainId, "ZyP ETH Arbitrage PRO: configurare", left), null, 2) + "\n");
  console.log(`Pentru un administrator multisig: incarca ${batch} in Safe > Transaction Builder.`);
  if (process.env.CONFIRM_CONFIGURE === "CONFIGUREAZA") {
    const [signer] = await ethers.getSigners(); if (!signer || !(await c.arbitrage.hasRole(await c.arbitrage.DEFAULT_ADMIN_ROLE(), signer.address))) throw new Error("Portofelul care semneaza nu este administrator. Foloseste fisierul pentru multisig.");
    for (const s of left) { const r = await (await s.run()).wait(); if (r.status !== 1 || !(await s.done())) throw new Error(`Pasul nu a avut efect: ${s.name}`); console.log(`facut  ${s.name} (${r.hash})`); }
    console.log("Configurare terminata. Contractul ramane oprit.");
  } else console.log(`Nu am trimis nimic${networkName === "arbitrumRead" ? "" : "; adauga CONFIRM_CONFIGURE=CONFIGUREAZA"}.`);
}
