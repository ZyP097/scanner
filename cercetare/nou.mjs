// Scanner extins, numai Arbitrum One, numai citire: toate fondurile active (si tipurile pe care scannerul vechi nu le vede), simulare exacta, durata, castigator.
//   MIN=30 node cercetare/nou.mjs        scrie randuri: "#" informatii, "$" cate o diferenta de pret
import fs from "node:fs";
import {createEngine,pathText,host} from "./motor.js";
import {NETS} from "../nets.js";
import {FAC,BAZA_T,BAZA_D} from "./dex.mjs";
const MIN=Number(process.env.MIN||10),HOURS=Number(process.env.ORE||12),EVERY=Number(process.env.PAUZA||350),MINUSD=.001,T0=Date.now();
const wait=ms=>new Promise(f=>setTimeout(f,ms)),log=(...a)=>console.log("#",((Date.now()-T0)/1000).toFixed(0)+"s",...a),eth=v=>Number(v)/1e18,r4=(v,n=4)=>v===null||v===undefined?v:+Number(v).toPrecision(n);
async function json(u,ms=20000){const r=await fetch(u,{signal:AbortSignal.timeout(ms),headers:{accept:"application/json"}});if(!r.ok)throw Error("HTTP "+r.status);return r.json()}
async function servers(){try{const all=await json("https://chainlist.org/rpcs.json",30000);return(all.find(c=>c.chainId===42161)?.rpc||[]).filter(x=>x.tracking!=="yes").map(x=>x.url||x).filter(u=>typeof u==="string"&&/^https:\/\/[^${}@]+$/.test(u)).map(u=>u.replace(/\/$/,"")).slice(0,50)}catch(e){log("Chainlist",e.message);return[]}}
// aceeasi parcurgere DexScreener ca in agentul vechi, dar mai lunga, cu tokenurile urmarite cerute explicit si cu pretul in USD al fiecarui token (a doua sursa de pret)
const WETH="82af49447d8a07e3bd95bd0d56f35241523fbab1",ZERO="0".repeat(40);
const SEED={wstETH:"5979d7b546e38e414f7e9822514be443a4800529",weETH:"35751007a407ca6feffe80b3cb397736d2cf4dbe",rETH:"ec70dcb4a1efa46b8f2d97c310c9c4790ba5ffa8",ezETH:"2416092f143378750bb29b79ed961ab195cceea5",cbETH:"1debd73e752beaf79865fd6446b0c970eae7732f",rsETH:"4186bfc76e2e237523cbc30fd220fe055156b41f",
  USDC:"af88d065e77c8cc2239327c5edb3a432268e5831",USDT:"fd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9","USDC.e":"ff970a61a04b1ca14834a43f5de4533ebddb5cc8",DAI:"da10009cbd5d07dd0cecc66161fc93d7c9000da1",USDe:"5d3a1ff2b6bab83b63cd9ad0787074081a52ef34",sUSDe:"211cc4dd073734da055fbf44a2b4667d5e5fe5d2",GHO:"7dff72693f6a4149b17e7c6314655f6a9f7c8b33",crvUSD:"498bf2b1e120fed3ad3d42ea2165e9b73f99c1e5",FRAX:"17fc002b466eec40dae837fc4be5c67993ddbd6f",
  WBTC:"2f2a2543b76a4166549f7aab2e75bef0aefc5b0f",tBTC:"6c84a8f1c29108f47a79964b5fe888d4f4d0de40",cbBTC:"cbb7c0000ab88b473b1f5afd9ef808440eed33bf",ARB:"912ce59144191c1204e64559fe8253a0e49e6548",LINK:"f97f4df75117a78c1a5a0dbb814af92458539fb4",GMX:"fc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a",PENDLE:"0c880f6761f1af8d9aa9c466984b80dab9a8c9e8",UNI:"fa7f8980b0f1e64a2062791cc3b0871572f1f7f0"};
