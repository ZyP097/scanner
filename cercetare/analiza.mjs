// Grupeaza randurile "$" ale scannerului extins: trasee care se suprapun in timp si trec prin acelasi fond = o singura ocazie (se ia cel mai bun).
//   node cercetare/analiza.mjs log1.txt log2.txt
import fs from "node:fs";
const BT=new Set(["WETH","USDC","USDC.e","USDT","WBTC","ARB","LINK","DAI"]),BD=new Set(["Uniswap V3","Camelot V2","Camelot V3","Camelot V4"]);
let minutes=0;const all=[];
for(const file of process.argv.slice(2)){
  const rows=[];for(const raw of fs.readFileSync(file,"utf8").split("\n")){const l=raw.replace(/^\S*Z /,"");if(l.startsWith("$ {"))try{rows.push(JSON.parse(l.slice(2)))}catch{}const m=l.match(/SFARSIT (\{.*?\}) cel mai/);if(m)minutes+=JSON.parse(m[1]).minute}
  const ms=t=>{const [h,m,s]=t.split(":").map(Number);return((h*60+m)*60+s)*1000};for(const r of rows){r.a=ms(r.t);r.z=r.a+(r.ms||0)+500;r.pools=r.legs.map(l=>l.split("|")[1]);r.file=file}
  rows.sort((x,y)=>x.a-y.a);const g=[];for(const r of rows){const hit=g.filter(q=>q.z>=r.a&&q.m.some(x=>x.pools.some(p=>r.pools.includes(p))));let q;if(hit.length){q=hit[0];for(const h of hit.slice(1)){q.m.push(...h.m);q.z=Math.max(q.z,h.z);g.splice(g.indexOf(h),1)}}else g.push(q={m:[],z:0,file});q.m.push(r);q.z=Math.max(q.z,r.z)}
  all.push(...g);
}
const at=(r,t)=>r.at?.[t]>0?r.at[t]:0;
for(const q of all){q.best=q.m.reduce((a,b)=>b.net$>a.net$?b:a);q.v=q.best.net$;q.max=Math.max(...q.m.map(r=>r.max?.usd??r.net$));q.s1=Math.max(...q.m.map(r=>at(r,1000)));q.s3=Math.max(...q.m.map(r=>at(r,3000)));q.s10=Math.max(...q.m.map(r=>at(r,10000)));q.ms=Math.max(...q.m.map(r=>r.ms||0));q.aave=Math.max(...q.m.map(r=>r.aave$));q.old=q.m.some(r=>r.old);q.D=new Set(q.best.dex.filter(d=>!BD.has(d)));q.T=new Set(q.best.tok.filter(t=>!BT.has(t)));q.base=q.m.some(r=>r.baza)}
const h=minutes/60,s=(l,f)=>l.reduce((a,q)=>a+f(q),0),d=v=>"$"+v.toFixed(4),neu=all.filter(q=>!q.old);
console.log("minute masurate",minutes.toFixed(1),"| randuri",s(all,q=>q.m.length),"| ocazii distincte",all.length,"din care deja deschise la pornire",all.length-neu.length);
const line=(n,l)=>console.log(n.padEnd(34),"numar",String(l.length).padStart(4),"| valoare",d(s(l,q=>q.v)),"| pe ora",d(s(l,q=>q.v)/h),"| pe ora dupa taxa Aave",d(s(l,q=>Math.max(0,q.aave))/h));
line("toate cele noi",neu);line("vazute si de platforma (baza)",neu.filter(q=>q.base));for(const m of [.005,.05,.5])line("  de cel putin $"+m,neu.filter(q=>q.v>=m));
for(const [n,k,t] of [["inca deschise dupa 1 s","s1",1000],["inca deschise dupa 3 s","s3",3000],["inca deschise dupa 10 s","s10",10000]]){const l=neu.filter(q=>q.ms>=t);console.log(n.padEnd(34),"numar",String(l.length).padStart(4),"| valoarea ramasa atunci",d(s(l,q=>q[k])),"| pe ora",d(s(l,q=>q[k])/h))}
const tab=(title,f)=>{const m=new Map();for(const q of neu)for(const k of f(q)){const o=m.get(k)||{n:0,v:0,s1:0,s3:0};o.n++;o.v+=q.v;o.s1+=q.s1;o.s3+=q.s3;m.set(k,o)}console.log("\n"+title);for(const [k,o] of [...m].sort((a,b)=>b[1].v-a[1].v).slice(0,30))console.log(" ",String(k).padEnd(40),"numar",o.n,"valoare",d(o.v),"pe ora",d(o.v/h),"dupa 1 s",d(o.s1),"dupa 3 s",d(o.s3))};
tab("pe DEX (cel mai bun traseu)",q=>[...new Set(q.best.dex)]);tab("pe token",q=>q.best.tok);tab("ce i-ar trebui platformei ca sa o vada",q=>[[...q.D,...q.T].join(" + ")||"nimic, o vede deja"]);
const won=neu.flatMap(q=>q.m.filter(r=>r.win?.b).slice(0,1));console.log("\ncastigate de altii:",won.length,"| cu castig pastrat cunoscut $",won.reduce((a,r)=>a+(r.win.kept||0),0).toFixed(4),"| platit gaz $",won.reduce((a,r)=>a+(r.win.paid||0),0).toFixed(4),"| timp median pana la castigator",won.map(r=>r.win.ms).sort((a,b)=>a-b)[won.length>>1],"ms");
console.log("\nDETALII, cele mai valoroase");for(const q of [...neu].sort((a,b)=>b.v-a.v).slice(0,Number(process.env.N||25)))show(q);
console.log("\nCELE CARE AU DURAT PESTE 3 SECUNDE (inclusiv cele deja deschise)");for(const q of all.filter(q=>q.ms>=3000).sort((a,b)=>b.s3-a.s3).slice(0,60))show(q);
function show(q){const r=q.best;console.log(r.t,q.old?"[veche]":"",r.p,"| suma $"+r.x$,"net $"+r.net$,"brut $"+r.brut$,"dupa Aave $"+r.aave$,"alt pret $"+r.alt$,"| max $"+(r.max?.usd??"?")+" la $"+(r.max?.x??"?"),"| ms",q.ms,JSON.stringify(r.at||{}),r.rupt?"RUPT":"",r.deschisLaFinal?"DESCHISA LA FINAL":"","| castigator",JSON.stringify(r.win||null),"| variante",q.m.length,"\n     ",r.legs.join(" ; "))}
