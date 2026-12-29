#!/bin/bash
# Lichidarile Aave V3 pe Arbitrum One. Ruleaza in GitHub Actions, din radacina proiectului. Numai citire: nicio cheie, nicio tranzactie.
#   lichidari.mjs   prima masuratoare: gaseste toate evenimentele, fiecare bucata citita de doua servere (rezultatul: evenimente.json.gz)
#   valoare.mjs     a doua: valoarea, taxele, viteza, concurenta
#   preturi.mjs     a treia: preturile la bloc si incercarile din primele blocuri dupa fiecare declansare
set -euo pipefail
MINUTES=25 node cercetare/preturi.mjs
