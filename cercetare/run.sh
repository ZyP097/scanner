#!/bin/bash
# Lichidarile Aave V3 pe Arbitrum One. Ruleaza in GitHub Actions, din radacina proiectului. Numai citire: nicio cheie, nicio tranzactie.
set -euo pipefail
DAYS=30 MINUTES=16 node cercetare/lichidari.mjs
