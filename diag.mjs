// verificare unica, doar citire: fondul v4 USDT/USDC cu taxa 0 de pe BNB Chain
import fs from "node:fs";
const N=142157468,PM="0x28e2ea090877bf75740558f6bfb36a5ffee9e9df",POSM="0x7a4a5c919ae2541aed11041a1aeee68f1287f95b",VIEW="0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4",QUOTER="0x9f75dd27d6664c475b90e105573e550ff69437b0";
const USDT="55d398326f99059ff775485246999027b3197955",USDC="8ac76a51cc950d9822d68b83fe1ad97b32cd580d";
const hx=n=>"0x"+n.toString(16),pad=n=>BigInt(n).toString(16).padStart(64,"0");
const all=await (await fetch("https://chainlist.org/rpcs.json")).json();
let urls=[...new Set(all.find(c=>c.chainId===56).rpc.map(r=>r.url||r).filter(u=>/^https:\/\/[^$]+$/.test(u)))];
async function call(u,m,p,t=9000){const r=await fetch(u,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:m,params:p}),signal:AbortSignal.timeout(t)});const j=await r.json();if(j.error)throw Error(JSON.stringify(j.error).slice(0,230));if(j.result==null)throw Error("gol");return j.result}
async function any(m,p,ok=()=>true){let e;for(const u of urls){try{const r=await call(u,m,p);if(ok(r))return r}catch(x){e=x}}throw e||Error("nimeni")}
const live=(await Promise.all(urls.map(async u=>{const t=Date.now();try{const n=Number(await call(u,"eth_blockNumber",[],4000));return{u,n,t:Date.now()-t}}catch{return null}}))).filter(Boolean).sort((a,b)=>a.t-b.t);
urls=live.map(o=>o.u);const head=Math.max(...live.map(o=>o.n));console.log("servere vii",urls.length,"bloc",head);
const arch=(await Promise.all(urls.map(async u=>{try{const r=await call(u,"eth_getBalance",["0x"+USDT,hx(N)],6000);return u}catch{return null}}))).filter(Boolean);console.log("servere care stiu blocul",N,":",arch.map(u=>new URL(u).host).join(" ")||"niciunul");
const S4="0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f",s=v=>Number(BigInt.asIntN(256,BigInt("0x"+v)))/1e18;
const ids=JSON.parse(fs.readFileSync("ids.json"));
for(const id of ids){
  let k;try{k=(await any("eth_call",[{to:POSM,data:"0x86b6be7d"+id.slice(0,50).padEnd(64,"0")},"latest"])).slice(2)}catch(e){continue}
  const c0=k.slice(24,64),c1=k.slice(88,128);if(!(c0===USDT&&c1===USDC))continue;
  const fee=parseInt(k.slice(128,192),16),sp=parseInt(k.slice(250,256),16),hooks=k.slice(280,320);
  const [sl,lq]=await Promise.all([any("eth_call",[{to:VIEW,data:"0xc815641c"+id},"latest"]),any("eth_call",[{to:VIEW,data:"0xfa6793d5"+id},"latest"])]);
  const q=Number(BigInt("0x"+sl.slice(2,66)))/2**96;
  console.log("\nFOND",id,"taxa",fee,"pas",sp,"hook",hooks,"\n  pret USDC/USDT",(q*q).toFixed(6),"lichiditate",Number(BigInt(lq)).toPrecision(4),"taxa lp",parseInt(sl.slice(2+192,2+256),16),"taxa protocol",parseInt(sl.slice(2+128,2+192),16));
  // cotatie oficiala (Quoter Uniswap), cu expeditori si pret de gas diferite
  const amt=5n*10n**18n,mk=z=>"0xaa9d21cb"+pad(32)+k.slice(0,320)+pad(z?1:0)+pad(amt)+pad(256)+pad(0);
  const who=[["zero, gas 0",{}],["obisnuit, gas 0",{from:"0x7d3a1c5e92b04f68d1e7a3c4b5f60829d4e1c7a6"}],["obisnuit, gas real",{from:"0x7d3a1c5e92b04f68d1e7a3c4b5f60829d4e1c7a6",gasPrice:"0x2faf080"}],["zero, gas real",{gasPrice:"0x2faf080"}]];
  for(const [tag,srv] of [["latest",urls],...(arch.length?[[hx(N),arch]]:[])])for(const z of [false,true]){
    const o=[];for(const [n,f] of who){let r;for(const u of srv.slice(0,4)){try{r=Number(BigInt((await call(u,"eth_call",[{to:QUOTER,data:mk(z),...f},tag])).slice(0,66)))/1e18;break}catch(e){r=e.message.slice(0,150)}}o.push(n+": "+r)}
    console.log("  ",tag==="latest"?"acum":"atunci",z?"5 USDT -> USDC":"5 USDC -> USDT",o.join(" | "));
  }
  let L=[];for(let a=N-400;a<N+1000;a+=200){try{L.push(...await any("eth_getLogs",[{fromBlock:hx(a),toBlock:hx(a+199),address:PM,topics:[S4,"0x"+id]}],Array.isArray))}catch(e){console.log("  loguri",a,e.message.slice(0,90))}}
  console.log("  schimburi reale in 1400 de blocuri:",L.length);
  for(const l of L.slice(0,25)){const d=l.data.slice(2),a0=s(d.slice(0,64)),a1=s(d.slice(64,128));console.log("     bloc",Number(l.blockNumber)-N,"USDT",a0.toPrecision(6),"USDC",a1.toPrecision(6),"raport",(-a0/a1).toFixed(5),"taxa",parseInt(d.slice(320,384),16),"router 0x"+l.topics[2].slice(26,40),l.transactionHash.slice(0,14))}
}
