# pasii rularii curente
mkdir -p $P/test/cercetare && cp cercetare/test/*.ts $P/test/cercetare/
(cd $P && timeout 60 npx hardhat test mocha test/cercetare/prototip.test.ts 2>&1 | grep -E "✔|passing|failing|Error|[0-9]+\)" ) || echo "test local: esuat"
(cd $P && ARBITRUM_FORK_RPC_URL=http://127.0.0.1:8599 timeout 240 npx hardhat test mocha test/cercetare/prototip-fork.test.ts 2>&1 | grep -v -i "warning\|tstore\|-->\|^ *|\|^$" | tail -40 ) || echo "test pe fork: esuat"
$T cercetare/surse.ts || echo "surse: esuat"
MINUTES=27 LABEL="live 1" GAPS_SHOWN=60 $T cercetare/masoara.ts || echo "masoara: esuat"
timeout 150 $T cercetare/arhiva.ts || echo "arhiva: esuat"
