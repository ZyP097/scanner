// Agent automat: urmareste retelele cu gas mic si noteaza ocaziile gasite.
// Nu are chei, nu semneaza si nu trimite tranzactii: totul este simulat.
import fs from "node:fs";
import {CHAINS,createEngine,pathText,host} from "./engine.js";
const NETS=["base","op","arb"],VERSION=4;
const file=process.argv[2]||"agent.json",minutes=Number(process.env.MINUTES||10),end=Date.now()+minutes*60000;
let db={};try{db=JSON.parse(fs.readFileSync(file,"utf8"))}catch{}
if(db.v!==VERSION)db={v:VERSION,since:Date.now(),runs:0,chains:Object.fromEntries(NETS.map(k=>[k,{tokens:db.chains?.[k]?.tokens||[]}])),finds:[]};
const eth=v=>Number(v)/1e18,wait=ms=>new Promise(f=>setTimeout(f,ms)),log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);

// serverele publice din Chainlist, fara chei si fara urmarire declarata
async function publicServers(){
  try{
    const r=await fetch("https://chainlist.org/rpcs.json",{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("HTTP "+r.status);
    const all=await r.json();
    return Object.fromEntries(NETS.map(k=>[k,(all.find(c=>c.chainId===CHAINS[k].id)?.rpc||[]).filter(x=>x.tracking!=="yes").map(x=>x.url||x)
      .filter(u=>typeof u==="string"&&/^https:\/\/[^${}@]+$/.test(u)).map(u=>u.replace(/\/$/,"")).slice(0,60)]));
  }catch(e){log("Chainlist",e.message);return{}}
}
// Tokenuri noi pentru rularea urmatoare, cate o retea pe rulare: cele mai tranzactionate in pereche cu ETH
// (GeckoTerminal, lichiditate peste 20.000 USD) si lista publica Uniswap. Cele fara fonduri bune sunt ignorate la incarcare.
async function popular(C){
  const vol=new Map();
  for(let p=1;p<=6&&Date.now()<end-20000;p++){
    try{
      const r=await fetch(`https://api.geckoterminal.com/api/v2/networks/${C.gecko}/tokens/0x${C.weth}/pools?page=${p}`,{headers:{accept:"application/json"}});
      if(!r.ok)throw Error("HTTP "+r.status);
      for(const x of(await r.json()).data){
        if(Number(x.attributes.reserve_in_usd)<20000)continue;
        for(const k of ["base_token","quote_token"]){
          const a=x.relationships[k].data.id.split("_").pop().toLowerCase().replace(/^0x/,"");
          if(/^[0-9a-f]{40}$/.test(a)&&!/^0+$/.test(a)&&a!==C.weth)vol.set(a,(vol.get(a)||0)+Number(x.attributes.volume_usd?.h24||0));
        }
      }
    }catch(e){log(C.name,"GeckoTerminal",e.message);await wait(20000)}
    await wait(12000); // limita serviciului gratuit
  }
  return[...vol].sort((a,b)=>b[1]-a[1]).map(x=>x[0]).slice(0,60);
}
async function uniswapList(){
  try{
    const r=await fetch("https://tokens.uniswap.org",{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("HTTP "+r.status);
    const l=(await r.json()).tokens;return Object.fromEntries(NETS.map(k=>[k,l.filter(t=>t.chainId===CHAINS[k].id).map(t=>t.address.toLowerCase().slice(2))]));
  }catch(e){log("lista Uniswap",e.message);return{}}
}
async function watch(key,more,known=[]){
  const G=createEngine(key),C=G.chain,s=db.chains[key]??={};
  for(const k of ["looks","changes","plus","held","sum","all","min","won","wonMs","wonTip","wonNet"])s[k]??=0;s.best??=null;s.lastErr=null;
  const open=new Map(),tracks=[];let started=0,fails=0;
  while(Date.now()<end){
    const t=Date.now();
    try{
      if(!G.url||fails>=5){await G.connect("",more);s.tested=G.servers.length;fails=0;if(G.markets)await G.bench()}
      if(!G.markets){
        await G.ready([],[...new Set([...(s.tokens||[]),...known])]);await G.bench();
        s.servers=G.ranked.map(x=>({h:host(x.u),ms:x.ms,score:x.score}));s.live=G.tag==="pending";s.nTok=G.markets.length;s.pools=G.pools().length;
        if(process.env.SELFTEST)s.selftest=await G.selftest();else delete s.selftest;
        log(C.name,"gata:",s.nTok,"tokenuri,",s.pools,"fonduri, servere",G.ranked.map(x=>host(x.u)+" "+x.score).join(", "),"simulare",G.simOK,"stare",G.tag);
      }
      started||=Date.now();
      const r=await G.scan();s.looks++;fails=0;
      if(r){
        s.changes++;s.routes=r.routes;s.usd=G.usd();
        if(r.best&&(s.best===null||eth(r.best.net)>s.best)){s.best=eth(r.best.net);s.bestPath=pathText(r.best)}
        const now=new Map(r.good.filter(c=>c.net>0n).map(c=>[c.key,c]));
        for(const k of open.keys())if(!now.has(k))open.delete(k);
        for(const [k,c] of now){ // o diferenta de pret se numara o singura data cat ramane deschisa, chiar daca apare pe mai multe trasee
          const pools=c.legs.map(l=>l.p.id||l.p.a),dup=[...open.values()].some(v=>v.some(p=>pools.includes(p)));
          open.set(k,pools);if(dup)continue;
          s.plus++;s.all+=eth(c.net);const hh=((s.hours??={})[new Date(r.at).getUTCHours()]??=[0,0]);hh[0]++;hh[1]+=eth(c.net); // pe ore (UTC): numar si suma
          const f={at:r.at,chain:key,path:pathText(c),x:eth(c.x),net:eth(c.net),gas:Number(c.gas),ms:0,after:null};db.finds.unshift(f);
          tracks.push(G.track(c,r.at).then(async v=>{f.ms=v.ms;f.after=v.after===null?null:eth(v.after);if(v.ms>=C.hold){s.held++;s.sum+=Math.max(0,f.after??0)}
            await wait(3000);const w=await G.winner(c,r.n);if(!w)return; // cine a luat-o si cat a platit
            f.win=w;if(w.bot){s.won++;s.wonMs+=w.ms;s.wonTip+=w.tip;s.wonNet+=f.net}
          }).catch(e=>{s.lastErr=e.message.slice(0,120)}));
        }
      }
    }catch(e){fails++;s.lastErr=e.message.slice(0,120);if(fails%5===1)log(C.name,G.url&&host(G.url),e.message.slice(0,200));if(!G.markets)G.url=null;await wait(1000)}
    await wait(Math.max(10,C.every-(Date.now()-t)));
  }
  await Promise.race([Promise.all(tracks),wait(15000)]);
  if(process.env.SELFTEST&&G.markets)try{ // cele mai bune trasee acum, pentru verificare
    let r;for(let k=0;k<20&&!r;k++){r=await G.scan({full:true});await wait(300)}
    if(r)s.top=[`gas ${Number(G.price)/1e9} gwei, l1 ${eth(G.l1)}`,...r.good.map(c=>`${pathText(c)} | est ${c.est.toFixed(7)} sim ${eth(c.net).toFixed(7)} suma ${eth(c.x).toFixed(4)} gas ${c.gas} marja ${(c.mar*100).toFixed(4)}%`)];
  }catch(e){s.top=[e.message]}
  s.reads=G.stat.reads;s.stale=G.stat.stale;s.ranked=G.ranked.map(x=>host(x.u)+" "+x.score);
  if(started)s.min+=(Math.min(Date.now(),end)-started)/60000;
  log(C.name,JSON.stringify({...s,tokens:undefined}));
}
const [more,known]=await Promise.all([publicServers(),uniswapList()]);
const turn=NETS[db.runs%NETS.length],fresh=popular(CHAINS[turn]).then(l=>{if(l.length>=5)db.chains[turn].tokens=l});
await Promise.all(NETS.map(k=>watch(k,more[k],known[k])));
await Promise.race([fresh,wait(30000)]);
db.runs++;db.last=Date.now();db.minutes=minutes;db.finds=db.finds.slice(0,300);
fs.writeFileSync(file,JSON.stringify(db));process.exit(0);