async function crawl(max){
  const pools=new Map(),toks=new Map(),done=new Set(),hex=a=>(a||"").toLowerCase().replace(/^0x/,"");let err=0;
  const ask=async t=>{done.add(t);for(let k=0;k<4;k++)try{
    for(const p of await json(`https://api.dexscreener.com/token-pairs/v1/arbitrum/0x${t}`)){
      const a=hex(p.pairAddress),q=[p.baseToken,p.quoteToken],liq=p.liquidity?.usd||0,vol=p.volume?.h24||0;if(!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(a)||liq<1000)continue;
      pools.set(a,{a,n:p.dexId.replace(/^0x.*/,"DEX")+(p.labels?.length?" "+p.labels[0]:""),liq,vol});
      for(const x of q){const h=hex(x.address);if(!/^[0-9a-f]{40}$/.test(h))continue;const o=toks.get(h)||{h,s:x.symbol,liq:0,v:0,px:0,pl:0};o.liq+=liq;o.v+=vol;toks.set(h,o)}
      const b=toks.get(hex(q[0].address));if(b&&Number(p.priceUsd)&&liq>b.pl){b.px=Number(p.priceUsd);b.pl=liq} // pretul din fondul cel mai mare
      const e=toks.get(hex(q[1].address)),pn=Number(p.priceNative);if(e&&pn>0&&Number(p.priceUsd)&&liq>e.pl){e.px=Number(p.priceUsd)/pn;e.pl=liq} // si al tokenului de la celalalt capat
    }break}catch(e){err++;await wait(/429/.test(e.message)?8000:1000)}await wait(215)};
  for(const t of [WETH,ZERO,...Object.values(SEED)])await ask(t);
  while(done.size<max){const t=[...toks.values()].filter(o=>!done.has(o.h)).sort((a,b)=>b.liq+b.v-a.liq-a.v)[0];if(!t)break;await ask(t.h)}
  return{list:[...pools.values()].sort((a,b)=>b.liq-a.liq),toks,err,asked:done.size};
}

