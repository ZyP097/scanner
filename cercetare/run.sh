#!/bin/bash
# Runda 1: scannerul vechi neschimbat, numai pe Arbitrum, cu setul lui cel mai larg si separat in modul rapid; plus o sonda pentru schimburile care ii lipsesc
set -uo pipefail
cd "$(dirname "$0")/.."
node cercetare/sonda.mjs > /tmp/sonda.txt 2>&1 &
S=$!
WIDE=1 NETS=arb MINUTES=${MIN:-24} SELFTEST=1 node agent.mjs /tmp/larg.json > /tmp/larg.log 2>&1 &
A=$!
sleep 5
WIDE=0 NETS=arb MINUTES=${MIN:-24} SELFTEST=1 node agent.mjs /tmp/rapid.json > /tmp/rapid.log 2>&1 &
B=$!
wait $S; cat /tmp/sonda.txt
wait $A $B
tail -4 /tmp/larg.log | cut -c1-1500; tail -4 /tmp/rapid.log | cut -c1-1500
node cercetare/arata.mjs /tmp/larg.json larg
node cercetare/arata.mjs /tmp/rapid.json rapid
