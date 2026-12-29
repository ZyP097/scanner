#!/bin/bash
# Runda 3: intai recensamantul arbitrajelor din ultimele 48 de ore (da si lista completa a fondurilor active), apoi scannerul extins pe toate aceste fonduri,
# apoi reluarea exacta a arbitrajelor facute, pe starea de acum 1...400 de blocuri. Rundele 1 si 2 sunt in istoricul ramurii.
set -uo pipefail
cd "$(dirname "$0")/.."
ORE=${ORE:-48} PAS=100 CHITANTE=2500 IESIRE=/tmp/arbs48.json timeout 300 node cercetare/arbitraje.mjs > /tmp/arb.txt 2>&1; echo "=== RECENSAMANT cod $?"
grep -vE '^S ' /tmp/arb.txt
FONDURI=/tmp/arbs48.json MIN=${MIN:-22} PAUZA=450 COADA=45000 RELUARE=0.42 LIMITA=1920 timeout 2010 node cercetare/nou.mjs > /tmp/nou.txt 2>&1; echo "=== SCANNER cod $?"; cat /tmp/nou.txt