const G=createEngine("arb"),C=G.chain;C.v4=NETS.arb.v4;G.wide=true;
const [rpcs,dx]=await Promise.all([servers(),crawl(Number(process.env.TOKENURI||170))]);
const px=dx.toks.get(WETH)?.px||0,usdOf=t=>t===WETH?px:dx.toks.get(t)?.px||PX.get(t)||0,info=new Map(dx.list.map(o=>[o.a,o]));
log("servere",rpcs.length,"DexScreener:",dx.list.length,"fonduri,",dx.toks.size,"tokenuri,",dx.asked,"cerute, erori",dx.err,"ETH $",px);
await G.connect("",rpcs);log("servere bune",G.ranked.length,"din",G.servers.length);
await G.ready();
// lista fondurilor: din recensamant (toate schimburile din ultimele ore), daca exista; altfel prin sondaj
const J0=process.env.FONDURI&&fs.existsSync(process.env.FONDURI)?JSON.parse(fs.readFileSync(process.env.FONDURI,"utf8")):null,PX=new Map(J0?.px||[]);
let act;if(J0){const ext={},count={},list=[],std=new Set(["v2","v3","cake","sol","v4"]);for(const [key,k,t0,t1,c] of J0.pools){count[k]=(count[k]||0)+c;if(std.has(k)){list.push({a:key,c,n:k==="v4"?"uniswap v4":"fond"});continue}const kk=k==="curveU"?"curve":k,a=key.split("-")[0],m=ext[kk]??=new Map(),o=m.get(a)||{n:0,toks:new Set()};o.n+=c;if(t0)o.toks.add(t0);if(t1)o.toks.add(t1);m.set(a,o)}act={list:list.sort((x,y)=>y.c-x.c),ext,count,total:list.length,bad:0,windows:0,seconds:J0.hours*3600}}
else act=await G.active({hours:HOURS,windows:Number(process.env.FERESTRE||220)});
log("evenimente de schimb in",act.seconds.toFixed(0),"s esantionate din ultimele",HOURS,"ore (ferestre esuate",act.bad+"/"+act.windows+"):",JSON.stringify(act.count),"fonduri obisnuite",act.total,"fonduri noi",JSON.stringify(Object.fromEntries(Object.entries(act.ext).map(([k,m])=>[k,m.size]))));
G.lbHint=dx.list.filter(o=>/traderjoe/.test(o.n)&&o.a.length===40).map(o=>o.a);
const found=await G.findExt(act.ext,usdOf,[...new Set([...dx.toks.keys(),...PX.keys()])],log);
const have=new Set(dx.list.map(o=>o.a)),got=await G.adopt([...dx.list.map(o=>({a:o.a,n:o.n})),...act.list.filter(o=>!have.has(o.a))],px,new Set(found.defs.flatMap(d=>[d.A,d.B])));
log("fonduri obisnuite: recunoscute",got.raw,"cu ETH",got.native,"intre tokenuri",got.cross);
const ext=await G.adoptExt(found,usdOf);for(const [k,v] of Object.entries(ext))log("tip nou",k,JSON.stringify(v));
const ALL=[...G.pools()];G.prune();
{const l=G.pools().filter(p=>!p.ext&&p.t!=="v4"),r=await G.multi(l.map(p=>[p.a,"c45a0155"]));l.forEach((p,i)=>{const f=r[i]&&r[i].slice(24,64),fee=(p.name.match(/ [\d,]+%$/)||[""])[0];p.dex=FAC[f]||(f?"alt "+f.slice(0,8):p.name.replace(/ [\d,]+%$/,""));p.name=p.dex+(p.stable?" stabil":"")+fee})}
for(const p of G.pools())p.dex??=p.t==="v4"?"Uniswap V4":p.name.replace(/ [\d,]+%$/,"");
const l1cost=async()=>{const h=v=>BigInt(v).toString(16).padStart(64,"0"),n=320,d=Array.from({length:n},()=>Math.floor(Math.random()*256).toString(16).padStart(2,"0")).join("");const r=(await G.rpc("eth_call",[{to:"0x00000000000000000000000000000000000000C8",data:"0x77d488a2"+h(1)+h(0)+h(96)+h(n)+d},"latest"])).slice(2),w=i=>BigInt("0x"+r.slice(64*i,64*i+64));G.l1=w(0)*w(1);return Number(w(0))};
const l1gas=await l1cost().catch(e=>{log("cost L1",e.message.slice(0,100));return null});
await G.bench();await G.refees();
const pools=G.pools(),kind={};for(const p of pools){const k=p.dex;kind[k]=(kind[k]||0)+1}
log("GATA:",G.markets.length,"tokenuri,",pools.length,"fonduri; pe DEX:",JSON.stringify(kind));
log("servere",G.ranked.map(s=>host(s.u)+" "+s.score).join(", "),"| cost L1 pentru 320 octeti:",l1gas,"gas");
// verificarea preturilor: fondul cel mai adanc fata de DexScreener
const odd=[];for(const m of G.markets){const a=G.mid(m),u=a?G.usd()/a:0,b=usdOf(m.t);if(u&&b&&Math.abs(u/b-1)>.03)odd.push(m.sym+" "+r4(u)+"/"+r4(b))}
log("preturi care difera cu peste 3% intre cele doua surse:",odd.length,odd.slice(0,40).join(", "));
if(process.env.LISTA)for(const p of pools.filter(p=>p.ext))log("fond",p.t,p.a,p.ij||"",p.x.sym+"/"+p.y.sym,p.name,"pret",r4(p.rate,6),"cap",r4(p.capx),"adanc",r4(p.vx,3));

