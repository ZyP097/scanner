# Raport de securitate

Stare la 29 decembrie 2026. Acesta este un raport **intern**, scris de cel care a scris codul.

> **Nu există un audit extern.** Testele și analiza statică găsesc multe greșeli, dar nu înlocuiesc un auditor independent. Contractele nu trebuie folosite cu bani reali înainte de un astfel de audit. Motorul refuză LIVE fără el.

## Rezumat

| Verificare | Rezultat |
| --- | --- |
| Teste ale contractelor | 91 trecute: 64 unitare, 5 cu fondurile originale, 4 de reintrare, 11 fuzz și invarianți, 7 pe o copie a rețelei Arbitrum |
| Teste ale motorului | 144 trecute, dintre care 56 cap-coadă, cu tranzacții pe o rețea locală sau pe o copie a rețelei Arbitrum |
| Modul LIVE | Repetat cap-coadă cu bani de probă, inclusiv pe o copie a rețelei Arbitrum. Niciodată pe rețeaua adevărată |
| Verificare adversă internă | 31 de probleme găsite de un al doilea verificator în motor, API și scripturi, toate reparate; niciuna în contracte |
| Acoperirea contractelor | 91% din linii în total, 94% în contractul principal |
| Analiză statică (Slither 0.11.6) | 23 de constatări, toate analizate, niciuna deschisă |
| Dependințe care ajung pe server | Nicio vulnerabilitate cunoscută (`npm audit --omit=dev`) |
| Unelte de compilare și testare | 12 avertismente, toate din `zod`, `glob` și `minimatch`, folosite de Hardhat și Mocha. Nu ajung pe server |
| Audit extern | **Nu s-a făcut** |

Testele, acoperirea, analiza statică și verificarea dependințelor se refac automat la fiecare schimbare a codului (GitHub Actions). Fuzz înseamnă 1.000 de rulări pentru fiecare proprietate; invarianții sunt verificați pe 64 de secvențe a câte 64 de apeluri.

## În cine avem încredere

| Cine | Dacă este compromis |
| --- | --- |
| Administratorul | Poate schimba limitele și destinația profitului. De aceea trebuie să fie un multisig |
| Portofelul botului | Se pierde ETH-ul lui de gas. Nu poate lua împrumutul, profitul sau alte tokenuri |
| Gardianul | Poate opri sistemul, nimic altceva |
| Serverul | La fel ca portofelul botului. Limitele din contract rămân valabile |
| Serverul RPC | Poate minți despre prețuri sau rezultate. Contractul verifică din nou prețurile în rețea, deci cel mult se pierd gasul și oferta; un rezultat contează numai confirmat de alt server |
| Aave, Uniswap, Camelot, Chainlink | Ne bazăm pe contractele lor. Contractul nu ține bani între tranzacții, deci paguba posibilă este limitată |

## Ce protejează contractul

| Risc | Protecție |
| --- | --- |
| Pierderea împrumutului | Dacă la final nu există suma, comisionul și profitul minim, se anulează tot |
| Profit inventat | Profitul este diferența de sold măsurată de contract, nu o valoare raportată |
| Furtul profitului | Merge numai la `profitRecipient`, ales de administrator |
| Reintrare | Blocare tranzitorie pe `execute()`; callback-ul acceptă numai Pool-ul Aave, numai împrumutul nostru, o singură dată |
| Router sau token fals | Liste aprobate; routerele sunt fixate în adaptor, iar codul adaptorului prin `codehash` |
| Preț manipulat | Fiecare schimb este comparat cu Chainlink; peste 2% abatere se anulează |
| Preț vechi sau rețea oprită | Se verifică vechimea prețului și starea sequencerului, cu o oră de așteptare după repornire |
| Slippage | Minimul fiecărui schimb, cel mult 0,5% sub cotație; plafon de 2% în cod |
| Încercări pierdute în fața altor boți | Dacă prețurile fondurilor nu mai sunt cele din simulare, se oprește înainte de împrumut, cu o zecime din gas |
| Dublarea unei oportunități | Fiecare identificator se poate folosi o singură dată |
| Tranzacție întârziată | Termen obligatoriu, de cel mult 10 minute |
| Pierderi repetate | Limită pe împrumut și volum zilnic, aplicate în contract |
| Altă rețea | Refuză orice `chainId` în afară de 42161 |

## Ce protejează motorul

