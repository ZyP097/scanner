#!/bin/bash
# Cercetare: imprumut fara comision pe Arbitrum One. Ruleaza in GitHub Actions, din radacina proiectului. Numai citire.
set -euo pipefail
P=ZyP-ETH-Arbitrage-PRO
# contractele de cercetare se compileaza langa cele ale proiectului, dar nu fac parte din el
mkdir -p $P/contracts/cercetare && cp cercetare/contracts/*.sol $P/contracts/cercetare/
(cd $P && npx hardhat build --quiet 2>&1 | grep -E "Compiled|rror" || true)
ln -sfn ../$P/node_modules cercetare/node_modules
T="$P/node_modules/.bin/tsx"
source cercetare/pasi.sh
