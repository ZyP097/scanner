# Activarea LIVE, pas cu pas

LIVE înseamnă bani reali. Implicit este oprit și nu se poate porni dintr-un fișier de configurare: se activează numai din dashboard, cu tokenul de administrator, după ce trec toate verificările de mai jos.

## Înainte de toate: merită?

Fă întâi o lună de simulare pe serverul tău și uită-te în pagina **Profit**, la „Din simulări”. Activarea are sens numai dacă:

- există oportunități care trec toate verificările, nu doar diferențe mici;
- suma lor pe lună depășește clar costul serverului, al furnizorului RPC și al auditului;
- pagina **AI** arată că diferențele de felul lor mai există după timpul tău de execuție.

Simularea este mai optimistă decât realitatea: nu vede boții care ar fi ajuns înaintea ta. Ce au câștigat ei cu adevărat este în [PIATA.md](PIATA.md): pe aceste fonduri, aproape tot se ia în cel mult o jumătate de secundă.

## Cât costă

| Ce | Cost |
| --- | --- |
| Publicarea celor trei contracte | 0,00012 ETH, circa 0,18 $ (6,2 milioane de gas la 0,02 gwei, estimat de rețea pe 29 decembrie 2026) |
| Configurarea, 16 pași | sub 0,10 $ |
| Serverul și un furnizor RPC cu WebSocket | plata lunară a fiecăruia; se trece în `INFRASTRUCTURE_USD_PER_MONTH` |
| Auditul extern | de departe cea mai mare cheltuială; de obicei mii de dolari |
| Oferta pentru ordine, la o tranzacție reușită | cât alegi din câștig; implicit jumătate, cel mult 2 $ |
| O tranzacție anulată fiindcă alt bot a oferit mai mult | în teste, circa o zecime din gas și din ofertă |

## Ordinea

1. **Audit extern.** Un auditor independent verifică exact codul care se publică. Raportul și `codehash`-ul contractului auditat intră în `AUDIT_REPORT_URL` și `AUDIT_CODEHASH`. Fără ele LIVE nu pornește.
2. **Portofele.** Un multisig Safe ca administrator, un portofel rece ca trezorerie, un portofel nou pentru bot și unul pentru gardian. Vezi [CONFIGURARE-ARBITRUM.md](CONFIGURARE-ARBITRUM.md).
3. **Publicare și configurare**, cu limite mici la început: împrumut maxim 1 WETH, volum zilnic 10 WETH. Se schimbă în `config/arbitrum.json` înainte de `configure.ts`.
4. **Raportul testelor**: `ARBITRUM_FORK_RPC_URL=... npm run test:report`, apoi reconstruiește imaginea backendului.
5. **Serverul.** În `.env`: `CONTRACT_ADDRESS`, `TREASURY_ADDRESS`, cheia portofelului botului (de preferat din fișier, cu `EXECUTOR_PRIVATE_KEY_FILE`), `LIVE_TRADING_ALLOWED=true`.
6. **Gas.** Trimite portofelului botului o sumă mică de ETH, de exemplu 0,005. Este tot ce poate pierde. Din el se plătesc gasul și ofertele, iar profitul merge la trezorerie, deci trebuie alimentat din când în când.
7. **`unpause()`**, semnat de administrator.
8. **În dashboard**, la Setări: „Fă simularea finală”, apoi fraza de confirmare, apoi „Pornește modul live”.

## Ce verifică motorul singur

| Verificare | Cum |
| --- | --- |
| Serverul permite LIVE | `LIVE_TRADING_ALLOWED=true` |
| Rețeaua este cea adevărată | Niciun server RPC nu este un nod local de dezvoltare, iar motorul nu este în modul TEST |
| Contractul publicat este cel din proiect | Compară codul din rețea cu cel compilat |
| Audit extern pentru exact acest cod | `codehash`-ul auditat este cel din rețea |
| Testele au trecut | `reports/tests.json`, pentru același cod, inclusiv testele pe fork |
| Adresele oficiale | Reconfirmate pe rețea |
| Portofelul botului | Are rolul de executor și cel puțin 0,001 ETH |
| Trezoreria | Contractul trimite profitul la adresa din `TREASURY_ADDRESS`; se verifică din nou înaintea fiecărei tranzacții |
| Adaptoarele | Aprobate, cu codul din proiect și legate de routerele oficiale |
| Limitele din contract | Configurate; motorul nu cere mai mult slippage decât permite contractul |
| Contractul | Pornit de administrator |
| Simularea finală | Reușită prin contractul publicat, în ultimele 5 minute |
| Analizatorul | A observat cel puțin 20 de diferențe de preț peste costul gasului; altfel nu poate estima șansa de execuție. Cere zile de simulare |
| Serviciile | PostgreSQL și Redis răspund; nicio oprire activă |

## Repetiția

Tot drumul de mai sus este repetat automat, cu bani de probă, la fiecare schimbare a codului: pe o rețea locală și pe o copie a rețelei Arbitrum, cu Aave, Uniswap, Camelot și Chainlink adevărate. Motorul pornește în simulare, refuză activarea cât timp lipsește o verificare, pornește LIVE cu fraza corectă, execută o diferență de preț, verifică banii ajunși la trezorerie și se oprește din orice poziție. Vezi `backend/test/live-rehearsal.ts`.

Pe serverul tău, `bash scripts/smoke.sh` verifică instalarea; rulează-l înainte să pornești LIVE.

## Prima săptămână

Ține limitele mici și alertele Telegram pornite. Compară zilnic profitul estimat cu cel realizat, în pagina Istoric. Oprește și caută cauza dacă:

- mai mult de jumătate din tranzacții sunt anulate în rețea: alți boți oferă mai mult sau sunt mai rapizi;
- profitul realizat este sub 80% din cel estimat;
- apare o alertă „Securitate”.

Limitele se pot doar înăspri cât timp LIVE este pornit, inclusiv listele de tokenuri și DEX-uri. Ca să le relaxezi, oprești întâi LIVE.

## Oprirea

| Vrei să | Faci |
| --- | --- |
| Oprești botul acum | „Oprire de urgență” în dashboard |
| Oprești contractul, oriunde ar fi botul | `pause()` din portofelul gardianului |
| Revii în simulare | „Oprește modul live” în Setări |

După trei tranzacții eșuate la rând, dacă profitul raportat nu se regăsește în soldul trezoreriei sau dacă se schimbă destinația profitului, botul se oprește singur și așteaptă o decizie. Orice oprire închide și modul LIVE: după repornire, el se activează din nou cu toată lista și cu fraza.
