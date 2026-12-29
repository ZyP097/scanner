# Testele

235 de teste automate, plus verificări ale serverului complet. Rulează la fiecare schimbare a codului, în GitHub Actions (fluxul **ZyP PRO**).

| Suită | Teste | Ce folosește |
| --- | --- | --- |
| `test/unit/` | 64 | Contracte de probă care se pot purta rău la comandă |
| `test/integration/` | 5 | Codul original Uniswap V3 și Algebra (Camelot V3), pe o rețea locală |
| `test/security/` | 15 | Un token care atacă din interior, fuzz cu 1.000 de rulări, 5 invarianți |
| `test/fork/` | 7 | O copie a rețelei Arbitrum One, cu starea de acum |
| `backend/test/unit.test.ts` | 69 | Logica motorului, servere RPC false, Telegram fals |
| `backend/test/integration.test.ts` | 15 | Motorul întreg pe o rețea locală, cu PostgreSQL și Redis adevărate |
| `backend/test/live.test.ts` | 9 | Repetiția modului LIVE pe o rețea locală, cu bani de probă |
| `backend/test/verificare.*.test.ts` | 40 | Probele unei verificări adverse: fiecare a picat înainte de reparație |
| `backend/test/fork/engine.test.ts` | 11 | Modul TEST și repetiția LIVE pe o copie a rețelei Arbitrum One |

În plus, `scripts/smoke.sh` verifică serverul pornit cu Docker, inclusiv lista de activare LIVE și refacerea dintr-o copie de siguranță.

## Ce s-a cerut și unde se verifică

| Cerință | Test |
| --- | --- |
| Flash loan reușit | „imprumuta, face doua schimburi, ramboursa si trimite profitul la trezorerie”; la fel pe fork, cu Aave adevărat |
| Flash loan eșuat | „pool fara lichiditate: totul se anuleaza”, „pool care nu apeleaza callback-ul” |
| Rambursare incorectă | „pool-ul ia mai putin…”, „pool-ul nu poate lua mai mult decat suma plus comisionul”, invariantul `AaveIsAlwaysRepaid` |
| Profit insuficient | „respinge daca profitul este sub pragul cerut, chiar si cu 1 wei” |
| Slippage excesiv | „minimul declarat nu poate fi mai departe de 0,5% de cotatie”, `testFuzz_SlippageBound` |
| Router neaprobat | „respinge un adaptor neaprobat”, „aprobarea cere confirmarea exacta a routerelor” |
| Token neaprobat | „respinge un token neaprobat, oriunde in traseu” |
| Execuție neautorizată | „doar executorul poate cere un arbitraj; nici macar administratorul”, `testFuzz_OnlyExecutor` |
| Reintrare | `test/security/reentrancy.test.ts` |
| Termen expirat | „respinge o cerere expirata”, „respinge un termen mai lung de 10 minute” |
| Lichiditate mică | „un fond mic, cu impact mare asupra pretului, este respins de verificarea cu oracolul” |
| Preț manipulat | „un fond mutat cu 5% fata de Chainlink este respins, chiar daca pare foarte profitabil” |
| Server RPC căzut | Suita „RPC Failure” din motor: trecerea la alt server, așteptare, eroare clară |
| Oprire de urgență | „gardianul opreste, dar numai administratorul reporneste”; în motor și pe fork |
| Retragere de urgență | „numai administratorul si numai cu sistemul oprit” |
| Execuție dublă | „aceeasi oportunitate nu se poate executa de doua ori”; în motor, blocarea prin Redis |
| Evidență greșită a profitului | „un sold existent in contract nu este numarat drept profit…”, invariantul `ProfitMatchesTreasury` |
| Alt bot ajunge primul | „alt bot ia ocazia inaintea noastra…”, „daca alt bot a luat diferenta, protectia opreste tranzactia inainte de imprumut…” |
| Ordinea se licitează | „licitatia pentru ordine: oferta noastra trece inaintea unui bot care a trimis primul, dar a oferit mai putin” |
| Răspuns fals de eroare la trimitere | „un raspuns cu eroare la trimitere nu este crezut pe cuvant: hotaraste receipt-ul” |
| Server RPC care minte sau rămâne în urmă | probele E07, E20, V08 și V10 |
| LIVE pornește numai când trebuie | `live-rehearsal.ts` și probele E01, E02, E03, E12, E13, E15 |
| LIVE se oprește când trebuie | `live-rehearsal.ts` și probele E05, E06, E16 |

## Cum le rulezi

```bash
npm test                                    # contractele, 84 de teste
npm run test:fork                           # cere ARBITRUM_FORK_RPC_URL
npm run test:report                         # toate cele 91, cu reports/tests.json
npm test -w backend                         # cere TEST_DATABASE_URL și TEST_REDIS_URL
npm run test:fork -w backend                # modurile TEST și LIVE pe copia rețelei
```

Dacă un singur server public limitează cererile, pornește `node scripts/rpc-proxy.mjs 8599` și folosește `ARBITRUM_FORK_RPC_URL=http://127.0.0.1:8599`.

## Construire reproductibilă

Versiunile compilatorului (0.8.24, 2.000 de rulări, Cancun) și ale tuturor pachetelor sunt fixate, iar `npm ci` instalează exact ce este în `package-lock.json`. Același cod produce același contract pe orice calculator; amprenta lui este `contractHash` din [`reports/tests.json`](../reports/tests.json). Motorul o recalculează și refuză LIVE dacă diferă.
