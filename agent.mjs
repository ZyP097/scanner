// Agent automat: urmareste mai multe retele cu gas mic si noteaza ocaziile gasite si cat rezista.
// Nu are chei, nu semneaza si nu trimite tranzactii: totul este simulat.
//   node agent.mjs rezultate.json            porneste cate un proces pentru fiecare retea
import fs from "node:fs";
import {fork} from "node:child_process";
import {CHAINS,createEngine,pathText,host} from "./engine.js";
import {NETS} from "./nets.js";
const VERSION=6,MINUSD=.005, // sub jumatate de cent nu conteaza: se pierde in variatia gasului
  wait=ms=>new Promise(f=>setTimeout(f,ms)),eth=v=>Number(v)/1e18,log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);
const read=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,"utf8"))}catch{return d}};

// ---------- procesul unei retele ----------
async function child({key,list,px,rpcs,minutes,self,wide}){
  const N=NETS[key],main=!!N.main,G=createEngine(main?key:{...N,rpcs:[]}),C=G.chain;if(main)C.v4=N.v4;G.wide=!!wide;
  const s={looks:0,changes:0,plus:0,all:0,held:0,sum:0,h3:0,s3:0,h10:0,s10:0,won:0,wonMs:0,wonTip:0,wonNet:0,wonGot:0,lagN:0,lagMs:0,min:0,best:null,lastErr:null,hours:{}},finds=[],tracks=[];
  const open=new Map(),until=Date.now()+(minutes+(wide?12:6))*60000;let end=0,started=0,fails=0,first=true;
  while(Date.now()<(end||until)){
    const t=Date.now();
    try{
      if(!G.url||fails>=5){await G.connect("",rpcs);s.tested=G.servers.length;fails=0;if(!main&&!C.block0){await G.learnChain();C.block0=1}if(G.markets)await G.bench()}
      if(!end){
        if(!await G.wrapOK()){s.lastErr="moneda rețelei nu poate fi folosită în simulare";break}
        if(main)await G.ready();
        if(wide){const a=await G.active(),have=new Set(list.map(o=>o.a)),extra=a.list.filter(o=>!have.has(o.a));log(N.name,"active in 12 ore:",a.total,"fonduri, noi",extra.length,"ferestre esuate",a.bad+"/"+a.windows);list=[...list,...extra]}
        const got=await G.adopt(list,px);G.prune();if(!G.pools().length){s.lastErr="niciun fond utilizabil din "+list.length;break}
        await G.bench();
        Object.assign(s,{servers:G.ranked.map(x=>({h:host(x.u),ms:x.ms,u:x.u})),nTok:G.markets.length,pools:G.pools().length,block:Math.round(C.block),hold:C.hold,simOK:G.simOK});
        if(self){const n={};for(const p of G.pools()){const k=p.name.replace(/ [\d,]+%$/,"")+" ["+p.t+"]";n[k]=(n[k]||0)+1}s.dex=n;s.got=got}
        log(N.name,"gata:",s.nTok,"tokenuri,",s.pools,"fonduri din",list.length,"adrese, bloc",s.block,"ms, servere",G.ranked.map(x=>host(x.u)+" "+x.score).slice(0,4).join(", "),"stare",G.tag);
        started=Date.now();end=started+minutes*60000;
      }
      const r=await G.scan({tip:0n});s.looks++;fails=0;
      if(r){
        if(!r.same)s.changes++;s.routes=r.routes;s.gas=Number(r.price)/1e9;s.usd=G.usd()||px;
        if(r.best&&(s.best===null||eth(r.best.net)>s.best)){s.best=eth(r.best.net);s.bestPath=pathText(r.best)}
        if(!r.same)for(const k of open.keys())if(!r.keys.has(k))open.delete(k);
        for(const c of r.good)if(eth(c.net)*s.usd>=MINUSD&&!open.has(c.key)){ // o diferenta de pret se numara o singura data cat ramane deschisa, chiar daca apare pe mai multe trasee
          const pools=c.legs.map(l=>l.p.id||l.p.a),dup=[...open.values()].some(v=>v.some(p=>pools.includes(p)));
          open.set(c.key,pools);if(dup)continue;
          s.plus++;s.all+=eth(c.net);const hh=s.hours[new Date(r.at).getUTCHours()]??=[0,0];hh[0]++;hh[1]+=eth(c.net);
          const f={at:r.at,chain:key,n:r.n,path:pathText(c),x:eth(c.x),net:eth(c.net),gas:Number(c.gas),ms:0,after:null};if(first)f.old=true;finds.push(f); // old: era deja acolo cand am inceput
          if(key==="bsc")G.lag(r.n,r.at).then(v=>{if(v!==null){f.lag=v;s.lagN++;s.lagMs+=v}}).catch(()=>{});
          tracks.push(G.track(c,r.at).then(async v=>{
            if(v.ms>=C.hold||f.net*s.usd>=.2)f.legs=c.legs.map(({p,back})=>({p:p.id||p.a,t:p.t,x:p.x.t,y:p.y.t,back,X:p.X,Y:p.Y,h:p.hooks})); // pentru verificare
            f.ms=v.ms;f.after=v.after===null?null:eth(v.after);const at=t=>eth(v.at[t]??0n);
            if(v.ms>=C.hold){s.held++;s.sum+=Math.max(0,f.after??0)}
            if(v.ms>=3000){s.h3++;s.s3+=at(3000);f.at3=at(3000)}
            if(v.ms>=10000){s.h10++;s.s10+=at(10000);f.at10=at(10000)}
            if(v.ms>=10000)return;
            await wait(3000);const w=await G.winner(c,r.n);if(!w)return; // cine a luat-o si cat a platit
            f.win=w;if(w.bot){s.won++;s.wonMs+=w.ms;s.wonTip+=w.tip;s.wonGot+=w.got;s.wonNet+=f.net}
          }).catch(e=>{s.lastErr=e.message.slice(0,140)}));
        }
        if(!r.same)first=false;
      }
    }catch(e){fails++;s.lastErr=e.message.slice(0,140);if(fails%5===1)log(N.name,G.url&&host(G.url),e.message.slice(0,200));if(!end)G.url=null;await wait(1500)}
    await wait(Math.max(10,(wide?2500:C.every)-(Date.now()-t)));
  }
  if(started){
    s.min=(Math.min(Date.now(),end)-started)/60000;await Promise.race([Promise.all(tracks),wait(wide?190000:45000)]);
    if(self)try{let r;for(let k=0;k<12&&!r;k++){r=await G.scan({full:true,tip:0n});await wait(400)}if(r)s.top=r.good.slice(0,6).map(c=>`${pathText(c)} | est ${c.est.toPrecision(3)} sim ${eth(c.net).toPrecision(3)} suma ${eth(c.x).toPrecision(3)}`)}catch{}
  }
  s.reads=G.stat.reads;s.stale=G.stat.stale;return{s,finds};
}

