// Rezumatul unei rulari in simulare, din fisierele salvate de backend.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2], read = (n) => { const f = join(dir, `${n}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; };
const o = read("overview"), m = read("market"), opp = read("opportunities") ?? [], ai = read("ai"), a = read("analytics"), ev = read("events") ?? [];
if (!o) { console.error("Lipseste overview.json: motorul nu a pornit"); process.exit(1); }
console.log("Stare:", JSON.stringify(o.status));
console.log("Scanner:", JSON.stringify(o.scanner), "| bloc", o.scanner.block, "| gas", o.gas.gwei, "gwei | adrese", o.addresses && `${o.addresses.confirmed}/${o.addresses.total}`);
console.log("Aave:", JSON.stringify(o.aaveLiquidity), "| preturi", o.prices.map((p) => `${p.symbol} ${p.usd}`).join(", "));
console.log("Servere:", o.rpc.map((r) => `${r.host} ${r.ok ? "da" : "nu"} ${r.latencyMs} ms, ${r.requests} cereri${r.lastError ? `, ${r.lastError.slice(0, 60)}` : ""}`).join(" | "));
if (o.headStream) console.log("WebSocket:", JSON.stringify(o.headStream));
for (const [why, n] of Object.entries(o.scanner.quoteFailures ?? {}).slice(0, 16)) console.log(`  cotatie esuata x${n}: ${why}`);
console.log("\nPiata, cele mai bune trasee (cotatii exacte):");
for (const r of m.rows.slice(0, 12)) console.log(`  ${r.netProfitUsd.toFixed(4)} $ net | ${r.differenceBps.toFixed(2)} bps | suma ${r.amount.toPrecision(4)} ${r.assetSymbol} | gas ${r.estimatedGasUsd?.toFixed(4)} | Aave ${r.flashLoanFeeUsd.toFixed(4)} | lichiditate ${Math.round(r.liquidityUsd)} | volum ${r.volumeUsd === null ? "?" : Math.round(r.volumeUsd)} | ${r.status} | ${r.path}`);
console.log(`\nOportunitati: ${opp.length}`);
for (const x of opp.slice(0, 15)) console.log(`  ${x.status} ${x.costs.netProfitUsd.toFixed(4)} $ (${x.amount.toPrecision(4)} ${x.asset}) scor ${x.risk.score} | ${x.path} | ${x.risk.reasons.join("; ").slice(0, 200)}`);
console.log("\nAnalizator:", ai.status, "| observatii", ai.observations, "| volatilitate", ai.volatilityBpsPerMin, "|", JSON.stringify(ai.byDex.slice(0, 6)));
console.log("Analiza:", JSON.stringify(a?.simulation), "| LIVE", JSON.stringify(a?.live));
console.log("Evenimente:", ev.slice(0, 12).map((e) => `${e.type}: ${e.message}`).join("\n  "));
