# ZyP ETH Arbitrage PRO

**PRECISION. AUTOMATION. ARBITRAGE.**

Platformă de arbitraj pe Arbitrum One, cu împrumut flash de la Aave V3 și schimburi prin Uniswap V3 și Camelot V2, V3 și V4: contracte, motor de căutare și execuție, analiză de risc și un dashboard care merge pe telefon, iPad și calculator.

## Unde suntem

| Parte | Stare |
| --- | --- |
| Contracte și teste pe o copie a rețelei Arbitrum | Gata, 91 de teste trecute |
| Scanner, profit, analiză, risc, executor | Gata, 144 de teste trecute |
| Modul LIVE | Repetat cap-coadă cu bani de probă, inclusiv pe o copie a rețelei Arbitrum |
| ZyP Control Center | Gata |
| Server: Docker, monitorizare, copii de siguranță | Gata, verificat automat la fiecare schimbare |
| Audit extern | **Nu s-a făcut** |
| Publicare pe Arbitrum și modul LIVE | **Nu s-au făcut.** LIVE este oprit și refuză să pornească fără audit |

**Despre profit.** Proiectul nu promite profit. În simulările de până acum pe Arbitrum, diferențele de preț nu au acoperit comisionul Aave și gasul, iar cele care ar fi ajuns pe plus au fost luate imediat de boți mai rapizi. Cifrele la zi sunt în dashboard, la **Profit**, iar [ce câștigă ceilalți boți](docs/PIATA.md) este măsurat pe 11 zile întregi: pe fondurile acestui bot, chiar și cel mai rapid ar fi rămas cu circa 6 $ într-o zi obișnuită.

**Ce nu s-a putut încerca**, fiindcă cere conturi sau bani:

- modul LIVE și publicarea pe rețeaua reală; repetiția cu bani de probă, pe o copie a rețelei, a mers cap-coadă;
- publicarea codului sursă pe Arbiscan (`scripts/verify.ts`), care cere o cheie și un contract publicat;
- mesajele Telegram către un telefon adevărat; testele folosesc un server fals;
- dashboardul pe un domeniu propriu, cu certificat TLS; varianta fără domeniu este verificată automat.

## Pornire

Pe un server cu Docker:

```bash
cp .env.example .env        # completează parolele
docker compose up -d --build
```

Dashboardul este la `http://127.0.0.1:8080`. Motorul pornește în simulare: citește piața reală și nu trimite nimic. Pașii compleți, inclusiv accesul de pe iPad, sunt în [Instalare](docs/INSTALARE.md).

## Documente

| Document | Despre |
| --- | --- |
| [Ghidul dashboardului](docs/GHID.md) | Ce arată fiecare pagină |
| [Instalare](docs/INSTALARE.md) | Server, acces de pe iPad, alerte Telegram, actualizare |
| [Configurare Arbitrum](docs/CONFIGURARE-ARBITRUM.md) | Adrese, roluri, publicare, limite |
| [Activarea LIVE](docs/LANSARE.md) | Ordinea, verificările, oprirea |
| [Piața](docs/PIATA.md) | Cât câștigă de fapt alți boți, unde și cât de repede |
| [Raport de securitate](docs/SECURITATE.md) | Ce protejează sistemul, ce s-a testat, ce riscuri rămân |
| [Testele](docs/TESTE.md) | Ce se verifică și unde, cerință cu cerință |
| [Arhitectură](docs/ARHITECTURA.md) | Module și drumul unei oportunități |
| [API](docs/API.md) | Cereri, răspunsuri, stări |
| [Operare](docs/OPERARE.md) | Monitorizare, copii de siguranță, incidente |
| [Actualizarea contractelor](docs/UPGRADE-POLICY.md) | De ce nu există proxy |
| [Adresele folosite](docs/ADRESE.md) | Fiecare adresă, cu dovada de pe rețea |

## Structura

```
contracts/       contractele Solidity și simulatorul
test/            teste unitare, integrare, securitate, fork
scripts/         publicare, configurare, verificare
config/          adresele și limitele pentru Arbitrum One
backend/         motorul (Node.js, TypeScript)
frontend/        ZyP Control Center (Next.js)
infrastructure/  Docker, monitorizare, copii de siguranță
security/        constatările analizei statice, cu motivele lor
docs/            documentația
```

## Comenzi

| Comandă | Ce face |
| --- | --- |
| `npm ci && npm run build` | Instalează și compilează contractele |
| `npm test` | Testele contractelor |
| `npm run test:fork` | Testele pe o copie a rețelei (cere `ARBITRUM_FORK_RPC_URL`) |
| `npm run test:report` | Toate, cu raportul cerut pentru LIVE |
| `npm run static-analysis`, `npm run coverage` | Analiza statică și acoperirea |
| `npm test -w backend` | Testele motorului (cere PostgreSQL și Redis) |
| `npm run dev -w backend`, `npm run dev -w frontend` | Lucru local |

## Licențe

Contractele folosesc identificatorul MIT, ca biblioteca OpenZeppelin pe care se bazează. Graficele folosesc [Lightweight Charts](https://github.com/tradingview/lightweight-charts) de la TradingView (Apache 2.0). Codul Uniswap V3 și Algebra este folosit numai la teste, din pachetele lor oficiale, cu licențele lor.
