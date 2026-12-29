# Activarea LIVE, pas cu pas

LIVE înseamnă bani reali. Implicit este oprit și nu se poate porni dintr-un fișier de configurare: se activează numai din dashboard, cu tokenul de administrator, după ce trec toate verificările de mai jos.

## Înainte de toate: merită?

Fă întâi o lună de simulare pe serverul tău și uită-te în pagina **Profit**, la „Din simulări”. Activarea are sens numai dacă:

- există oportunități care trec toate verificările, nu doar diferențe mici;
- suma lor pe lună depășește clar costul serverului, al furnizorului RPC și al auditului;
- pagina **AI** arată că diferențele de felul lor mai există după timpul tău de execuție.

Simularea este mai optimistă decât realitatea: nu vede boții care ar fi ajuns înaintea ta.

## Cât costă

| Ce | Cost |
| --- | --- |
| Publicarea celor trei contracte | 0,00012 ETH, circa 0,18 $ (5,9 milioane de gas la 0,02 gwei, estimat de rețea pe 29 decembrie 2026) |
| Configurarea, 16 pași | sub 0,10 $ |
| Serverul și un furnizor RPC cu WebSocket | plata lunară a fiecăruia; se trece în `INFRASTRUCTURE_USD_PER_MONTH` |
| Auditul extern | de departe cea mai mare cheltuială; de obicei mii de dolari |
| O tranzacție anulată fiindcă alt bot a fost mai rapid | circa 0,03 $ |

## Ordinea

1. **Audit extern.** Un auditor independent verifică exact codul care se publică. Raportul și `codehash`-ul contractului auditat intră în `AUDIT_REPORT_URL` și `AUDIT_CODEHASH`. Fără ele LIVE nu pornește.
2. **Portofele.** Un multisig Safe ca administrator, un portofel rece ca trezorerie, un portofel nou pentru bot și unul pentru gardian. Vezi [CONFIGURARE-ARBITRUM.md](CONFIGURARE-ARBITRUM.md).
3. **Publicare și configurare**, cu limite mici la început: împrumut maxim 1 WETH, volum zilnic 10 WETH. Se schimbă în `config/arbitrum.json` înainte de `configure.ts`.
4. **Raportul testelor**: `ARBITRUM_FORK_RPC_URL=... npm run test:report`, apoi reconstruiește imaginea backendului.
5. **Serverul.** În `.env`: `CONTRACT_ADDRESS`, cheia portofelului botului (de preferat din fișier, cu `EXECUTOR_PRIVATE_KEY_FILE`), `LIVE_TRADING_ALLOWED=true`.
6. **Gas.** Trimite portofelului botului o sumă mică de ETH, de exemplu 0,005. Este tot ce poate pierde.
7. **`unpause()`**, semnat de administrator.
8. **În dashboard**, la Setări: „Fă simularea finală”, apoi fraza de confirmare, apoi „Pornește modul live”.

## Ce verifică motorul singur

| Verificare | Cum |
| --- | --- |
| Serverul permite LIVE | `LIVE_TRADING_ALLOWED=true` |
| Contractul publicat este cel din proiect | Compară codul din rețea cu cel compilat |
| Audit extern pentru exact acest cod | `codehash`-ul auditat este cel din rețea |
| Testele au trecut | `reports/tests.json`, pentru același cod, inclusiv testele pe fork |
| Adresele oficiale | Reconfirmate pe rețea |
| Portofelul botului | Are rolul de executor și cel puțin 0,001 ETH |
| Adaptoarele | Aprobate și legate de routerele oficiale |
| Limitele din contract | Configurate; slippage-ul din contract este cel mult cât cel din motor |
| Contractul | Pornit de administrator |
| Simularea finală | Reușită prin contractul publicat, în ultimele 5 minute |
| Serviciile | PostgreSQL și Redis răspund; nicio oprire activă |

## Prima săptămână

Ține limitele mici și alertele Telegram pornite. Compară zilnic profitul estimat cu cel realizat, în pagina Istoric. Oprește și caută cauza dacă:

- mai mult de jumătate din tranzacții sunt anulate în rețea: alți boți sunt mai rapizi și plătești gas degeaba;
- profitul realizat este sub 80% din cel estimat;
- apare o alertă „Securitate”.

Limitele se pot doar înăspri cât timp LIVE este pornit. Ca să le ridici, oprești întâi LIVE.

## Oprirea

| Vrei să | Faci |
| --- | --- |
| Oprești botul acum | „Oprire de urgență” în dashboard |
| Oprești contractul, oriunde ar fi botul | `pause()` din portofelul gardianului |
| Revii în simulare | „Oprește modul live” în Setări |

După trei tranzacții eșuate la rând, sau dacă profitul raportat nu se regăsește în soldul trezoreriei, botul se oprește singur și așteaptă o decizie.
