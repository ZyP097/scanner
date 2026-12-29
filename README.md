# Scanner și ZyP ETH Arbitrage PRO

Două proiecte de arbitraj. Niciunul nu promite profit și niciunul nu ține chei aici.

| | Ce este | Unde îl vezi |
| --- | --- | --- |
| **[ZyP ETH Arbitrage PRO](ZyP-ETH-Arbitrage-PRO/)** | Platforma pentru Arbitrum One: contracte, motor, analiză de risc, dashboard, server | [zyp097.github.io/scanner/pro](https://zyp097.github.io/scanner/pro/), cu datele ultimei simulări |
| **Scannerul** | Compară prețuri pe peste 20 de rețele, direct din browser. Doar simulare | [zyp097.github.io/scanner](https://zyp097.github.io/scanner/) |

## Scannerul

- `index.html`: pagina
- `engine.js`: găsește fondurile, calculează traseele și le simulează prin `eth_call`
- `nets.js`: rețelele urmărite
- `contracts/Sim.sol`, `sim.js`: codul simulării (nu este publicat pe nicio rețea)
- `agent.mjs`: agentul automat, rulat de GitHub Actions; rezultatele sunt pe ramura `data`

Oprirea agentului: **Actions > Agent > Disable workflow**.

## Ce rulează automat

| Flux | Ce face |
| --- | --- |
| ZyP PRO | Toate testele platformei, la fiecare schimbare a codului |
| ZyP PRO, simulare | Pornește motorul pe piața reală, de șase ori pe zi, în simulare; datele ajung pe ramura `pro-data` |
| Agent | Scannerul pe mai multe rețele, de două ori pe oră |

Folderul `pro/` conține dashboardul construit, varianta care doar citește. Sursa lui este în `ZyP-ETH-Arbitrage-PRO/frontend`.