const usd=()=>G.usd()||px,s={looks:0,changes:0,stale:0,err:0,plus:0,sum:0},open=new Map(),tracks=[],end=Date.now()+MIN*60000,ms=[];let last=null,best=null,first=true,nextGross=Date.now()+20000,nextFee=Date.now()+45000,routes=0;
const start=Date.now(),grossSeen=new Map();
const actN=new Map(act.list.map(o=>[o.a,o.c]));for(const m of Object.values(act.ext))for(const [k,o] of m)actN.set(k,o.n);
const legInfo=c=>c.legs.map(({p,back})=>{const o=info.get(p.id||p.a);return[p.name,G.pk(p),(back?p.y:p.x).sym+">"+(back?p.x:p.y).sym,"adanc$"+r4((back?p.Y/(G.mid(p.y)||1/0):p.X/(p.x===G.ETH?1:G.mid(p.x)||1/0))*usd(),3),o?"tvl$"+r4(o.liq,3)+" vol$"+r4(o.vol,3):p.tvl?"tvl$"+r4(p.tvl,3):"","activ"+(actN.get(p.t==="bal3"?p.sa:p.id||p.a)||0)].join("|")});
// castigul in USD socotit cu a doua sursa de pret: profitul in tokenul de pornire x pretul lui DexScreener
function second(c){const l=c.legs[0],t=l.back?l.p.y:l.p.x;return Number(c.sim.out-c.sim.start)/10**t.dec*(t===G.ETH?px:usdOf(t.t)||NaN)}
const pend=new Map(),fill=(f,tr)=>{f.ms=tr.ms;f.at=Object.fromEntries(Object.entries(tr.at).map(([k,v])=>[k,r4(eth(v)*usd(),3)]));f.after=tr.after===null?null:r4(eth(tr.after)*usd(),3);if(tr.rupt)f.rupt=1};
async function follow(c,n,at,f){
  const tr={ms:0,after:null,at:{}};pend.set(f,tr);
  await Promise.all([G.ladder(c,n).then(l=>{if(l)f.max={x:r4(eth(l.x)*usd()),usd:r4(eth(l.net)*usd())}}).catch(()=>{}),G.track(c,at,tr)]);fill(f,tr);
  const w=await(wait(3000).then(()=>G.winner(c,tr.n||n,tr.ms?tr.next:0))).catch(e=>({err:e.message.slice(0,60)})); // cine a inchis-o, cautat dupa ultimul bloc in care inca exista
  if(w)f.win=w.bot?{b:1,ms:w.ms,kept:r4(w.kept*usd(),3),paid:w.paid===null?null:r4(w.paid*usd(),3),prio:w.tip===null?null:r4(w.tip*usd(),3),poz:w.pos,tb:w.tb||undefined,bot:(w.to||"").slice(0,10),tx:w.tx}:w;
  pend.delete(f);console.log("$",JSON.stringify(f));
}
while(Date.now()<end){
  const t=Date.now();
  try{
    const r=await G.scan({tip:0n});s.looks++;
    if(r){
      if(!r.same){s.changes++;if(last)ms.push(Date.now()-last);last=Date.now()}routes=r.routes;
      if(r.best&&(best===null||r.best.net>best.net))best={net:r.best.net,t:pathText(r.best)};
      if(!r.same)for(const [k,v] of open)if(v.done&&!r.keys.has(k))open.delete(k);
      for(const c of r.good){
        const u=eth(c.net)*usd();if(u<MINUSD||open.has(c.key))continue;
        const ps=c.legs.map(l=>G.pk(l.p)),dup=[...open.values()].some(v=>v.ps.some(p=>ps.includes(p))),o={ps,done:false};open.set(c.key,o);
        const gas=eth(c.gas*G.price)*usd(),x=eth(c.x)*usd(),f={t:new Date(r.at).toISOString().slice(11,23),n:c.simN||r.n,p:pathText(c),x$:r4(x),net$:r4(u),brut$:r4(u+gas+eth(G.l1)*usd()),gas$:r4(gas,3),aave$:r4(u-x*.0005),baza:c.legs.every(l=>BAZA_D.has(l.p.dex)&&[l.p.x.t,l.p.y.t].every(t=>BAZA_T.has(t)))||undefined,dex:c.legs.map(l=>l.p.dex),tok:[...new Set(c.legs.flatMap(l=>[l.p.x,l.p.y]).map(t=>t===G.ETH?"WETH":t.sym))],alt$:r4(second(c)),dup:dup||undefined,old:first||undefined,legs:legInfo(c)};
        if(!dup){s.plus++;s.sum+=u}else if(pend.size>60&&u<.01)continue;
        tracks.push(follow(c,f.n,r.at,f).catch(e=>console.log("$",JSON.stringify({...f,err:e.message.slice(0,80)}))).finally(()=>{o.done=true}));
      }
      if(!r.same)first=false;
    }else s.stale++;
    if(Date.now()>nextFee){nextFee=Date.now()+60000;G.refees().catch(()=>{})}
    if(Date.now()>nextGross){ // o data la 30 s: ce ar fi pe plus daca gasul ar fi gratis
      nextGross=Date.now()+30000;const g=await G.gross(48);
      for(const c of g.list){const u=(eth(c.sim.net)+eth(c.sim.gas*G.price))*usd(),o=grossSeen.get(c.key)||{n:0,first:Date.now(),max:0,p:pathText(c),legs:null};o.n++;o.last=Date.now();o.net=eth(c.sim.net)*usd();if(u>o.max){o.max=u;o.x=eth(c.sim.x)*usd();o.legs=legInfo(c)}grossSeen.set(c.key,o)}
      {const u=new Set();let t=0;for(const c of g.list.map(c=>({c,u:(eth(c.sim.net)+eth(c.sim.gas*G.price))*usd()})).sort((a,b)=>b.u-a.u)){const k=c.c.legs.map(l=>G.pk(l.p));if(k.some(x=>u.has(x)))continue;k.forEach(x=>u.add(x));t+=c.u}s.grossSum=(s.grossSum||0)+t}s.gross=(s.gross||0)+1;s.grossAll=(s.grossAll||0)+g.list.length;
    }
  }catch(e){s.err++;if(s.err%20===1)log("eroare",e.message.slice(0,160));if(s.err%60===0)await G.connect("",rpcs).then(()=>G.bench()).catch(()=>{});await wait(400)}
  await wait(Math.max(10,EVERY-(Date.now()-t)));
}
await Promise.race([Promise.all(tracks),wait(Number(process.env.COADA||60000))]);
for(const [f,tr] of pend){fill(f,tr);f.deschisLaFinal=1;console.log("$",JSON.stringify(f))}
ms.sort((a,b)=>a-b);
log("SFARSIT",JSON.stringify({minute:r4((Math.min(Date.now(),end)-start)/60000),priviri:s.looks,schimbari:s.changes,faraNimicNou:s.stale,erori:s.err,trasee:routes,pauzaMediana:ms[ms.length>>1],pauza90:ms[Math.floor(ms.length*.9)],ocazii:s.plus,suma$:r4(s.sum),gasGwei:Number(G.price)/1e9,eth$:usd()}),"cel mai bun",best?r4(eth(best.net)*usd())+" "+best.t:"-");
log("servere la final",G.ranked.map(s=>host(s.u)+" "+s.score).join(", "));
log("inainte de gas: verificari",s.gross||0,"trasee pe plus in medie",r4((s.grossAll||0)/(s.gross||1),3),"trasee diferite",grossSeen.size,"| suma celor care nu se suprapun, in medie la un moment dat: brut $",r4((s.grossSum||0)/(s.gross||1),3),"| cea mai mare vreodata: brut $",r4(Math.max(0,...[...grossSeen.values()].map(o=>o.max)),3));
for(const o of [...grossSeen.values()].sort((a,b)=>b.n*b.max-a.n*a.max).slice(0,40))console.log("G",JSON.stringify({p:o.p,ori:o.n,brutMax$:r4(o.max,3),net$:r4(o.net,3),x$:r4(o.x,3),s:Math.round((o.last-o.first)/1000),legs:o.legs}));
// ---------- reluarea: arbitraje facute, simulate din nou pe starea de acum 1, 2, 4, 12... blocuri: de cand era deschisa diferenta si cat valora ----------
const REG=new Map(),bk=p=>p.t==="bal3"?p.sa:p.id||p.a;for(const p of ALL)REG.set(bk(p)+"|"+[p.x.t,p.y.t].sort().join(),p);
const KS=[1,2,3,4,6,8,12,16,24,40,80,160,400],S=(l,f)=>l.reduce((s,x)=>s+f(x),0);
function route(a){ // schimburile, puse cap la cap intr-un cerc care porneste de la ETH sau de la un token care se poate cumpara cu ETH
  const l=a.s.map(([k,t0,t1,d0,d1])=>{const z=BigInt(d0)>0n,p=REG.get(k.split("-")[0]+"|"+[t0,t1].sort().join());return{p,i:z?t0:t1,o:z?t1:t0,v:BigInt(z?d0:d1)}});if(l.some(x=>!x.p))return{why:"fond necunoscut scannerului"};
  if(l.length>7)return{why:"traseu cu multe schimburi"};
  for(const s of [...l].sort((x,y)=>(y.i===WETH)-(x.i===WETH))){const t=s.i===WETH?G.ETH:(s.p.x.t===s.i?s.p.x:s.p.y);if(t!==G.ETH&&!G.mid(t))continue;const used=[s];let cur=s.o;while(used.length<l.length){const n=l.find(x=>!used.includes(x)&&x.i===cur);if(!n)break;used.push(n);cur=n.o}
    if(used.length!==l.length||cur!==s.i)continue;
    const en=t===G.ETH?null:t.pools.filter(p=>!p.ext&&p.X>0&&!l.some(x=>x.p===p)).sort((a,b)=>b.X-a.X)[0];if(t!==G.ETH&&!en)continue;
    return{c:{legs:used.map(x=>({p:x.p,back:x.p.x.t!==x.i})),pre:en?[{p:en,back:false}]:undefined},eth0:t===G.ETH?Number(s.v)/1e18:Number(s.v)/10**t.dec/G.mid(t)}}
  return{why:"traseu ramificat"}}
