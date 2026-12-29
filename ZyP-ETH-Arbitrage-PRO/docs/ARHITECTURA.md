# Arhitectura

```mermaid
flowchart LR
  subgraph R[Arbitrum One]
    A[Aave V3] --- U[Uniswap V3] --- C[Camelot V2, V3, V4] --- L[Chainlink]
    Z[Contractul ZyPArbitrage]
  end
  R -->|stare, la fiecare bloc| S[Scanner]
  S --> P[Motor de preț și profit]
  P --> AI[Analizator]
  AI --> K[Manager de risc]
  K -->|aprobat| E[Executor]
  E -->|numai în TEST și LIVE| Z
  S & P & AI & K & E --> DB[(PostgreSQL)]
  E --> RD[(Redis)]
  DB --> API[API și WebSocket]
  API --> D[ZyP Control Center]
```

## Drumul unei oportunități

1. **Citire.** Scannerul citește starea tuturor fondurilor într-un singur apel (Multicall3), la fiecare 400 ms sau la fiecare bloc, dacă există `WS_RPC_URL`.
2. **Căutare.** Compară toate traseele închise cu 2, 3 și 4 schimburi care pornesc din WETH sau USDC și calculează suma optimă cu o formulă exactă pentru prețul curent.
3. **Cotație exactă.** Formula doar propune. Pentru cele mai bune trei trasee, motorul rulează schimburile reale prin contractul nostru, cu `eth_call` pe starea rețelei, la șase mărimi diferite. Contractul nu trebuie publicat pentru asta: codul lui este împrumutat pe durata apelului (`contracts/lens/SimulationLens.sol`).
4. **Costuri.** Profit net = suma finală − împrumut − comision Aave − gas (inclusiv partea plătită către Ethereum) − oferta pentru ordine − partea serverului. Taxele DEX și impactul asupra prețului sunt deja în suma finală, fiindcă schimburile sunt reale.
5. **Analiză.** Modelul statistic spune ce șansă are diferența să mai existe după timpul de execuție, dacă are destule observații.
6. **Risc.** 22 de verificări și un scor de la 0 la 100. O singură verificare picată respinge oportunitatea.
7. **Decizie.** În SIMULATION drumul se oprește aici și rezultatul este notat ca simulare.
8. **Execuție** (TEST sau LIVE). Executorul citește deodată prețurile, gasul, soldul și bugetul, rulează prin contractul publicat exact cererea pe care o va semna, calculează oferta pentru ordine, notează tranzacția în baza de date, apoi o trimite. O oprire apăsată între timp sau o oportunitate prea veche opresc trimiterea și în ultima clipă.
9. **Confirmare.** Rezultatul vine din receipt, din evenimentul contractului și din soldul trezoreriei înainte și după bloc. Un singur server RPC nu este crezut pe cuvânt: un răspuns cu eroare se verifică după hash, iar un receipt contează numai dacă blocul lui există și la alt server.

## Cine trece primul

Din 23 septembrie 2026, Arbitrum One [ordonează tranzacțiile după prima oferită](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/pga) pe unitatea de gas, în runde de 125 ms; la prime egale contează ora sosirii. Cine nu oferă nimic trece după toți cei care oferă. De aceea:

- motorul oferă o parte din câștigul care rămâne peste profitul net minim, implicit jumătate, cel mult 2 $. Ambele se schimbă din Setări;
- oferta este scăzută din profitul estimat, deci și simularea o socotește;
- profitul minim cerut contractului acoperă gasul și oferta: dacă nu se atinge, tranzacția se anulează;
- oferta se plătește și la o tranzacție anulată, pe gasul consumat până acolo. Contractul verifică întâi dacă prețurile fondurilor sunt cele din simulare și se oprește înainte de împrumut: în testele cu fondurile originale, o încercare pierdută a costat 44.000 de gas în loc de 419.000;
- riscul cere ca încercarea să merite în medie, cu tot cu cele pierdute.

## Contractele

