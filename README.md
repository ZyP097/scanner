# Scanner arbitraj

Compara preturi pe Base, Arbitrum, Optimism si Ethereum si simuleaza schimbul complet. Doar simulare: nu are chei si nu trimite tranzactii.

https://zyp097.github.io/scanner/

- `engine.js`: citeste fondurile, calculeaza traseele si le simuleaza prin `eth_call`
- `contracts/Sim.sol`, `sim.js`: codul simularii (nu este publicat pe nicio retea)
- `agent.mjs`: agentul automat, rulat de GitHub Actions; rezultatele sunt pe ramura `data`

Oprirea agentului: Actions > Agent > Disable workflow.
