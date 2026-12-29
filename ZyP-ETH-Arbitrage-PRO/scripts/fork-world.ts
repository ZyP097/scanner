// ARBITRUM_FORK_RPC_URL=https://... npx hardhat run scripts/fork-world.ts
// Modul TEST pe o copie locala a retelei Arbitrum One: Aave, Uniswap, Camelot si Chainlink adevarate, cu starea de acum, dar cu
// bani de proba. Publica si configureaza contractele, le porneste si ramane deschis pana la Ctrl+C.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { network } from "hardhat";
import { arbitrum as net } from "./lib/config.js";
import { configurationSteps, deployContracts } from "./lib/system.js";

if (!process.env.ARBITRUM_FORK_RPC_URL) throw new Error("Lipseste ARBITRUM_FORK_RPC_URL: serverul RPC din care se copiaza reteaua");
const port = Number(process.env.LOCAL_RPC_PORT ?? 8545), out = resolve(process.env.LOCAL_WORLD_FILE ?? "deployments/local-fork-world.json");
const server = await network.createServer({ network: "fork", chainType: "generic" }, "127.0.0.1", port);
await server.listen();
const { ethers } = await network.create({ network: "localhost", chainType: "generic", override: { url: `http://127.0.0.1:${port}` } });
const [admin, executor, guardian, treasury] = await ethers.getSigners(), owners = { admin: admin.address, treasury: treasury.address, executor: executor.address, guardian: guardian.address };
// ArbSys exista numai in nodurile Arbitrum; pe copie ii tine locul un contract care intoarce numarul blocului local
const arbSys = await ethers.deployContract("MockArbSys"); await arbSys.waitForDeployment();
await ethers.provider.send("hardhat_setCode", ["0x0000000000000000000000000000000000000064", await ethers.provider.getCode(arbSys.target)]);
const c = await deployContracts(ethers, net, owners);
for (const s of configurationSteps(ethers, net, c, owners)) await (await s.run()).wait();
await (await c.arbitrage.unpause()).wait();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ rpc: `http://127.0.0.1:${port}`, contract: c.arbitrage.target, treasury: treasury.address, executor: executor.address, network: net }, null, 2));
console.log(`Motorul: EXECUTION_MODE=TEST TEST_RPC_URL=http://127.0.0.1:${port} CONTRACT_ADDRESS=${c.arbitrage.target} EXECUTOR_PRIVATE_KEY=<cheia de test nr. 1 din Hardhat> npm run dev -w backend`);
console.log(`READY ${out}`);
await server.afterClosed();
