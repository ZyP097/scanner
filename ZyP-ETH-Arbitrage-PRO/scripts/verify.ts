// ARBISCAN_API_KEY=... npx hardhat run scripts/verify.ts --network arbitrumRead
// Publica pe Arbiscan codul sursa al contractelor, ca oricine sa vada exact ce ruleaza.
import { readFileSync } from "node:fs";
import hre from "hardhat";
import { verifyContract } from "@nomicfoundation/hardhat-verify/verify";
import { CONTRACT_NAMES, type Deployment } from "./lib/system.js";

const d: Deployment = JSON.parse(readFileSync(process.env.DEPLOYMENT_FILE ?? "deployments/arbitrum.json", "utf8")); let failed = 0;
for (const [k, v] of Object.entries(d.contracts)) {
  const name = CONTRACT_NAMES[k as keyof typeof CONTRACT_NAMES];
  try { await verifyContract({ address: v.address, constructorArgs: v.args, contract: `contracts/${name}.sol:${name}`, provider: "etherscan" }, hre); console.log(`${name}: cod publicat, ${v.address}`); } catch (e: any) { failed++; console.error(`${name}: ${e.message}`); }
}
process.exitCode = failed ? 1 : 0;
