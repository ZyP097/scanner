#!/bin/bash
# Lichidarile Aave V3 pe Arbitrum One. Ruleaza in GitHub Actions, din radacina proiectului. Numai citire: nicio cheie, nicio tranzactie.
#   lichidari.mjs   prima masuratoare: gaseste toate evenimentele, fiecare bucata citita de doua servere (rezultatul: evenimente.json.gz)
#   valoare.mjs     a doua: valoarea, taxele, viteza, concurenta
set -euo pipefail
MINUTES=30 node cercetare/valoare.mjs
