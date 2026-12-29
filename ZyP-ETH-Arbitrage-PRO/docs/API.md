# API

Adresa de bază este cea a dashboardului (`/api/...`). Răspunsurile sunt JSON, sumele în dolari, momentele în milisecunde. Citirea este liberă pentru cine ajunge la server; orice acțiune cere tokenul de administrator:

```
Authorization: Bearer <ADMIN_TOKEN>        sau        x-admin-token: <ADMIN_TOKEN>
```

Limite: 300 de cereri pe minut la citire, 20 pe minut la acțiuni. Administratorul are numărătoarea lui, deci cererile altora nu îi pot bloca oprirea de urgență. Cheia portofelului nu apare în niciun răspuns.

## Citire

| Cerere | Răspuns |
| --- | --- |
| `GET /health` | `{ ok, database, redis, mode }`; 200 dacă scanarea merge, altfel 503 |
| `GET /api/overview` | Starea fiecărui serviciu, scanerul, prețurile, lichiditatea Aave, serverele RPC, siguranța automată |
| `GET /api/market` | `{ updatedAt, rows }`: traseele comparate acum, cu cotații exacte |
| `GET /api/opportunities?limit=100&before=<ms>` | Oportunitățile, cu costuri, verificări de risc, analiză și pașii parcurși |
| `GET /api/transactions?limit=100` | Tranzacțiile trimise în rețea |
| `GET /api/analytics` | `live` (realizat), `test`, `simulation`, `daily`, `market`, `gas` |
| `GET /api/ai` | Starea analizatorului, metricile lui, durata diferențelor pe DEX-uri, ultimele analize |
| `GET /api/pools` | Fondurile urmărite: adresă, lichiditate, volum, abatere față de Chainlink |
| `GET /api/events?limit=100` | Evenimentele și alertele |
| `GET /api/settings` | Setările, modul curent, starea notificărilor |
| `GET /api/live/checklist` | Verificările cerute pentru LIVE, cu starea fiecăreia; reîmprospătate cel mult o dată la 10 secunde |
| `GET /metrics` | Metrici Prometheus; accesibile numai din rețeaua internă |

`WS /ws` trimite la fiecare 2 secunde `{ type: "state", overview, market, opportunities }`.

### Un rând din piață

| Câmp | Înțeles |
| --- | --- |
| `pair`, `path`, `dexes`, `strategy` | Tokenurile, traseul complet, DEX-urile în ordine, felul strategiei |
| `buyPrice`, `sellPrice` | Prețul efectiv la fiecare schimb; `null` la trasee cu mai mult de două schimburi |
| `differenceBps` | Ce rămâne după taxele DEX și impact, în puncte de bază (1 = 0,01%) |
| `amount`, `assetSymbol` | Suma împrumutată la care s-a calculat |
| `flashLoanFeeUsd`, `estimatedGasUsd`, `priorityFeeUsd`, `infrastructureUsd` | Costurile scăzute; `priorityFeeUsd` este oferta pentru ordine |
| `netProfitUsd`, `netBps` | Rezultatul final, în dolari și raportat la sumă |
| `volumeUsd` | Volumul pe 24 h al fondului mai mic, din DexScreener; `null` dacă lipsește |
| `status` | `PROFITABILA`, `SUB PRAG` sau `SUB COST` |

### Stările

Oportunitate: `REJECTED` (o verificare a picat), `SIMULATED` (a trecut tot, dar suntem în simulare), `EXPIRED` (a dispărut sau alt traseu era mai bun), `SUBMITTED`, `CONFIRMED`, `FAILED`.

Tranzacție: `PENDING`, `SUCCESS`, `REVERTED` (anulată în rețea, s-a pierdut gasul consumat), `DROPPED` (trimisă, dar negăsită într-un bloc; mai este căutată o oră), `CANCELLED` (oprită înainte să plece).

## Acțiuni

| Cerere | Efect |
| --- | --- |
| `PUT /api/settings` | Schimbă una sau mai multe setări. În LIVE limitele pot fi doar înăsprite (409 altfel) |
| `POST /api/emergency-stop` | Oprește execuția; scanarea continuă |
| `POST /api/resume` | Repornește execuția după o oprire |
| `POST /api/live/simulate` | Simularea finală, prin contractul publicat |
| `POST /api/live/activate` | `{ "phrase": "ACTIVEZ LIVE PE ARBITRUM ONE" }`; 409 și lista verificărilor picate, dacă lipsește ceva |
| `POST /api/live/deactivate` | Revine în simulare |
| `GET /api/security-logs` | Jurnalul acțiunilor de administrare, inclusiv încercările refuzate |

O valoare greșită primește 400 cu `{ error, issues: [{ field, message }] }`.

```bash
curl -X PUT https://.../api/settings -H "x-admin-token: $ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{ "minNetProfitUsd": 1 }'
```
