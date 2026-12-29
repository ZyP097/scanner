#!/bin/bash
# Analiza statica cu Slither (pip install slither-analyzer). Constatarile analizate deja sunt in security/slither.db.json,
# fiecare cu motivul ei; orice constatare noua opreste scriptul.
set -uo pipefail
cd "$(dirname "$0")/.."; SOLC=${SOLC_PATH:-solc}; bad=0
for c in ZyPArbitrage UniswapAdapter CamelotAdapter; do
  if slither "contracts/$c.sol" --solc "$SOLC" --solc-remaps "@openzeppelin/=node_modules/@openzeppelin/" --solc-args "--evm-version cancun --optimize --optimize-runs 2000 --allow-paths ." \
    --filter-paths node_modules --exclude-informational --exclude-optimization --triage-database security/slither.db.json ${JSON_DIR:+--json "$JSON_DIR/$c.json"}; then echo "$c: nicio constatare noua"; else bad=1; fi
done
exit $bad
