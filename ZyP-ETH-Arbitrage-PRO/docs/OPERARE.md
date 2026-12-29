# Operare: monitorizare, copii de siguranță, incidente

## Monitorizare

```bash
docker compose --profile monitorizare up -d      # adaugă Prometheus și Grafana
```

Grafana este pe server, la `http://127.0.0.1:3001` (utilizator `admin`, parola din `GRAFANA_PASSWORD`), cu un tablou gata făcut. Motorul expune metricile la `/metrics`, numai în rețeaua internă.

| Alertă Prometheus | Când | Ce faci |
| --- | --- | --- |
| MotorOprit | Nu răspunde de un minut | `docker compose logs backend`, apoi `docker compose up -d backend` |
| ScanareBlocata | Răspunde, dar nu mai citește piața | Verifică serverele RPC în Setări |
| ServiciuCazut | PostgreSQL, Redis, RPC sau scanerul nu răspunde | Vezi serviciul din alertă |
| ExecutieOprita | Siguranța automată sau administratorul a oprit execuția | Citește motivul înainte să repornești |
| MulteEroriRPC | Peste o eroare pe secundă la un server RPC | Schimbă ordinea din `RPC_URLS` sau furnizorul |
| GasScump | Gasul peste 0,5 gwei, timp de 10 minute | Nimic; motorul nu execută peste limita din Setări |

Alertele Telegram vin direct din motor și nu au nevoie de Prometheus. Aceeași alertă nu se repetă mai des de o dată la 10 minute.

## Copii de siguranță

Containerul `backup` face zilnic o copie completă a bazei de date în `backups/`, o verifică și păstrează 14 zile (`BACKUP_KEEP_DAYS`). Ține o copie și în altă parte decât pe server:

```bash
rsync -a server:scanner/ZyP-ETH-Arbitrage-PRO/backups/ ./copii-zyp/
```

Copie acum: `docker compose exec backup sh /scripts/backup.sh`

**Refacere:**

```bash
docker compose stop backend
docker compose exec backup sh /scripts/restore.sh /backups/zyp-AAAALLZZ-HHMMSS.dump
docker compose start backend
```

În copie sunt istoricul, setările și datele analizatorului. Cheile și parolele nu sunt acolo: păstrează separat, criptat, fișierul `.env`.

## Ce se păstrează

Tranzacțiile și jurnalul de securitate rămân pentru totdeauna. Oportunitățile, mostrele de piață și evenimentele mai vechi de 90 de zile se șterg singure.

## Incidente

**Suspiciune că portofelul botului a fost compromis**
1. „Oprire de urgență” în dashboard și `pause()` din portofelul gardianului.
2. Administratorul retrage rolul: `revokeRole(EXECUTOR_ROLE, adresa)`.
3. Mută ETH-ul rămas, creează alt portofel, schimbă cheia pe server.

**Profitul raportat nu se regăsește în sold.** Botul s-a oprit singur. Nu reporni până nu înțelegi diferența: compară evenimentul `ArbitrageExecuted` de pe Arbiscan cu soldul trezoreriei.

**Tokenuri rămase în contract.** Nu ar trebui să existe. Cu contractul oprit, administratorul le poate recupera cu `emergencyWithdraw`.

**Repornirea serverului în timpul unei tranzacții.** Tranzacția este notată înainte să fie trimisă. După pornire, motorul îi caută rezultatul în rețea la fiecare 5 secunde și îl trece în istoric.

**Baza de date pornește mai târziu decât motorul.** Motorul scanează, dar nu execută nimic până nu își citește setările și opririle salvate.

**Un server RPC rămâne în urmă sau minte.** Dacă numărul blocului stă pe loc, motorul întreabă alt server și îl lasă deoparte pe cel rămas. Un receipt este crezut numai dacă blocul lui există și la alt server, de aceea în LIVE pune cel puțin două în `RPC_URLS`.

**Aave, Uniswap sau Camelot își schimbă contractele.** Verificarea din oră în oră o arată în Setări. Simulările încep să eșueze, deci nu se execută nimic. Actualizează `config/arbitrum.json` numai din documentația oficială.