// ---------- surse publice ----------
async function json(u,ms=20000){const r=await fetch(u,{signal:AbortSignal.timeout(ms),headers:{accept:"application/json"}});if(!r.ok)throw Error("HTTP "+r.status);return r.json()}
// serverele publice din Chainlist, fara chei si fara urmarire declarata
async function publicServers(){
  try{
    const all=await json("https://chainlist.org/rpcs.json",30000);
    return Object.fromEntries(Object.entries(NETS).map(([k,n])=>[k,(all.find(c=>c.chainId===(n.id??CHAINS[k].id))?.rpc||[]).filter(x=>x.tracking!=="yes").map(x=>x.url||x)
      .filter(u=>typeof u==="string"&&/^https:\/\/[^${}@]+$/.test(u)).map(u=>u.replace(/\/$/,"")).slice(0,50)]));
  }catch(e){log("Chainlist",e.message);return{}}
}
// fondurile unei retele din DexScreener: pornim de la moneda ei si mergem din token in token
async function crawl(key,max=60){
  const N=NETS[key],ZERO="0".repeat(40),pools=new Map(),toks=new Map(),done=new Set(),hex=a=>(a||"").toLowerCase().replace(/^0x/,"");let w=N.weth||CHAINS[key]?.weth||null,px=0,err=0;
  const ask=async t=>{
    done.add(t);
    for(let k=0;k<4;k++){try{
      for(const p of await json(`https://api.dexscreener.com/token-pairs/v1/${N.slug}/0x${t}`)){
        const a=hex(p.pairAddress),q=[p.baseToken,p.quoteToken],liq=p.liquidity?.usd||0,vol=p.volume?.h24||0;if(!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(a)||liq<2000)continue;
        pools.set(a,{a,n:p.dexId.replace(/^0x.*/,"DEX")+(p.labels?.length?" "+p.labels[0]:""),liq});
        for(const x of q){const h=hex(x.address);if(!/^[0-9a-f]{40}$/.test(h))continue;const o=toks.get(h)||{h,s:x.symbol,liq:0,v:0};o.liq+=liq;o.v+=vol;toks.set(h,o)}
        const nat=h=>h===w||h===ZERO;if(nat(hex(q[0].address))&&Number(p.priceUsd))px=Number(p.priceUsd);else if(!px&&nat(hex(q[1].address))&&Number(p.priceUsd)&&Number(p.priceNative))px=Number(p.priceUsd)/Number(p.priceNative);
      }
      break;
    }catch(e){err++;await wait(/429/.test(e.message)?8000:1000)}}
    await wait(230); // limita serviciului: 300 de cereri pe minut
  };
  for(const t of [w,ZERO])if(t)await ask(t);
  if(!w){const c=[...toks.values()].filter(o=>o.s==="W"+N.sym).sort((a,b)=>b.liq-a.liq)[0];if(c){w=c.h;await ask(w)}}
  while(done.size<max){const t=[...toks.values()].filter(o=>!done.has(o.h)).sort((a,b)=>b.liq+b.v-a.liq-a.v)[0];if(!t)break;await ask(t.h)}
  if(!w&&toks.size){const c=[...toks.values()].filter(o=>o.s==="W"+N.sym).sort((a,b)=>b.liq-a.liq)[0];if(c)w=c.h}
  return{w,px,at:Date.now(),err,list:[...pools.values()].sort((a,b)=>b.liq-a.liq).slice(0,450).map(({a,n})=>({a,n}))};
}

