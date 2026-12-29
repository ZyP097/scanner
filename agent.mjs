// Agent automat: scaneaza cateva minute pe fiecare retea si noteaza rezultatele.
// Nu are chei, nu semneaza si nu trimite tranzactii.
import fs from "node:fs";
import {CHAINS,createEngine,pathText,host} from "./engine.js";
const file=process.argv[2]||"agent.json",minutes=Number(process.env.MINUTES||8),end=Date.now()+minutes*60000;
let db={since:Date.now(),runs:0,chains:{},finds:[]};
try{db=JSON.parse(fs.readFileSync(file,"utf8"))}catch{}
const eth=v=>Number(v)/1e18,wait=ms=>new Promise(f=>setTimeout(f,ms));
async function watch(key){
  const G=createEngine(key),s=db.chains[key]??={scans:0,plus:0,held:0,sum:0,best:null};
  const open=new Set(),checks=[];let fails=0,scans=0;
  while(Date.now()<end){
    try{
      if(!G.url)await G.connect();
      await G.ready();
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
  console.log(CHAINS[key].name,"scanari:",scans,"server:",G.url&&host(G.url),"fonduri:",(G.markets||[]).reduce((n,m)=>n+m.pools.length,0)+G.cross.length,JSON.stringify(s));
}
await Promise.all(Object.keys(CHAINS).map(watch));
db.runs++;db.last=Date.now();db.finds=db.finds.slice(0,100);
fs.writeFileSync(file,JSON.stringify(db));
