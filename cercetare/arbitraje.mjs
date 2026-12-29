// Recensamantul arbitrajelor deja facute pe Arbitrum One: citeste TOATE evenimentele de schimb din ultimele ORE ore si gaseste tranzactiile
// care au pornit si au ajuns la acelasi token cu castig. Arata unde se repeta diferentele, cat aduc, cat au stat deschise si cine le ia. Numai citire.
//   ORE=3 node cercetare/arbitraje.mjs
import {id,sel,XT} from "./motor.js";
import fs from "node:fs";
import {FAC,BAZA_T as BT,BAZA_D as BD} from "./dex.mjs";
const HOURS=Number(process.env.ORE||3),STEP=Number(process.env.PAS||40),T0=Date.now(),log=(...a)=>console.log("#",((Date.now()-T0)/1000).toFixed(0)+"s",...a),wait=ms=>new Promise(f=>setTimeout(f,ms));
const hx=v=>BigInt(v).toString(16).padStart(64,"0"),pad=a=>a.padStart(64,"0"),W=(h,i)=>{const s=h.slice(64*i,64*i+64);return s?BigInt("0x"+s):0n},I=(h,i)=>BigInt.asIntN(256,W(h,i)),A=(h,i)=>h.slice(64*i+24,64*i+64),I128=v=>BigInt.asIntN(128,v),r4=(v,n=4)=>+Number(v).toPrecision(n);
const WETH="82af49447d8a07e3bd95bd0d56f35241523fbab1",ZERO="0".repeat(40),NAT="e".repeat(40),PM="360e68faccca8ca495c1b759fd9eee466db9fb32",POSM="d88f38f930b7952f2db2432cb002e7abbf3dd869",V2V="ba12222222228d8ba445958a75a0704d566bf2c8",V3V="ba1333333333a1ba1108e8412f11850a5c319ba9",MC="ca11bde05977b3631167028862be2a173976ca11",N=t=>t===ZERO||t===NAT?WETH:t;
const T={v4:"Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)",v2:"Swap(address,uint256,uint256,uint256,uint256,address)",v3:"Swap(address,address,int256,int256,uint160,uint128,int24)",cake:"Swap(address,address,int256,int256,uint160,uint128,int24,uint128,uint128)",sol:"Swap(address,address,uint256,uint256,uint256,uint256)"};
const TOP=new Map([...Object.entries(T).map(([k,t])=>["0x"+id(t),k]),["0x121cb44ee54098b1a04743c487e7460d8dd429b27f88b1f4d4767396e1a59f79","v3"],...Object.entries(XT).flatMap(([k,l])=>l.map((t,i)=>["0x"+id(t),k==="integral"?"v3":k==="curve"&&i===3?"curveU":k]))]);
const URLS=["https://arb1.arbitrum.io/rpc","https://arbitrum.drpc.org","https://arbitrum-one-rpc.publicnode.com","https://arbitrum-one.public.blastapi.io","https://arbitrum-one.rpc.sentio.xyz","https://arbitrum-one-public.nodies.app","https://rpc-arbitrum.blockmachine.io","https://arbitrum-one-rpc.blockreq.com/v1/rpc/public","https://arbitrum.gateway.tenderly.co","https://api.zan.top/arb-one","https://arbitrum.rpc.subquery.network/public"];
const S=URLS.map(u=>({u,off:0,bad:0,ok:0}));
async function call(s,method,params,ms=20000){const r=await fetch(s.u,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error("HTTP "+r.status);const j=await r.json();if(j.error||j.result===undefined||j.result===null)throw Error(j.error?.message||"gol");return j.result}
let turn=0;async function rpc(method,params,list=S,tries=14){let err;for(let k=0;k<tries;k++){const now=Date.now(),up=list.filter(s=>s.off<now),l=up.length?up:list,s=l[turn++%l.length];try{const r=await call(s,method,params);s.ok++;s.bad=0;return r}catch(e){err=e;if(/more than|too many|limit exceeded|range|size exceeded|10000|response too large/i.test(e.message)&&method==="eth_getLogs"&&!/rate|429|second/i.test(e.message)){e.big=true;s.bigs=(s.bigs||0)+1;if(s.bigs>3)throw e}s.bad++;s.off=Date.now()+Math.min(20000,300*2**s.bad);if(!up.length)await wait(500)}}throw err}
async function multi(calls,size=250){const out=Array(calls.length).fill(null),parts=[];for(let i=0;i<calls.length;i+=size)parts.push(i);let q=0;await Promise.all(Array.from({length:4},async()=>{while(q<parts.length){const o=parts[q++],c=calls.slice(o,o+size);let head="",body="",off=c.length*32;for(const [to,d] of c){const len=d.length/2,t=pad(to)+hx(1)+hx(96)+hx(len)+d.padEnd(Math.ceil(len/32)*64,"0");head+=hx(off);body+=t;off+=t.length/2}
  const a=(await rpc("eth_call",[{to:"0x"+MC,data:"0x82ad56cb"+hx(32)+hx(c.length)+head+body},"latest"])).slice(130);for(let k=0;k<c.length;k++){const z=a.slice(Number(W(a,k))*2),len=Number(W(z,2));out[o+k]=W(z,0)&&len?z.slice(192,192+len*2):null}}}));return out}
const adr=h=>h&&h.length>=64?h.slice(24,64):null;
const text=h=>{if(!h)return"?";const s=h.length>=128&&W(h,0)===32n?h.slice(128,128+Number(W(h,1))*2):h.slice(0,64);return Buffer.from(s,"hex").toString().replace(/[^\x21-\x7e]/g,"").slice(0,12)||"?"};

// ---------- 1. evenimentele ----------
const head=Number(await rpc("eth_blockNumber",[],S.slice(0,3)))-20,b1=await rpc("eth_getBlockByNumber",["0x"+head.toString(16),false]),b0=await rpc("eth_getBlockByNumber",["0x"+(head-14400).toString(16),false]),BLOCK=(Number(b1.timestamp)-Number(b0.timestamp))*1000/14400,from=head-Math.round(HOURS*3.6e6/BLOCK),topics=[[...TOP.keys()]],h=x=>"0x"+x.toString(16);
const good=[];await Promise.all(S.map(async s=>{try{const l=await call(s,"eth_getLogs",[{fromBlock:h(head-STEP),toBlock:h(head-1),topics}],12000);s.n=l.length;good.push(s)}catch(e){s.why=e.message.slice(0,60)}}));
const most=Math.max(0,...good.map(s=>s.n)),L=good.filter(s=>s.n===most);log("bloc",head,"durata unui bloc",BLOCK.toFixed(1),"ms; servere care dau evenimentele:",S.map(s=>new URL(s.u).host+"="+(s.n??s.why)).join(", "));
if(!L.length)throw Error("niciun server nu da evenimentele");
const sw=[],raw={},trim=new Map();let logs=0,lost=0;const jobs=[];for(let a=from;a<head;a+=STEP)jobs.push([a,Math.min(head-1,a+STEP-1)]);let q=0;
function take(l){ // -> [tx, bloc, index, cheia fondului, tip, delta token0, delta token1] din punctul de vedere al fondului; la unele tipuri tokenurile sunt chiar in eveniment
  const k=TOP.get(l.topics[0]);if(!k)return;const d=l.data.slice(2),a=l.address.slice(2).toLowerCase();let e;
  switch(k){
    case"v4":if(a!==PM)return;e=[l.topics[1].slice(2),-I(d,0),-I(d,1)];break;
    case"v3":case"cake":e=[a,I(d,0),I(d,1)];break;
    case"v2":case"sol":e=[a,W(d,0)-W(d,2),W(d,1)-W(d,3)];break;
    case"metric":e=[a,I128(W(d,1)>>128n),I128(W(d,1))];break;
    case"fluid":{const z=W(d,0)===1n;e=[a,z?W(d,1):-W(d,2),z?-W(d,2):W(d,1)];break}
    case"lb":{const i=W(d,1),o=W(d,2),m=(1n<<128n)-1n;e=[a,(i&m)-(o&m),(i>>128n)-(o>>128n)];break}
    case"mav":{const z=W(d,3)===1n;e=[a,z?W(d,6):-W(d,7),z?-W(d,7):W(d,6)];break}
    case"curve":{const s=Number(W(d,0)),b=Number(W(d,2));e=[a+"-"+Math.min(s,b)+"-"+Math.max(s,b),s<b?W(d,1):-W(d,3),s<b?-W(d,3):W(d,1)];break}
    case"curveU":e=[a+"-u",1n,1n];break;
    case"woo":{const x=l.topics[1].slice(26),y=l.topics[2].slice(26);e=[a,W(d,0),-W(d,1),x,y];break}
    case"dodo":e=[a,W(d,2),-W(d,3),A(d,0),A(d,1)];break;
    case"wombat":e=[a,W(d,2),-W(d,3),A(d,0),A(d,1)];break;
    case"bal2":if(a!==V2V)return;e=[l.topics[1].slice(2),W(d,0),-W(d,1),l.topics[2].slice(26),l.topics[3].slice(26)];break;
    case"bal3":if(a!==V3V)return;e=[l.topics[1].slice(26),W(d,0),-W(d,1),l.topics[2].slice(26),l.topics[3].slice(26)];break;
  }
  raw[k]=(raw[k]||0)+1;if(k==="metric"||k==="woo")trim.set(l.transactionHash+Number(l.logIndex),k==="metric"?l.topics[1].slice(26):A(d,2));sw.push([l.transactionHash,Number(l.blockNumber),Number(l.logIndex),e[0],k,e[1],e[2],e[3],e[4]]);
}
async function grab(a,b){try{const l=await rpc("eth_getLogs",[{fromBlock:h(a),toBlock:h(b),topics}],L);logs+=l.length;for(const x of l)take(x)}catch(e){if(b>a){const m=(a+b)>>1;await grab(a,m);await grab(m+1,b)}else lost++}}
await Promise.all(Array.from({length:Math.min(10,3*L.length)},async()=>{while(q<jobs.length){const [a,b]=jobs[q++];await grab(a,b);if(q%300===0)log("evenimente",q+"/"+jobs.length,logs)}}));
sw.sort((x,y)=>x[1]-y[1]||x[2]-y[2]);const hours=(head-from)*BLOCK/3.6e6;log("schimburi",sw.length,"in",hours.toFixed(2),"ore; blocuri pierdute",lost,JSON.stringify(raw),"servere",L.map(s=>new URL(s.u).host+" "+s.ok).join(", "));

// ---------- 2. fondurile si tokenurile ----------
const pools=new Map();for(const s of sw)if(!pools.has(s[3]))pools.set(s[3],{k:s[4],key:s[3],t0:s[7],t1:s[8]});
const P=[...pools.values()],by=k=>P.filter(p=>k.includes(p.k));
{const l=by(["v2","v3","cake","sol"]),r=await multi(l.flatMap(p=>[[p.key,"0dfe1681"],[p.key,"d21220a7"],[p.key,"c45a0155"]]));l.forEach((p,i)=>{p.t0=adr(r[3*i]);p.t1=adr(r[3*i+1]);p.f=adr(r[3*i+2])})}
{const l=by(["v4"]),r=await multi(l.map(p=>[POSM,"86b6be7d"+p.key.slice(0,50).padEnd(64,"0")]));l.forEach((p,i)=>{const z=r[i];if(z&&z.length>=320&&W(z,3)){p.t0=A(z,0);p.t1=A(z,1);p.fee=Number(W(z,2));p.hook=A(z,4)}});
  const un=l.filter(p=>!p.t0),INIT="0x"+id("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)");let got=0;for(let i=0;i<Math.min(un.length,400);i+=50)try{for(const g of await rpc("eth_getLogs",[{address:"0x"+PM,topics:[INIT,un.slice(i,i+50).map(p=>"0x"+p.key)],fromBlock:"0x0",toBlock:h(head)}],S,8)){const p=pools.get(g.topics[1].slice(2));if(p){p.t0=g.topics[2].slice(26);p.t1=g.topics[3].slice(26);p.fee=Number(W(g.data.slice(2),0));p.hook=A(g.data.slice(2),2);got++}}}catch(e){if(i===0)log("Initialize",e.message.slice(0,80))}
  log("fonduri V4",l.length,"fara cheie in PositionManager",un.length,"gasite din evenimente",got)}
{const l=by(["metric"]),r=await multi(l.map(p=>[p.key,sel("getImmutables()")]));l.forEach((p,i)=>{if(r[i]){p.t0=A(r[i],1);p.t1=A(r[i],2)}})}
{const l=by(["fluid"]);if(l.length){const z=(await rpc("eth_call",[{to:"0xb8f526718ff58758e256d9ad86bc194a9ff5986d",data:"0x"+sel("getAllPools()")},"latest"])).slice(2);for(let i=0;i<Number(W(z,1));i++){const p=pools.get(A(z,2+4*i));if(p){p.t0=A(z,3+4*i);p.t1=A(z,4+4*i)}}}}
{const l=by(["lb"]),r=await multi(l.flatMap(p=>[[p.key,sel("getTokenX()")],[p.key,sel("getTokenY()")]]));l.forEach((p,i)=>{p.t0=adr(r[2*i]);p.t1=adr(r[2*i+1])})}
{const l=by(["mav"]),r=await multi(l.flatMap(p=>[[p.key,sel("tokenA()")],[p.key,sel("tokenB()")]]));l.forEach((p,i)=>{p.t0=adr(r[2*i]);p.t1=adr(r[2*i+1])})}
{const l=by(["curve"]),r=await multi(l.flatMap(p=>{const [a,i,j]=p.key.split("-");return[[a,sel("coins(uint256)")+hx(i)],[a,sel("coins(uint256)")+hx(j)]]}));l.forEach((p,i)=>{p.t0=adr(r[2*i]);p.t1=adr(r[2*i+1])})}
for(const p of P){if(p.t0)p.t0=N(p.t0);if(p.t1)p.t1=N(p.t1)}
const NAME={v4:"Uniswap V4",curve:"Curve",curveU:"Curve",fluid:"Fluid",metric:"Metric",woo:"WOOFi",dodo:"DODO",lb:"LFJ",bal2:"Balancer V2",bal3:"Balancer V3",mav:"Maverick V2",wombat:"Wombat"},dexOf=p=>NAME[p.k]||FAC[p.f]||(p.f?"alt "+p.f.slice(0,8):"necunoscut "+p.k);
for(const p of P)p.dex=dexOf(p);
const toks=[...new Set([...P.flatMap(p=>[p.t0,p.t1]),...sw.flatMap(s=>s[7]?[N(s[7]),N(s[8])]:[])].filter(Boolean))],meta=await multi(toks.flatMap(t=>[[t,"95d89b41"],[t,"313ce567"]])),TK=new Map(toks.map((t,i)=>[t,{s:text(meta[2*i]),d:meta[2*i+1]?Number(W(meta[2*i+1],0)):18}]));
Object.assign(TK.get("fd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9")||{},{s:"USDT"});Object.assign(TK.get("ff970a61a04b1ca14834a43f5de4533ebddb5cc8")||{},{s:"USDC.e"});Object.assign(TK.get(WETH)||{},{s:"WETH"});
log("fonduri active",P.length,"tokenuri",toks.length);

// ---------- 3. preturi: mediana schimburilor cu USDC/USDT/WETH, apoi comparate cu DexScreener ----------
const USD=new Set(["af88d065e77c8cc2239327c5edb3a432268e5831","fd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9","ff970a61a04b1ca14834a43f5de4533ebddb5cc8"]),px=new Map([...USD].map(t=>[t,1])),obs=new Map(),amt=(t,v)=>Number(v)/10**(TK.get(t)?.d??18);
const legs=s=>{const p=pools.get(s[3]);return s[7]?[N(s[7]),N(s[8])]:[p.t0,p.t1]};
const med=l=>{l.sort((a,b)=>a[0]-b[0]);const all=l.reduce((s,x)=>s+x[1],0);let c=0;for(const x of l){c+=x[1];if(c>=all/2)return x[0]}return 0};
for(let round=0;round<3;round++){obs.clear();for(const s of sw){const [a,b]=legs(s);if(!a||!b||a===b)continue;const x=Math.abs(amt(a,s[5])),y=Math.abs(amt(b,s[6]));if(!x||!y)continue;for(const [t,u,m,n] of [[a,b,x,y],[b,a,y,x]])if(!px.has(t)&&px.has(u)){const v=n*px.get(u);if(v<.5)continue;let o=obs.get(t);if(!o)obs.set(t,o=[]);o.push([v/m,Math.min(v,50000)])}}for(const [t,l] of obs)if(round||t===WETH)px.set(t,med(l));if(!round&&!px.has(WETH))throw Error("fara pret ETH")}
const top=[...px].map(([t])=>t),ds=new Map();for(let i=0;i<Math.min(top.length,600);i+=30)try{const r=await fetch("https://api.dexscreener.com/tokens/v1/arbitrum/"+top.slice(i,i+30).map(t=>"0x"+t).join(","),{signal:AbortSignal.timeout(15000)});for(const p of await r.json()){const t=p.baseToken.address.toLowerCase().slice(2),l=p.liquidity?.usd||0;if(Number(p.priceUsd)&&(!ds.has(t)||l>ds.get(t)[1]))ds.set(t,[Number(p.priceUsd),l])}await wait(220)}catch{}
log("ETH $",r4(px.get(WETH)),"DexScreener",ds.get(WETH)?.[0],"tokenuri cu pret",px.size,"confirmate de DexScreener",[...px].filter(([t,v])=>ds.has(t)&&Math.abs(ds.get(t)[0]/v-1)<.05).length);
const val=(t,v)=>{const p=px.get(t);return p===undefined?NaN:amt(t,v)*p};

// ---------- 4. volumul pe DEX ----------
const vol={};for(const s of sw){const p=pools.get(s[3]),[a,b]=legs(s),x=Math.abs(val(a,s[5])),y=Math.abs(val(b,s[6])),v=x&&y?Math.min(x,y):x||y||0,o=vol[p.dex]??={v:0,n:0,pools:new Set(),un:0};o.n++;o.pools.add(p.key);if(v>=0&&v<5e7)o.v+=v;else o.un++}
console.log("\nVOLUM pe DEX in",hours.toFixed(2),"ore (toate evenimentele, cel mai mic dintre cele doua capete):");for(const [k,o] of Object.entries(vol).sort((a,b)=>b[1].v-a[1].v).slice(0,34))console.log("V",k.padEnd(22),"$"+Math.round(o.v),"schimburi",o.n,"fonduri",o.pools.size,o.un?"fara pret "+o.un:"");

// ---------- 5. arbitrajele ----------
const tx=new Map();for(const s of sw){let l=tx.get(s[0]);if(!l)tx.set(s[0],l=[]);l.push(s)}
const lastSeen=new Map(),arbs=[];let multiTx=0,oddTx=0;
for(const [hash,l] of tx){
  const keys=[...new Set(l.map(s=>s[3]))];
  if(l.length>1){multiTx++;const f=new Map(),g=new Map();let odd=false;for(const s of l){const [a,b]=legs(s);if(!a||!b||pools.get(s[3]).k==="curveU"){odd=true;continue}for(const [t,v] of [[a,s[5]],[b,s[6]]]){f.set(t,(f.get(t)||0n)-v);g.set(t,(g.get(t)||0)+Math.abs(Number(v)))}}
    if(odd)oddTx++;else{const net=[...f].filter(([t,v])=>Math.abs(Number(v))>g.get(t)*1e-7);if(net.length&&net.every(([,v])=>v>0n)&&keys.length>1){const usd=net.reduce((s,[t,v])=>s+val(t,v),0),big=Math.max(...l.map(s=>{const [a,b]=legs(s),x=Math.abs(val(a,s[5])),y=Math.abs(val(b,s[6]));return Math.min(x||1/0,y||1/0)}).filter(isFinite),0);
      let open=0,prop=false;for(const k of keys){const e=lastSeen.get(k);if(e!==undefined)open=Math.max(open,e);if(["metric","woo"].includes(pools.get(k).k))prop=true}
      arbs.push({h:hash,n:l[0][1],i:l[0][2],usd,size:big,net,keys,l,age:open?l[0][1]-open:null,prop,tk:[...f.keys()],dx:[...new Set(keys.map(k=>pools.get(k).dex))]})}}}
  for(const k of keys)lastSeen.set(k,l[0][1]);
}
const ok=arbs.filter(a=>a.usd>0&&isFinite(a.usd)),weird=ok.filter(a=>a.usd>a.size*.2&&a.usd>5);
log("tranzactii cu schimburi",tx.size,"cu mai multe schimburi",multiTx,"cu fonduri nelamurite",oddTx,"arbitraje",arbs.length,"cu pret",ok.length,"suspecte (castig peste 20% din suma)",weird.length);
// gazul si adresa botului: toate cele peste 0,05 $, plus un esantion din rest
ok.sort((a,b)=>b.usd-a.usd);const need=[...ok.slice(0,Number(process.env.CHITANTE||1500)),...ok.slice(1500).filter((_,i)=>i%10===0)];q=0;let rcBad=0;const LOAN=new Map([["FlashLoan(address,address,address,uint256,uint8,uint256,uint16)","Aave"],["FlashLoan(address,address,uint256,uint256)","Balancer"],["FlashLoan(address,address,uint256)","Morpho"],["Flash(address,address,uint256,uint256,uint256,uint256)","V3 flash"]].map(([t,k])=>["0x"+id(t),k])),bfs=new Map(),base=n=>{if(!bfs.has(n))bfs.set(n,rpc("eth_getBlockByNumber",[h(n),false],S,6).then(b=>BigInt(b.baseFeePerGas)).catch(()=>null));return bfs.get(n)};const ethUsd=px.get(WETH);
await Promise.all(Array.from({length:10},async()=>{while(q<need.length){const a=need[q++];try{const r=await rpc("eth_getTransactionReceipt",[a.h],S,6);a.gas=Number(BigInt(r.gasUsed)*BigInt(r.effectiveGasPrice))/1e18*ethUsd;a.to=(r.to||"").toLowerCase();a.from=r.from.toLowerCase();a.tb=!!r.timeboosted;a.poz=Number(r.transactionIndex);for(const g of r.logs){const k=LOAN.get(g.topics[0]);if(k)(a.imp??=new Set()).add(k)}const bf=await base(a.n);a.tip=bf===null?0:Math.max(0,Number((BigInt(r.effectiveGasPrice)-bf)*BigInt(r.gasUsed))/1e18*ethUsd);a.gw=bf===null?null:Number(BigInt(r.effectiveGasPrice)-bf)/1e9;
  // bani care intra sau ies din fonduri altfel decat prin schimburi (imprumut, taxa de imprumut, plati)
  a.gu=Number(r.gasUsed)}catch{rcBad++}}}));
log("chitante",need.length-rcBad,"esuate",rcBad);
const sum=(l,f)=>l.reduce((s,a)=>s+f(a),0),ph=v=>r4(v/hours),safe=ok.filter(a=>!weird.includes(a)),W1=safe.filter(a=>a.gas!==undefined),net=a=>a.usd-(a.gas??0),loan=a=>Math.max(0,net(a)-a.size*.0005);
console.log("\nARBITRAJE (fara cele suspecte): numar",safe.length,"brut $",r4(sum(safe,a=>a.usd)),"= pe ora $",ph(sum(safe,a=>a.usd)),"| gaz platit $",r4(sum(W1,a=>a.gas)),"din",W1.length,"| dupa gaz pe ora $",ph(sum(W1,net)),"| prin banda rapida (Timeboost)",W1.filter(a=>a.tb).length,"valoare $",r4(sum(W1.filter(a=>a.tb),a=>a.usd)));
{const T1=W1.filter(a=>a.tip>0),share=W1.map(a=>a.tip/a.usd).sort((a,b)=>a-b);console.log("PRIORITATE: gaz de baza $",r4(sum(W1,a=>a.gas-a.tip)),"| taxa de prioritate $",r4(sum(W1,a=>a.tip)),"=",r4(sum(W1,a=>a.tip)/sum(W1,a=>a.usd)*100,3)+"% din castigul brut | au platit prioritate",T1.length,"din",W1.length,"| pastrat dupa toate pe ora $",ph(sum(W1,net)),"| parte din castig platita ca prioritate: mediana",r4((share[share.length>>1]||0)*100,3)+"%, 90%:",r4((share[Math.floor(share.length*.9)]||0)*100,3)+"% | prioritate mediana",r4((l=>l[l.length>>1])(W1.map(a=>a.gw??0).sort((a,b)=>a-b)),3),"gwei, cea mai mare",r4(Math.max(0,...W1.map(a=>a.gw??0)),4));
 let dec=0,rec=0,k=0;for(const a of W1.slice(0,60))try{const t=await rpc("eth_getTransactionByHash",[a.h],S,5),bf=await base(a.n);if(bf===null)continue;const m=t.maxPriorityFeePerGas?BigInt(t.maxPriorityFeePerGas):BigInt(t.gasPrice)-bf,room=t.maxFeePerGas?BigInt(t.maxFeePerGas)-bf:m;dec+=Number((m<room?m:room)*BigInt(a.gu))/1e18*ethUsd;rec+=a.tip;k++}catch{}console.log("  verificare pe",k,"tranzactii: prioritate declarata $",r4(dec),"fata de cea din chitante $",r4(rec))}
{const m=new Map();for(const a of W1){const k=a.imp?[...a.imp].sort().join("+"):"fara imprumut vizibil (bani proprii sau schimb-imprumut)";const o=m.get(k)||[0,0];o[0]++;o[1]+=a.usd;m.set(k,o)}console.log("FINANTARE:",[...m].sort((a,b)=>b[1][1]-a[1][1]).map(([k,o])=>k+" "+o[0]+" $"+r4(o[1])).join(" | "));
 const H=Array(Math.max(1,Math.round(hours))).fill(0);for(const a of safe)H[Math.min(H.length-1,Math.floor((a.n-from)*BLOCK/3.6e6))]+=a.usd;const z=[...H].sort((a,b)=>a-b);console.log("PE ORE brut $: minim",r4(z[0],3),"mediana",r4(z[z.length>>1],3),"90%",r4(z[Math.floor(z.length*.9)],3),"maxim",r4(z.at(-1),3),"| in ordine:",H.map(v=>r4(v,3)).join(" "))}
console.log("CU IMPRUMUT AAVE (0,05% din suma, plus gazul): raman pe plus",W1.filter(a=>loan(a)>0).length,"din",W1.length,"valoare pe ora $",ph(sum(W1,loan)),"| fara taxa de imprumut raman pe plus",W1.filter(a=>net(a)>0).length,"valoare pe ora $",ph(sum(W1,a=>Math.max(0,net(a)))),"| castig median raportat la suma",r4((l=>l[l.length>>1])(W1.map(a=>a.usd/(a.size||1)).sort((a,b)=>a-b))*100,3)+"%");
for(const m of [.01,.05,.2,1,5,20,100])console.log("  peste $"+m+":",safe.filter(a=>a.usd>=m).length,"suma $",r4(sum(safe.filter(a=>a.usd>=m),a=>a.usd)));
// cat a stat deschisa: de la ultima schimbare intr-unul din fondurile traseului pana la arbitraj. Este o limita de sus.
console.log("\nCAT AU STAT DESCHISE (de la ultimul schimb in fondurile traseului; limita de sus; fara Metric/WOOFi, al caror pret se schimba fara eveniment)");
const ages=[["acelasi bloc",0,0],["1 bloc (0,25 s)",1,1],["2-3 blocuri",2,3],["4-11 blocuri (1-3 s)",4,11],["12-39 blocuri (3-10 s)",12,39],["40-239 (10-60 s)",40,239],["peste 60 s",240,1e12]];
for(const [n,a,b] of ages){const l=safe.filter(x=>!x.prop&&x.age!==null&&x.age>=a&&x.age<=b);console.log("D",n.padEnd(24),"numar",l.length,"brut $",r4(sum(l,x=>x.usd)),"pe ora $",ph(sum(l,x=>x.usd)),"dupa gaz pe ora $",ph(sum(l.filter(x=>x.gas!==undefined),net)),"cu imprumut Aave $",ph(sum(l.filter(x=>x.gas!==undefined),loan)))}
{const l=safe.filter(x=>x.prop);console.log("D","cu Metric sau WOOFi".padEnd(24),"numar",l.length,"brut $",r4(sum(l,x=>x.usd)),"pe ora $",ph(sum(l,x=>x.usd)),"dupa gaz pe ora $",ph(sum(l.filter(x=>x.gas!==undefined),net)));const u=safe.filter(x=>!x.prop&&x.age===null);console.log("D","primul schimb vazut".padEnd(24),"numar",u.length,"brut $",r4(sum(u,x=>x.usd)))}
const sy=t=>TK.get(t)?.s||t.slice(0,6),table=(title,f)=>{const m=new Map();for(const a of safe)for(const k of f(a)){const o=m.get(k)||{n:0,g:0,net:0,s3:0};o.n++;o.g+=a.usd;o.net+=a.gas===undefined?0:net(a);if(!a.prop&&a.age>=12)o.s3+=a.usd;m.set(k,o)}console.log("\n"+title);for(const [k,o] of [...m].sort((a,b)=>b[1].g-a[1].g).slice(0,40))console.log("T",String(k).padEnd(30),"numar",o.n,"brut $",r4(o.g),"pe ora $",ph(o.g),"dupa gaz pe ora $",ph(o.net),"din care deschise peste 3 s $",r4(o.s3))};
table("PE DEX (un arbitraj se numara la fiecare DEX prin care trece)",a=>a.dx);{const m=new Map();for(const a of safe)for(const k of new Set(a.keys.map(k=>pools.get(k)).filter(p=>p.dex.startsWith("alt ")).map(p=>p.f)))m.set(k,(m.get(k)||0)+a.usd);console.log("FABRICI fara nume:",[...m].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([f,v])=>"0x"+f+" $"+r4(v,3)+" ("+P.filter(p=>p.f===f).length+" fonduri)").join(", "))}
table("PE TOKEN",a=>a.tk.map(sy));table("PE COMBINATIE DE DEX",a=>[[...a.dx].sort().join(" + ")]);table("PE SET DE TOKENURI",a=>[a.tk.map(sy).sort().join("/")]);table("PE NUMAR DE FONDURI",a=>[a.keys.length]);table("PE BOT",a=>[a.to||"fara chitanta"]);{const m=new Map();for(const a of W1){const o=m.get(a.to)||{n:0,g:0,t:0,k:0};o.n++;o.g+=a.usd;o.t+=a.tip;o.k+=net(a);m.set(a.to,o)}for(const [k,o] of [...m].sort((a,b)=>b[1].k-a[1].k).slice(0,12))console.log("B",k,"numar",o.n,"brut $",r4(o.g),"prioritate $",r4(o.t),"pastrat $",r4(o.k))}
// ce acopera platforma si ce ar aduce fiecare adaugare
const cover=(D,K)=>safe.filter(a=>a.dx.every(d=>D.has(d))&&a.tk.every(t=>K.has(t)));const c0=cover(BD,BT);console.log("\nACOPERIRE: platforma de azi vede",c0.length,"arbitraje, brut pe ora $",ph(sum(c0,a=>a.usd)),"dupa gaz $",ph(sum(c0.filter(a=>a.gas!==undefined),net)),"si dupa taxa Aave $",ph(sum(c0.filter(a=>a.gas!==undefined),loan)));{const D=new Set(safe.flatMap(a=>a.dx)),K=new Set(safe.flatMap(a=>a.tk));for(const [n,l] of [["toate DEX-urile, cele 8 tokenuri",cover(D,BT)],["DEX-urile de azi, toate tokenurile",cover(BD,K)],["tot",safe]])console.log("  ",n.padEnd(36),"arbitraje",l.length,"brut pe ora $",ph(sum(l,a=>a.usd)),"dupa gaz si prioritate $",ph(sum(l.filter(a=>a.gas!==undefined),net)),"si dupa taxa Aave $",ph(sum(l.filter(a=>a.gas!==undefined),loan)))}
{const D=new Set(BD),K=new Set(BT);let cur=sum(c0,a=>a.usd);for(let step=0;step<22;step++){let bestO=null;const cd=new Set(safe.flatMap(a=>a.dx).filter(d=>!D.has(d))),ck=new Set();const near=safe.filter(a=>a.dx.filter(d=>!D.has(d)).length+a.tk.filter(t=>!K.has(t)).length<=3);const m=new Map();for(const a of near){const miss=[...a.dx.filter(d=>!D.has(d)).map(d=>"D:"+d),...a.tk.filter(t=>!K.has(t)).map(t=>"T:"+t)].sort();if(!miss.length)continue;const k=miss.join("|");const o=m.get(k)||{v:0,n:0,miss};o.v+=a.usd;o.n++;m.set(k,o)}
  const all=[...m.values()];for(const o of all){const v=sum(all.filter(x=>x.miss.every(q=>o.miss.includes(q))),x=>x.v);const eff=v/o.miss.length;if(!bestO||eff>bestO.eff)bestO={eff,v,miss:o.miss}}
  if(!bestO||bestO.v/hours<.0005)break;for(const q of bestO.miss)q[0]==="D"?D.add(q.slice(2)):K.add(q.slice(2));const c=cover(D,K);cur=sum(c,a=>a.usd);console.log("A +",bestO.miss.map(q=>q[0]==="D"?q.slice(2):sy(q.slice(2))+" (0x"+q.slice(2)+")").join(" + ").padEnd(70),"aduce pe ora brut $",ph(bestO.v),"total acoperit pe ora $",ph(cur),"dupa gaz $",ph(sum(c.filter(a=>a.gas!==undefined),net)),"dupa taxa Aave $",ph(sum(c.filter(a=>a.gas!==undefined),loan)),"arbitraje",c.length)}}
