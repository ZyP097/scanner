// Agent automat: scaneaza cateva minute pe fiecare retea si noteaza rezultatele.
// Nu are chei, nu semneaza si nu trimite tranzactii.
import fs from "node:fs";
import {CHAINS,createEngine,pathText,host} from "./engine.js";
// Ethereum nu mai este scanat: costul de gas depaseste marjele gasite.
const NETS=["base","arb","op"];
const file=process.argv[2]||"agent.json",minutes=Number(process.env.MINUTES||10),end=Date.now()+minutes*60000+90000;
let db={since:Date.now(),runs:0,chains:{},finds:[]};
try{db=JSON.parse(fs.readFileSync(file,"utf8"))}catch{}
delete db.chains.eth;
const eth=v=>Number(v)/1e18,wait=ms=>new Promise(f=>setTimeout(f,ms));
// cele mai tranzactionate tokenuri in pereche cu ETH (GeckoTerminal), cu lichiditate de peste 20.000 USD
async function popular(C){
  const vol=new Map();
  for(let p=1;p<=4;p++){
    try{
      const r=await fetch(`https://api.geckoterminal.com/api/v2/networks/${C.gecko}/tokens/0x${C.weth}/pools?page=${p}`,{headers:{accept:"application/json"}});
      if(!r.ok)throw Error("HTTP "+r.status);
      for(const x of(await r.json()).data){
        if(Number(x.attributes.reserve_in_usd)<20000)continue;
        for(const k of ["base_token","quote_token"]){
          const a=x.relationships[k].data.id.split("_").pop().toLowerCase().replace(/^0x/,"");
          if(/^[0-9a-f]{40}$/.test(a)&&a!==C.weth)vol.set(a,(vol.get(a)||0)+Number(x.attributes.volume_usd?.h24||0));
        }
      }
    }catch(e){console.log(C.name,"GeckoTerminal",e.message)}
    await wait(7000); // limita serviciului gratuit
  }
  return[...vol].sort((a,b)=>b[1]-a[1]).map(x=>x[0]).slice(0,40);
}
const lists={};
async function watch(key){
  const G=createEngine(key),s=db.chains[key]??={scans:0,plus:0,held:0,sum:0,best:null};
  s.since??=Date.now();const extra=lists[key]?.length?lists[key]:s.tokens||[];s.tokens=extra;
  const open=new Set(),checks=[];let fails=0,scans=0;
  while(Date.now()<end){
    try{
      if(!G.url){await G.connect();s.servers=G.servers.map(x=>({h:host(x.u),ms:x.ok?x.ms:null}))}
      await G.ready([],extra);
      const r=await G.scan();
      if(r){
        scans++;s.scans++;fails=0;
        if(r.best&&(s.best===null||eth(r.best.net)>s.best))s.best=eth(r.best.net);
        const now=new Set(r.good.filter(c=>c.net>0n).map(c=>c.key)),c=r.best;
        for(const k of open)if(!now.has(k))open.delete(k);
        if(c?.net>0n&&!open.has(c.key)){ // o ocazie se numara o singura data cat ramane deschisa
          open.add(c.key);s.plus++;
          const f={at:Date.now(),chain:key,n:r.n,path:pathText(c),x:eth(c.x),net:eth(c.net),after:null};
          db.finds.unshift(f);
          checks.push(G.recheck(c,r.n).then(v=>{if(v===null)return;f.after=eth(v);if(v>0n){s.held++;s.sum+=eth(v)}}).catch(()=>{}));
        }
      }
    }catch(e){
      if(++fails%5===1)console.log(key,G.url&&host(G.url),e.message);
      try{if(G.url)await G.nextServer()}catch{G.url=null}
      await wait(3000);
    }
    await wait(G.chain.wait);
  }
  await Promise.all(checks);
  s.pools=(G.markets||[]).reduce((n,m)=>n+m.pools.length,0)+G.cross.length;s.nTok=(G.markets||[]).length;
  console.log(CHAINS[key].name,"scanari:",scans,"server:",G.url&&host(G.url),"fonduri:",(G.markets||[]).reduce((n,m)=>n+m.pools.length,0)+G.cross.length,JSON.stringify(s));
}
for(const k of NETS)lists[k]=await popular(CHAINS[k]);
await Promise.all(NETS.map(watch));
db.runs++;db.last=Date.now();db.finds=db.finds.slice(0,100);
fs.writeFileSync(file,JSON.stringify(db));
