#!/bin/bash
# Rundele 2-3: scannerul extins (toate fondurile active, plus DEX-urile pe care cel vechi nu le vede) si recensamantul arbitrajelor deja facute.
# Runda 1 (scannerul vechi neschimbat pe setul lui larg si sonda) este in istoricul ramurii.
set -uo pipefail
cd "$(dirname "$0")/.."
ORE=${ORE:-12} PAS=100 timeout 1200 node cercetare/arbitraje.mjs > /tmp/arb.txt 2>&1 &
C=$!
MIN=${MIN:-28} LISTA=1 COADA=45000 timeout 2160 node cercetare/nou.mjs > /tmp/nou.txt 2>&1 &
N=$!
wait $C; echo "=== RECENSAMANT cod $?"; cat /tmp/arb.txt
wait $N; echo "=== SCANNER cod $?"; cat /tmp/nou.txt
# aceeasi fereastra de timp ca scannerul: ce s-a luat cu adevarat, ca sa vedem cat a vazut el
ORE=0.62 PAS=50 TOATE=0.62 timeout 240 node cercetare/arbitraje.mjs > /tmp/arb2.txt 2>&1; echo "=== FEREASTRA cod $?"; grep -E '^(#|R |ARB|PRIOR|  verif|CU IMPR|D |TRIMIT)' /tmp/arb2.txt