async function replay(todo,title,hrs,ms){
  const res=[],why={},end=Date.now()+ms;let q=0,bad=0;
  await Promise.all(Array.from({length:6},async()=>{while(q<todo.length&&Date.now()<end&&!(bad>25&&!res.length)){const a=todo[q++],t=route(a);if(!t.c){why[t.why]=(why[t.why]||0)+1;continue}
    const o={n:a.n,usd:a.usd,tip:a.tip||0,gas:a.gas,at:{},open:0,dx:a.dx,h:a.h,age:a.age,to:a.to,p:pathText(t.c),size:a.size};let fail=null;
    for(const k of KS){const w={c:t.c,xs:[.1,.3,.6,1,1.4].map(m=>BigInt(Math.max(1,Math.round(t.eth0*m*1e9)))*10n**9n)};try{w.c={legs:t.c.legs,pre:t.c.pre};await G.simulate([w],"0x"+(a.n-k).toString(16))}catch(e){fail=e.message.slice(0,60);break}
      const z=w.c.sim,g=z?(eth(z.net)+eth(z.gas*G.price+G.l1))*usd():0,nt=z?eth(z.net)*usd():0;o.at[k]=r4(g,3);if(!(nt>.001&&g>a.usd*.1))break;o.open=k}
    if(fail&&!Object.keys(o.at).length){bad++;why["fara stare veche"]=(why["fara stare veche"]||0)+1;continue}res.push(o)}}));
  if(q<todo.length)why["fara timp"]=todo.length-q;
  log("RELUARE",title+":",todo.length,"arbitraje, brut $",r4(S(todo,a=>a.usd)),"| simulate din nou",res.length,"brut $",r4(S(res,a=>a.usd)),"| restul:",JSON.stringify(why));const ph=v=>hrs?" = pe ora $"+r4(v/hrs):"";
  for(const [n,k] of [["inexistente cu 1 bloc inainte (sub 0,25 s)",0],["deschise de cel putin 1 bloc",1],["de cel putin 2 blocuri",2],["de cel putin 4 blocuri (1 s)",4],["de cel putin 12 blocuri (3 s)",12],["de cel putin 40 blocuri (10 s)",40]]){const l=k?res.filter(o=>o.open>=k):res.filter(o=>!o.open);log("  ",n.padEnd(44),"numar",l.length,"| brut luat pana la urma $"+r4(S(l,o=>o.usd))+ph(S(l,o=>o.usd)),"| prioritate platita $"+r4(S(l,o=>o.tip)),k?"| valoarea cu "+k+" blocuri inainte $"+r4(S(l,o=>o.at[k]||0))+ph(S(l,o=>o.at[k]||0)):"")}
  for(const o of res.filter(o=>o.open>=4).sort((a,b)=>(b.at[4]||0)-(a.at[4]||0)).slice(0,45))console.log("P",JSON.stringify({n:o.n,p:o.p,luat$:r4(o.usd),suma$:r4(o.size,3),gaz$:r4(o.gas??0,3),prio$:r4(o.tip,3),deschisBlocuri:o.open,peBlocuri:o.at,faraSchimb:o.age,bot:(o.to||"").slice(0,10),tx:o.h}));
}
if(process.env.RELUARE)try{
  const {spawnSync}=await import("node:child_process"),r=spawnSync("node",["cercetare/arbitraje.mjs"],{env:{...process.env,ORE:process.env.RELUARE,PAS:"50",TOATE:process.env.RELUARE,IESIRE:"/tmp/arbs.json",CHITANTE:"3000"},encoding:"utf8",maxBuffer:1<<28,timeout:200000});
  console.log("=== FEREASTRA cod",r.status);console.log(r.stdout.split("\n").filter(l=>/^(#|R |ARB|PRIOR|  verif|CU IMPR|FINANT|D |TRIMIT)/.test(l)).join("\n"));
  const J=JSON.parse(fs.readFileSync("/tmp/arbs.json","utf8")),recent=J.list.sort((a,b)=>b.n-a.n),lim=Number(process.env.LIMITA||1800)*1000,left=()=>Math.max(5000,T0+lim-Date.now());
  const s1=await G.archive(recent.at(-1)?.n-200||J.head-9000);log("servere cu starea ferestrei:",s1.map(s=>host(s.u)).join(", ")||"niciunul");if(s1.length)G.use(s1);await replay(recent,"FEREASTRA",J.hours,left()*.6);
  if(J0){const old=J0.list.sort((a,b)=>b.usd-a.usd),pick=[...new Set([...old.slice(0,140),...old.filter(a=>!a.prop&&a.age>=4&&a.usd>=.015).slice(0,60)])],s2=await G.archive(Math.min(...pick.map(a=>a.n))-400);log("servere cu stare veche de",(J0.hours).toFixed(0),"ore:",s2.map(s=>host(s.u)).join(", ")||"niciunul");
    if(s2.length){G.use(s2);await replay(pick.slice(0,140),"CELE MAI MARI 140 din "+J0.hours.toFixed(0)+" ore (total brut $"+r4(J0.total)+")",0,left()*.6);await replay(pick.slice(140),"FARA SCHIMB IN FONDURI DE PESTE 1 S",0,left())}}
}catch(e){log("reluare",e.message.slice(0,200))}
// ---------- de ce nu merg traseele care par foarte bune: fiecare fond luat separat, cu sume tot mai mari ----------
try{await G.connect("",rpcs);const bad=new Map();for(const o of [...G.paper.values()].filter(o=>o.why==="esueaza").sort((a,b)=>b.n*b.est-a.n*a.est).slice(0,12))for(const l of o.legs){const k=G.pk(l.p)+l.back,b=bad.get(k)||{n:0,l};b.n+=o.n;bad.set(k,b)}
  for(const b of [...bad.values()].sort((a,b)=>b.n-a.n).slice(0,5)){const {p,back}=b.l,src=back?p.y:p.x,dst=back?p.x:p.y,en=src===G.ETH?null:src.pools.filter(q=>!q.ext&&q!==p&&q.X>0).sort((a,b)=>b.X-a.X)[0];if(src!==G.ETH&&!en)continue;const out=[];
    for(const d of [1,10,100,1000]){const w={c:{legs:[{p,back}],pre:en?[{p:en,back:false}]:undefined},xs:[BigInt(Math.round(d/usd()*1e9))*10n**9n]};try{await G.simulate([w],"latest")}catch(e){out.push("$"+d+" "+e.message.slice(0,30));continue}const z=w.c.sim;out.push("$"+d+" "+(z&&z.start?r4(Number(z.out)/10**dst.dec/(Number(z.start)/10**src.dec)/(back?1/p.rate:p.rate),4)+"x din pretul afisat":"nu merge"))}
    const w=G.ETH.t,bal=await G.multi([p.x,p.y].map(t=>[t===G.ETH?w:t.t,"70a08231"+(p.sa||p.a).padStart(64,"0")]));log("fond suspect",p.name,G.pk(p),src.sym+">"+dst.sym,"in",b.n,"trasee esuate; sold real",[p.x,p.y].map((t,i)=>r4(bal[i]?Number(BigInt("0x"+bal[i]))/10**t.dec:0)+" "+t.sym).join(" / "),"|",out.join(" ; "))}}catch(e){log("diagnostic",e.message.slice(0,120))}
const paper=[...G.paper.values()];for(const [w,t] of [["esueaza","par bune, dar schimbul nu se poate executa"],["pierde","par bune pe hartie, dar executate pierd"]]){const l=paper.filter(o=>o.why===w).sort((a,b)=>b.n*b.est-a.n*a.est);log(t+":",l.length,"trasee");
  for(const o of l.slice(0,14))console.log("H",w,JSON.stringify({p:o.p,ori:o.n,est$:r4(o.est*usd(),3),sim$:o.net===null?null:r4(o.net*usd(),3),legs:legInfo(o)}))}
process.exit(0);
