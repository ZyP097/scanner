// npx hardhat run scripts/verify-addresses.ts --network fork
// Verifica pe Arbitrum fiecare adresa folosita si scrie dovezile in docs/ADRESE.md.
import { mkdirSync, writeFileSync } from "node:fs";
import { network } from "hardhat";
import { arbitrum } from "./lib/config.js";
import { verifyAddresses } from "./lib/onchain.js";

const { ethers } = await network.create();
const block = await ethers.provider.getBlock("latest"), checks = await verifyAddresses(ethers, arbitrum);
for (const c of checks) console.log(c.ok ? "OK  " : "RAU ", c.group, "|", c.name, c.address, "|", c.evidence);
const rows = checks.map((c) => `| ${c.group} | ${c.name} | [\`${c.address}\`](${arbitrum.explorer}/address/${c.address}) | ${c.ok ? "confirmat" : "**NECONFIRMAT**"} | ${c.evidence} |`);
mkdirSync(new URL("../docs/", import.meta.url), { recursive: true });
writeFileSync(new URL("../docs/ADRESE.md", import.meta.url), `# Adresele folosite pe Arbitrum One

Generat automat de \`scripts/verify-addresses.ts\` la blocul ${block!.number}, ${new Date(block!.timestamp * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC.
Fiecare adresă se găsește în documentația oficială a protocolului și este confirmată pe rețea: contractele se recunosc reciproc.
Tokenurile sunt cele din agenda oficială Aave; adresele de preț sunt cele de pe data.chain.link.

Surse oficiale: ${Object.entries(arbitrum.sources).map(([k, v]) => `[${k}](${v})`).join(", ")}.

| Protocol | Contract | Adresă | Stare | Dovada de pe rețea |
| --- | --- | --- | --- | --- |
${rows.join("\n")}
`);
const bad = checks.filter((c) => !c.ok);
if (bad.length) { console.error(`${bad.length} adrese neconfirmate`); process.exitCode = 1; } else console.log(`Toate cele ${checks.length} verificari au trecut.`);
