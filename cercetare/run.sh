#!/bin/bash
# Arbitrajele reale de pe Arbitrum One. Ruleaza in GitHub Actions, din radacina proiectului. Numai citire: nicio cheie, nicio tranzactie.
set -uo pipefail
cd "$(dirname "$0")/.."
node cercetare/sonda.mjs
