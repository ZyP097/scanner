// verificare unica, doar citire: cat a castigat de fapt botul care a luat ocaziile mari de pe BNB Chain si cat a platit
import fs from "node:fs";
const hx=n=>"0x"+n.toString(16),low=a=>(a||"").toLowerCase();
const all=await (await fetch("https://chainlist.org/rpcs.json")).json();
let urls=[...new Set(all.find(c=>c.chainId===56).rpc.map(r=>r.url||r).filter(u=>/^https:\/\/[^$]+$/.test(u)))];
async function call(u,m,p,t=9000){const r=await fetch(u,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:m,params:p}),signal:AbortSignal.timeout(t)});const j=await r.json();if(j.error)throw Error(JSON.stringify(j.error).slice(0,160));if(j.result==null)throw Error("gol");return j.result}
const live=(await Promise.all(urls.map(async u=>{const t=Date.now();try{await call(u,"eth_blockNumber",[],4000);return{u,t:Date.now()-t}}catch{return null}}))).filter(Boolean).sort((a,b)=>a.t-b.t);urls=live.map(o=>o.u);
async function any(m,p,ok=()=>true){let e;for(const u of urls){try{const r=await call(u,m,p);if(ok(r))return r}catch(x){e=x}}throw e||Error("nimeni")}
const T="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",WB="0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c",WD="0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65";
const sym=new Map();async function S(a){if(sym.has(a))return sym.get(a);let v=[a.slice(0,8),18];try{const [s,d]=await Promise.all([any("eth_call",[{to:a,data:"0x95d89b41"},"latest"]),any("eth_call",[{to:a,data:"0x313ce567"},"latest"])]);v=[Buffer.from(s.slice(130),"hex").toString().replace(/[^\x21-\x7e]/g,"")||a.slice(0,8),Number(d)]}catch{}sym.set(a,v);return v}
const bal=async(a,n)=>{try{return Number(BigInt(await any("eth_getBalance",[a,hx(n)])))/1e18}catch{return NaN}};
async function show(h,full){
  const rc=await any("eth_getTransactionReceipt",[h]),tx=await any("eth_getTransactionByHash",[h]);const net=new Map();
  for(const l of rc.logs)if(l.topics[0]===T&&l.topics.length===3){const t=low(l.address),a="0x"+l.topics[1].slice(26),b="0x"+l.topics[2].slice(26),v=Number(BigInt(l.data));for(const [w,q] of [[a,-v],[b,v]]){const k=w+t;net.set(k,(net.get(k)||0)+q)}}
  console.log(`  tx ${h.slice(0,14)} poz ${Number(rc.transactionIndex)} de la ${low(tx.from).slice(0,12)} la ${low(tx.to||"").slice(0,12)} stare ${rc.status} gas ${Number(rc.gasUsed)} pret ${(Number(rc.effectiveGasPrice)/1e9).toFixed(3)} gwei trimis ${Number(BigInt(tx.value))/1e18} BNB, loguri ${rc.logs.length}`);
  if(full){const who=[low(tx.to),low(tx.from)];for(const [k,v] of net)if(who.includes(k.slice(0,42))){const [s,d]=await S(k.slice(42));if(Math.abs(v)/10**d>1e-9)console.log(`     ${k.slice(0,42)===who[0]?"contract":"expeditor"} ${s} ${(v/10**d).toPrecision(8)}`)}}
  return{rc,tx};
}
for(const c of JSON.parse(fs.readFileSync("cases.json"))){
  console.log(`\nCAZ bloc ${c.n}, castig simulat ${c.net.toFixed(2)} $, suma ${c.x.toFixed(4)} BNB`);
  const {rc,tx}=await show(c.tx,true),n=Number(rc.blockNumber),bl=await any("eth_getBlockByNumber",[hx(n),true]);
  console.log("  bloc castigator",n,"(+"+(n-c.n)+")","validator",low(bl.miner),"tranzactii",bl.transactions.length);
  for(const [who,a] of [["contractul",low(tx.to)],["expeditorul",low(tx.from)]]){const [b0,b1]=await Promise.all([bal(a,n-1),bal(a,n)]);console.log(`  sold BNB ${who}: ${b0} -> ${b1} (${(b1-b0).toFixed(6)})`)}
  const from=low(tx.from),i=Number(rc.transactionIndex);
  for(const t of bl.transactions){const k=Number(t.transactionIndex);if(Math.abs(k-i)<=3||low(t.from)===from||(t.input==="0x"&&k<i+6))console.log(`   poz ${k} ${low(t.from).slice(0,12)} -> ${low(t.to||"creare").slice(0,12)} ${(Number(BigInt(t.value))/1e18).toFixed(6)} BNB, gas ${(Number(t.gasPrice)/1e9).toFixed(3)} gwei, date ${t.input.length/2-1}`)}
  // cine a mai trecut prin fondurile acestea: in blocul vazut (cine a facut diferenta) si in urmatoarele 3 (cine a concurat)
  const pools=c.legs.map(l=>"0x"+l.p);
  const L=await any("eth_getLogs",[{fromBlock:hx(c.n-2),toBlock:hx(c.n+3),address:pools}],Array.isArray),seen=new Map();
  for(const l of L){const k=l.transactionHash;if(!seen.has(k))seen.set(k,{n:Number(l.blockNumber),i:Number(l.transactionIndex),p:new Set()});seen.get(k).p.add(pools.indexOf(low(l.address))+1)}
  console.log("  tranzactii prin cele 3 fonduri, blocurile -2..+3:",seen.size);
  for(const [h,o] of [...seen].slice(0,45)){const r=await any("eth_getTransactionByHash",[h]);console.log(`     bloc ${o.n-c.n>=0?"+":""}${o.n-c.n} poz ${o.i} fonduri ${[...o.p].sort().join()} ${low(r.from).slice(0,12)} -> ${low(r.to||"").slice(0,12)} gas ${(Number(r.gasPrice)/1e9).toFixed(3)} ${h.slice(0,12)}`)}
}