| Fișier | Rol |
| --- | --- |
| `ZyPArbitrage.sol` | Contractul principal: `execute()` este singura cale prin care se mișcă bani |
| `AaveFlashLoan.sol` | Împrumutul: acceptă numai Pool-ul Aave și numai împrumutul cerut de noi |
| `RiskManager.sol` | Limite pe token, volum zilnic, slippage, abatere față de Chainlink, starea sequencerului |
| `TokenRegistry.sol`, `RouterRegistry.sol` | Listele de tokenuri și adaptoare aprobate |
| `EmergencyController.sol`, `ZyPAccess.sol` | Oprire, retragere de urgență, roluri |
| `UniswapAdapter.sol`, `CamelotAdapter.sol` | Schimbul într-un singur fond, prin routerul oficial |
| `lens/SimulationLens.sol` | Doar pentru simulări, nu se publică niciodată |

Contractul este compus prin moștenire dintr-un singur bloc publicat: mai puține apeluri între contracte, mai puțin gas și o singură adresă de auditat. Nu există proxy (vezi [UPGRADE-POLICY.md](UPGRADE-POLICY.md)).

## Backendul

| Folder | Rol |
| --- | --- |
| `rpc/` | Mai multe servere RPC cu trecere automată de la unul la altul, citiri grupate, blocuri noi prin WebSocket |
| `scanner/`, `price-engine/` | Descoperirea fondurilor, starea lor, oracolul Chainlink, căutarea traseelor |
| `profit-engine/`, `gas-engine/` | Cotații exacte, simulare completă, costuri |
| `ai-analyzer/` | Regresie logistică pe diferențele observate, cu verificare pe date noi |
| `risk-manager/` | Verificările, scorul, siguranța automată |
| `executor/`, `mev-protection/` | Trimiterea, confirmarea, lista de activare LIVE, oferta pentru ordine, trimiterea directă la sequencer |
| `db/`, `cache/` | Istoric, buget zilnic, blocarea dublurilor |
| `api/`, `monitoring/` | API, WebSocket, metrici Prometheus, alerte |

## Moduri de lucru

| Mod | Rețea | Ce face |
| --- | --- | --- |
| SIMULATION | Arbitrum One | Citește piața reală, simulează totul, nu trimite nimic |
| TEST | O copie locală a rețelei | Trimite tranzacții cu bani de probă. Pornește numai pe un nod local Hardhat sau Anvil |
| LIVE | Arbitrum One | Bani reali, numai după toate verificările din [LANSARE.md](LANSARE.md) |

Modul TEST nu folosește o rețea publică de test: acolo nu există lichiditatea Aave, Uniswap și Camelot de care are nevoie arbitrajul. Copia locală pornește cu `npx hardhat run scripts/fork-world.ts`.

## Extinderea către alte rețele

Adresele, tokenurile și limitele stau într-un singur fișier, iar motorul citește ce fișier îi spui prin `NETWORK`. Pentru o rețea nouă: un fișier în `config/` cu adrese din documentația oficială, un adaptor pentru fiecare DEX nou, constanta de rețea din `ZyPArbitrage.sol` și o nouă trecere prin teste și audit. Contractul refuză intenționat orice rețea pentru care nu a fost scris.

## Decizii care pot surprinde

- **Fonduri aproape goale.** Un fond fără lichiditate în jurul prețului curent poate arăta diferențe uriașe pe hârtie. Traseele sunt ordonate după folosul în dolari, nu după procent, iar asemenea fonduri ajung la coada listei.
- **Diferențele mici rămân deschise mult timp**, fiindcă nu le vrea nimeni. De aceea analizatorul învață numai din cele care acoperă comisionul Aave și gasul; altfel ar supraestima mult șansele celor adevărate. [Pe rețea](PIATA.md), cele care acoperă gasul sunt luate aproape toate în cel mult un bloc.
- **Redis este obligatoriu pentru execuție.** Fără el nu putem garanta că aceeași oportunitate nu este trimisă de două ori, deci nu executăm.
- **Fără date nu înseamnă da.** În LIVE, o probabilitate necunoscută respinge oportunitatea, iar sub 20 de diferențe observate LIVE nici nu pornește. În simulare este doar notată. Ce se vede pe o rețea de probă nu intră în aceste date.
- **Contractul are aceeași amprentă pe orice calculator.** Codul este compilat fără amprenta metadatelor: altfel ea se schimba când se schimba un test, iar motorul din Docker refuza chiar contractul publicat.
