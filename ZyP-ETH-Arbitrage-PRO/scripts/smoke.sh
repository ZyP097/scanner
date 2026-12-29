#!/bin/bash
# Verifica un server pornit cu docker compose: dashboard, motor, drepturi, baza de date, monitorizare, copie de siguranta si refacere.
set -euo pipefail
URL=${1:-http://127.0.0.1:8080}; ok() { echo "OK  $1"; }; fail() { echo "RAU $1"; exit 1; }
curl -fsS "$URL/" | grep -q "ZyP" && ok "dashboardul se incarca" || fail "dashboardul nu se incarca"
for i in $(seq 40); do curl -fsS "$URL/health" 2>/dev/null | grep -q '"ok":true' && break; sleep 3; done
H=$(curl -fsS "$URL/health") && echo "$H" | grep -q '"database":true' && echo "$H" | grep -q '"redis":true' && ok "motorul citeste piata, cu PostgreSQL si Redis: $H" || fail "motorul nu este sanatos: $H"
W=$(docker compose exec -T backend node -e 'const W = require("ws"), w = new W("ws://proxy:8080/ws", { headers: { Host: "proxy:8080", Origin: "http://proxy:8080" } }); const t = setTimeout(() => { console.log("fara raspuns"); process.exit(0); }, 15000); w.on("message", (m) => { clearTimeout(t); console.log(JSON.parse(m).type); process.exit(0); }); w.on("close", (c) => { console.log("inchis " + c); process.exit(0); }); w.on("error", (e) => { console.log(e.message); process.exit(0); });')
[ "$W" = state ] && ok "dashboardul primeste date in timp real prin WebSocket" || fail "WebSocket: $W"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$URL/metrics")" = 404 ] && ok "metricile nu se vad din afara" || fail "metricile se vad din afara"
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/api/emergency-stop")" = 401 ] && ok "administrarea cere token" || fail "administrarea nu cere token"
# proba de mai jos apasa oprirea de urgenta si apoi reporneste: pe un sistem in LIVE sau oprit de siguranta ar strica starea lui
STATE=$(curl -fsS "$URL/api/overview"); if echo "$STATE" | grep -q '"mode":"LIVE"' || echo "$STATE" | grep -qE '"(emergencyStop|open)":true'; then fail "motorul este in LIVE sau oprit de siguranta; restul verificarilor se fac numai in simulare"; fi
T=$(grep '^ADMIN_TOKEN=' .env | cut -d= -f2); C() { curl -fsS -X "$1" -H "authorization: Bearer $T" "$URL$2"; }
C POST /api/emergency-stop | grep -q '"emergencyStop":true' && C POST /api/resume | grep -q '"emergencyStop":false' && ok "oprirea de urgenta si repornirea functioneaza" || fail "oprirea de urgenta"
G=""; for i in $(seq 20); do G=$(docker compose exec -T backend node -e 'fetch("http://127.0.0.1:4000/api/live/checklist").then((r) => r.json()).then((x) => console.log(x.items.filter((i) => i.ok).map((i) => i.id).join(" ")))' | tr -d '\r'); [[ " $G " == *" addresses "* ]] && break; sleep 3; done
MISSING=""; for id in network tests addresses services breaker; do [[ " $G " == *" $id "* ]] || MISSING="$MISSING $id"; done
[ -z "$MISSING" ] && ok "in lista LIVE trec verificarile care nu tin de contract, portofel si audit: $G" || fail "in lista LIVE nu trec:$MISSING"
R=$(curl -s -X POST -H "authorization: Bearer $T" -H 'content-type: application/json' -d '{"phrase":"proba, fara fraza de confirmare"}' "$URL/api/live/activate"); echo "$R" | grep -q '"items"' && ! echo "$R" | grep -q '"mode":"LIVE"' && ok "LIVE este refuzat fara fraza de confirmare" || fail "LIVE nu a fost refuzat: $R"
if [ -n "$(docker compose --profile monitorizare ps -q prometheus 2>/dev/null)" ]; then
  P=""; for i in $(seq 30); do P=$(docker compose exec -T proxy wget -qO- 'http://prometheus:9090/api/v1/query?query=zyp_scans_total' 2>/dev/null || true); echo "$P" | grep -q '"value"' && break; sleep 3; done
  echo "$P" | grep -q '"value"' && ok "Prometheus citeste metricile motorului" || fail "Prometheus nu citeste motorul: $P"
else echo "    Prometheus nu este pornit (docker compose --profile monitorizare up -d)"; fi
docker compose exec -T backup sh /scripts/backup.sh && F=$(docker compose exec -T backup sh -c 'ls -t /backups/*.dump | head -1' | tr -d '\r') && ok "copie de siguranta: $F" || fail "copia de siguranta"
BEFORE=$(docker compose exec -T postgres psql -U zyp -tAc 'select count(*) from system_events'); docker compose stop backend > /dev/null 2>&1
docker compose exec -T postgres psql -U zyp -qc 'truncate system_events'; docker compose exec -T backup sh /scripts/restore.sh "$F" > /dev/null
AFTER=$(docker compose exec -T postgres psql -U zyp -tAc 'select count(*) from system_events'); [ "$AFTER" -gt 0 ] && ok "refacere din copie: $AFTER evenimente la loc (erau $BEFORE)" || fail "refacerea nu a adus datele inapoi"
docker compose start backend > /dev/null 2>&1; for i in $(seq 40); do curl -fsS "$URL/health" 2>/dev/null | grep -q '"ok":true' && break; sleep 3; done; curl -fsS "$URL/health" | grep -q '"ok":true' && ok "motorul porneste dupa refacere" || fail "motorul nu porneste dupa refacere"
