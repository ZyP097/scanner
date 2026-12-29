import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatChaiMatchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import hardhatKeystore from "@nomicfoundation/hardhat-keystore";
import hardhatMocha from "@nomicfoundation/hardhat-mocha";
import hardhatNetworkHelpers from "@nomicfoundation/hardhat-network-helpers";
import hardhatVerify from "@nomicfoundation/hardhat-verify";
import { configVariable, defineConfig } from "hardhat/config";

// SOLC_PATH: compilator local, pentru masini fara acces la binaries.soliditylang.org. Versiunea este verificata oricum.
const solcPath = process.env.SOLC_PATH;
const compiler = (settings: object) => ({ version: "0.8.24", ...(solcPath ? { path: solcPath } : {}), settings });
// Fara amprenta metadatelor in cod: ea se schimba si cand se schimba un test sau un pachet, iar motorul ar refuza pe server exact contractul publicat.
const optimized = { optimizer: { enabled: true, runs: 2_000 }, evmVersion: "cancun", metadata: { bytecodeHash: "none" } };

export default defineConfig({
  plugins: [hardhatEthers, hardhatChaiMatchers, hardhatKeystore, hardhatMocha, hardhatNetworkHelpers, hardhatVerify],
  solidity: {
    profiles: {
      default: compiler(optimized),
      production: compiler(optimized), // aceleasi setari: ce testam este exact ce se publica
    },
  },
  paths: { sources: "./contracts", tests: { mocha: "./test", solidity: "./test" } },
  // Arbitrum One: executam cu regulile Cancun, pe care reteaua le are din ArbOS 20
  chainDescriptors: {
    42161: {
      name: "Arbitrum One",
      chainType: "generic",
      hardforkHistory: { cancun: { blockNumber: 0 } },
      blockExplorers: { etherscan: { name: "Arbiscan", url: "https://arbiscan.io", apiUrl: "https://api.etherscan.io/v2/api" } },
    },
  },
  networks: {
    // retea locala cu chain ID-ul Arbitrum, fiindca acest contract refuza orice alta retea
    // limita de marime este cea reala; la masurarea acoperirii codul instrumentat este mai mare, deci acolo se ridica (npm run coverage)
    local: { type: "edr-simulated", chainType: "generic", chainId: 42161, hardfork: "cancun", allowUnlimitedContractSize: process.env.COVERAGE === "1" },
    // nodul local pornit de scripts/local-world.ts sau de "hardhat node"
    localhost: { type: "http", chainType: "generic", chainId: 42161, url: process.env.LOCAL_RPC_URL ?? "http://127.0.0.1:8545" },
    lens: { type: "edr-simulated", chainType: "generic", chainId: 42161, hardfork: "cancun", allowUnlimitedContractSize: true },
    ...(process.env.ARBITRUM_FORK_RPC_URL
      ? {
          fork: {
            type: "edr-simulated" as const,
            chainType: "generic" as const,
            chainId: 42161,
            hardfork: "cancun",
            allowUnlimitedContractSize: true,
            forking: {
              url: process.env.ARBITRUM_FORK_RPC_URL,
              ...(process.env.ARBITRUM_FORK_BLOCK ? { blockNumber: Number(process.env.ARBITRUM_FORK_BLOCK) } : {}),
            },
          },
        }
      : {}),
    // doar citire: verificari si estimari de cost, fara nicio cheie
    arbitrumRead: { type: "http", chainType: "generic", chainId: 42161, url: process.env.ARBITRUM_RPC_URL ?? "https://arb1.arbitrum.io/rpc" },
    // publicare: cheia vine din mediu sau, mai bine, din seiful criptat ("npx hardhat keystore set DEPLOYER_PRIVATE_KEY")
    arbitrum: {
      type: "http",
      chainType: "generic",
      chainId: 42161,
      url: configVariable("ARBITRUM_RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
  test: {
    solidity: {
      fuzz: { runs: 1_000, seed: "0x5a7950" },
      invariant: { runs: 64, depth: 64, failOnRevert: false },
    },
  },
  verify: { etherscan: { apiKey: configVariable("ARBISCAN_API_KEY") } },
});
