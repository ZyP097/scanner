# Instalare

Motorul are nevoie de un server care merge permanent. De pe iPad sau telefon poți urmări și administra tot, dar nu poți rula motorul pe ele.

**Server:** 2 procesoare, 4 GB memorie, 40 GB disc, Ubuntu 24.04. Pentru întârziere mică, măsoară din mai multe regiuni timpul până la `arb1-sequencer.arbitrum.io` și alege-o pe cea mai apropiată.

## 1. Pregătirea serverului

```bash
curl -fsSL https://get.docker.com | sh
git clone https://github.com/ZyP097/scanner.git && cd scanner/ZyP-ETH-Arbitrage-PRO
cp .env.example .env && chmod 600 .env
```

Completează în `.env` cel puțin `POSTGRES_PASSWORD`, `REDIS_PASSWORD` și `ADMIN_TOKEN`. O valoare bună pentru fiecare: `openssl rand -hex 32`.

## 2. Pornirea

```bash
docker compose up -d --build
bash scripts/smoke.sh        # verifică tot: dashboard, motor, drepturi, copie de siguranță
```

Prima construire durează câteva minute. Motorul pornește în **SIMULATION**: citește piața reală și nu trimite nimic.

> `smoke.sh` golește și reface tabelul de evenimente din copie, ca să dovedească refacerea. Rulează-l la instalare, nu pe un sistem cu istoric important.

## 3. Cum ajungi la dashboard de pe iPad

Implicit, dashboardul ascultă doar pe server (`127.0.0.1:8080`). Nu îl deschide direct spre internet fără parolă.

**Varianta simplă: Tailscale.** Instalează Tailscale pe server și pe iPad, cu același cont. Pune în `.env` adresa Tailscale a serverului, de exemplu `DASHBOARD_BIND=100.101.102.103:8080`, apoi `docker compose up -d`. Pe iPad deschizi `http://100.101.102.103:8080`.

**Varianta cu domeniu.** Îndreaptă domeniul către server, apoi pune o parolă pentru tot site-ul:

```bash
docker run --rm caddy:2-alpine caddy hash-password --plaintext 'parola-ta'
cp infrastructure/docker/caddy/acces.caddy.exemplu infrastructure/docker/caddy/acces.caddy   # și pune înăuntru codul de mai sus
DOMAIN=zyp.domeniul-tau.ro docker compose -f docker-compose.yml -f docker-compose.domeniu.yml up -d
```

Certificatul TLS se obține singur. În Safari: Partajează, apoi „Adaugă pe ecranul principal”, și dashboardul se deschide ca o aplicație.

## 4. Alerte pe telefon (opțional)

În Telegram, vorbește cu **@BotFather**, creează un bot și copiază tokenul în `TELEGRAM_BOT_TOKEN`. Scrie-i botului un mesaj, deschide `https://api.telegram.org/bot<TOKEN>/getUpdates` și copiază `chat.id` în `TELEGRAM_CHAT_ID`. Repornește cu `docker compose up -d`. Alegi din Setări ce alerte primești.

## 5. Actualizare

```bash
git pull && docker compose up -d --build
```

Setările, istoricul și datele analizatorului rămân. Migrările bazei de date se aplică singure la pornire.

## Lucru local, fără server

```bash
npm ci
npm run build                 # contractele
npm test                      # 81 de teste
npx hardhat run scripts/local-world.ts     # o rețea locală completă, fără bani
```

Apoi, în alt terminal, motorul în modul TEST: vezi variabilele folosite în `backend/test/integration.test.ts`.