const show=a=>JSON.stringify({b:a.n,brut$:r4(a.usd),gaz$:a.gas===undefined?undefined:r4(a.gas,3),prio$:a.tip===undefined?undefined:r4(a.tip,3),pastrat$:a.gas===undefined?undefined:r4(net(a),3),poz:a.poz,suma$:r4(a.size),blocuri:a.age,prop:a.prop||undefined,tb:a.tb||undefined,bot:a.to?.slice(0,10),castig:a.net.map(([t,v])=>r4(amt(t,v),5)+" "+sy(t)).join(", "),px:a.net.map(([t])=>ds.has(t)?r4(ds.get(t)[0]/px.get(t),4):null),trasee:a.l.map(s=>{const p=pools.get(s[3]),[x,y]=legs(s),z=s[5]>0n;return p.dex+" "+sy(z?x:y)+">"+sy(z?y:x)}).join(" ; "),tx:a.h});
console.log("\nCELE MAI MARI");for(const a of safe.slice(0,45))console.log("M",show(a));
console.log("\nDESCHISE PESTE 3 SECUNDE");for(const a of safe.filter(a=>!a.prop&&a.age>=12).slice(0,45))console.log("L",show(a),"fonduri",a.keys.map(k=>k.slice(0,42)).join(","));
console.log("\nSUSPECTE");for(const a of weird.slice(0,8))console.log("S",show(a));
for(const k of ["metric","woo"]){const m=new Map();for(const s of sw)if(s[4]===k){const a=trim.get(s[0]+s[2]);m.set(a,(m.get(a)||0)+1)}console.log("TRIMIT catre",k,[...m].sort((a,b)=>b[1]-a[1]).slice(0,8).map(x=>x.join(":")).join(" "))}
if(process.env.IESIRE)fs.writeFileSync(process.env.IESIRE,JSON.stringify({hours,head,block:BLOCK,total:sum(safe,a=>a.usd),px:[...px],pools:(()=>{const c=new Map();for(const s of sw)c.set(s[3],(c.get(s[3])||0)+1);return P.map(p=>[p.key,p.k,p.t0,p.t1,c.get(p.key)])})(),list:safe.filter(a=>a.usd>=.01).map(a=>({n:a.n,usd:a.usd,size:a.size,gas:a.gas,tip:a.tip,age:a.age,prop:a.prop,h:a.h,to:a.to,dx:a.dx,tk:a.tk.map(sy),s:a.l.map(s=>[s[3],...legs(s),String(s[5]),String(s[6])])}))}));
if(process.env.TOATE)for(const a of arbs.filter(a=>a.usd>=.02&&a.n>=head-Number(process.env.TOATE)*3.6e6/BLOCK).sort((a,b)=>a.n-b.n))console.log("R",a.n,r4(a.usd,3),a.gas===undefined?"-":r4(net(a),3),a.tip===undefined?"-":r4(a.tip,3),a.age,a.dx.join("+"),a.tk.map(sy).join("/"),a.keys.map(k=>k.slice(0,10)).join(","));
log("gata");process.exit(0);