- Cheia portofelului se citește numai din mediul serverului sau dintr-un fișier secret. Nu apare în API sau în dashboard (există un test) și nu este scrisă în loguri.
- Acțiunile cer un token de cel puțin 32 de caractere, comparat în timp constant, cu cel mult 20 de cereri pe minut. Încercările refuzate rămân în jurnal.
- Tranzacția este notată înainte de trimitere, iar Redis blochează dublurile. Fără oricare dintre ele nu se execută.
- După trei eșecuri la rând, la orice nepotrivire de sold sau dacă se schimbă destinația profitului, execuția se oprește singură. Orice oprire închide și modul LIVE, iar o oprire apăsată în ultima clipă câștigă în fața trimiterii.
- Profitul contează numai dacă a ajuns la trezoreria din `TREASURY_ADDRESS`: evenimentul de transfer al tokenului, soldul dinainte și de după bloc și confirmarea blocului de la alt server.
- Containerele rulează fără drepturi suplimentare; bazele de date nu au legătură cu internetul.

## Analiza statică

Cele 23 de constatări sunt în [`security/slither.db.json`](../security/slither.db.json), fiecare cu motivul pentru care nu este o problemă. O constatare nouă oprește verificarea automată.

| Fel | Câte | Concluzie |
| --- | --- | --- |
| Sold citit înaintea unui apel extern | 6 | Intenționat, în spatele blocării la reintrare; testat cu un token care atacă din interiorul schimbului |
| ETH trimis la o adresă aleasă | 1 | Retragerea de urgență, numai de administrator, numai cu sistemul oprit |
| Valori întoarse și nefolosite | 5 | Intenționat: nu credem suma spusă de adaptor, o măsurăm |
| Apeluri în buclă, ora blocului, ordinea evenimentelor | 11 | Bucla are cel mult 5 pași; câteva secunde nu schimbă nicio decizie |

## Greșeli găsite și reparate în timpul lucrului

| Problemă | Ce s-a făcut |
| --- | --- |
| Un răspuns cu eroare la trimitere era luat drept eșec, deși tranzacția putea ajunge în rețea | Se caută după hash și decide receipt-ul; test care simulează exact cazul |
| Termenul tranzacției era calculat după ceasul serverului | Se folosește ora blocului |
| Fonduri aproape goale ocupau clasamentul și învățau analizatorul greșit | Ordonare după folosul în dolari și prag pentru datele de învățare |
| Dintre mai multe trasee bune pentru aceeași diferență nu se alegea cel mai bun | Se compară toate și se execută unul singur |
| Pe server, dashboardul nu putea deschide conexiunea în timp real: adresa lui nu era pe lista permisă | Pagina servită de la aceeași adresă cu motorul este acceptată, celelalte sunt refuzate; test pentru ambele |
| Tranzacțiile plecau cu prima zero, deși din 23 septembrie 2026 ordinea pe Arbitrum se licitează: botul ar fi fost mereu ultimul | Ofertă din câștig, cu plafon, scăzută din profitul estimat |
| În imaginea Docker contractul compilat avea altă amprentă, deci motorul ar fi refuzat chiar contractul publicat | Amprenta nu mai depinde de teste și pachete; se verifică la fiecare schimbare, în Docker |
| O oportunitate sub minimul cerut de contract apărea ca aprobată, dar nu se putea executa | Minimul contractului este una dintre verificările de risc |
| Oprirea apăsată în timpul activării sau chiar înainte de trimitere se pierdea | Fiecare oprire are ultimul cuvânt; probe pentru fiecare moment |
| Dacă baza de date pornea mai târziu decât motorul, limitele și oprirea salvate erau uitate | Se citesc când apare baza de date; până atunci nu se execută nimic |
| `scripts/smoke.sh` putea porni LIVE pe un server gata pregătit | Scriptul trimite o frază greșită și refuză să ruleze pe un sistem în LIVE |
| O cheie scrisă greșit în `.env` apărea întreagă în loguri | Se verifică forma ei, fără să fie afișată |
| Un străin putea consuma limita de cereri și bloca oprirea de urgență a administratorului | Numărătoare separată pentru administrator |

## Riscuri care rămân

1. **O greșeală în contract pe care nu am văzut-o.** De aceea este nevoie de audit extern.
2. **Concurența.** Pe Arbitrum nu există mempool public, deci nimeni nu ne vede tranzacția înainte. Dar ordinea se licitează, deci alți boți pot trece înainte, iar atunci se pierd gasul consumat și partea lui din ofertă. Nicio trimitere „privată” nu elimină riscul acesta.
3. **Cheia administratorului.** Un portofel simplu ca administrator anulează o bună parte din protecții.
4. **USDC.e** este verificat cu prețul USDC. Dacă s-ar desprinde de dolar, verificarea ar respinge schimburile, nu le-ar accepta.
5. **Dependințe software** cu vulnerabilități descoperite ulterior. Rulează periodic `npm audit --omit=dev`.

## Cum refaci verificările

```bash
npm test                                          # contractele
ARBITRUM_FORK_RPC_URL=https://... npm run test:report   # toate, inclusiv pe fork, cu raport
npm run static-analysis                           # cere slither-analyzer
npm run coverage
npm test -w backend                               # cere TEST_DATABASE_URL și TEST_REDIS_URL
```