// ---------- procesul principal ----------
async function parent(){
  const file=process.argv[2]||"agent.json",minutes=Number(process.env.MINUTES||10),self=!!process.env.SELFTEST,par=Number(process.env.PARALLEL||9);
  let db=read(file,{});if(db.v!==VERSION)db={v:VERSION,since:Date.now(),runs:0,chains:{},finds:[]};
  // BNB Chain, unde castigatorul ramane cu aproape tot, este urmarita mult mai mult timp. Celelalte: o rulare repede, pe fondurile mari,
  // apoi una larga si lenta, prin toate fondurile active din ultimele 12 ore (acolo ar trebui sa reziste mai mult)
  const wide=process.env.WIDE?process.env.WIDE==="1":db.runs%2===1,CORE=wide?["bsc","base"]:["polygon","base","arb","avax","hyper"];
  const rest=Object.keys(NETS).filter(k=>k!=="bsc"&&!CORE.includes(k)),m=(wide?8:7)-CORE.length,turn=Array.from({length:m},(_,i)=>rest[((db.runs>>1)*m+i)%rest.length]);
  const plan=process.env.NETS?process.env.NETS.split(",").map(k=>({k,wide,minutes})):[{k:"bsc",wide:false,minutes:minutes*3.5},...[...CORE,...turn].map(k=>({k,wide,minutes}))];
  const todo=plan.filter(o=>NETS[o.k]),keys=[...new Set(todo.map(o=>o.k))];log(todo.map(o=>o.k+(o.wide?" larg ":" ")+o.minutes+" min").join(", "));
  const more=await publicServers(),ready=[],jobs=[];let crawling=true;
  const crawler=(async()=>{for(const k of keys){
    const c=db.chains[k]??={};
    if(!c.list||!c.px||Date.now()-(c.listAt||0)>8*3600e3)try{const r=await crawl(k);log(NETS[k].name,"DexScreener:",r.list.length,"fonduri, pret",r.px,"erori",r.err);if(r.list.length){c.list=r.list;c.px=r.px;c.w=r.w;c.listAt=r.at}}catch(e){log(NETS[k].name,"DexScreener",e.message)}
    ready.push(...todo.filter(o=>o.k===k));
  }crawling=false})();
  const worker=async()=>{
    while(crawling||ready.length){
      const o=ready.shift();if(!o){await wait(300);continue}
      const {k,wide,minutes}=o;
      const c=db.chains[k],list=c.list;if(!list?.length){c.lastErr="fara fonduri in DexScreener";continue}
      const res=await new Promise(f=>{
        const p=fork(process.argv[1],["child"]);let out=null;const kill=setTimeout(()=>p.kill("SIGKILL"),(minutes+(wide?18:9))*60000);
        p.on("message",m=>{if(m==="gata?")p.send({key:k,list,px:c.px,w:c.w,rpcs:more[k]||[],minutes,self,wide});else{out=m;p.kill()}});
        p.on("exit",()=>{clearTimeout(kill);f(out)});
      });
      if(!res){c.lastErr="procesul s-a oprit";continue}
      const {s,finds}=res;for(const x of ["looks","changes","plus","all","held","sum","h3","s3","h10","s10","won","wonMs","wonTip","wonNet","wonGot","lagN","lagMs","min"])c[x]=(c[x]||0)+(s[x]||0);
      for(const [h,v] of Object.entries(s.hours)){const o=(c.hours??={})[h]??=[0,0];o[0]+=v[0];o[1]+=v[1]}
      if(s.best!==null&&(c.best==null||s.best>c.best)){c.best=s.best;c.bestPath=s.bestPath}
      for(const x of ["servers","tested","nTok","pools","routes","block","hold","usd","gas","lastErr","reads","stale","dex","got","top","simOK"])if(s[x]!==undefined)c[x]=s[x];
      c.lastAt=Date.now();if(wide)c.widePools=s.pools;db.finds.unshift(...finds.reverse());
      log(NETS[k].name,JSON.stringify({...s,servers:undefined,dex:undefined,top:undefined,hours:undefined}));
    }
  };
  for(let i=0;i<par;i++)jobs.push(worker());await Promise.all([crawler,...jobs]);
  db.runs++;db.last=Date.now();db.finds=db.finds.sort((a,b)=>b.at-a.at).slice(0,400);
  fs.writeFileSync(file,JSON.stringify(db));process.exit(0);
}
if(process.argv[2]==="child"){
  process.on("message",async m=>{if(m.w&&!NETS[m.key].main)NETS[m.key].weth=m.w;let r;try{r=await child(m)}catch(e){r={s:{lastErr:e.message,hours:{},best:null},finds:[]}}process.send(r)});
  process.send("gata?");
}else parent();
