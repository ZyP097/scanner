#!/bin/bash
# Arbitrajele reale de pe Arbitrum One. Ruleaza in GitHub Actions, din radacina proiectului. Numai citire: nicio cheie, nicio tranzactie.
set -uo pipefail
cd "$(dirname "$0")/.."
export OUT=/tmp/date.txt; : > "$OUT"
SCAN=${SCAN:-18} TOTAL=${TOTAL:-34} timeout 2280 node --max-old-space-size=11000 cercetare/colecteaza.mjs
cat "$OUT"
