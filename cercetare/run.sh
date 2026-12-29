#!/bin/bash
# Arbitrajele reale de pe Arbitrum One. Ruleaza in GitHub Actions, din radacina proiectului. Numai citire: nicio cheie, nicio tranzactie.
set -uo pipefail
cd "$(dirname "$0")/.."
export OUT=/tmp/date.txt; : > "$OUT"
timeout 300 node cercetare/sonda.mjs
cat "$OUT"
