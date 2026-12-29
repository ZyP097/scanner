// arata compact rezultatele unui fisier al agentului vechi
import fs from "node:fs";
const [,,file,tag]=process.argv;let d;try{d=JSON.parse(fs.readFileSync(file,"utf8"))}catch(e){console.log(tag,"fara rezultat",e.message);process.exit()}
const a=d.chains.arb,{list,servers,hours,...r}=a,u=a.usd||0,f=d.finds.filter(x=>x.chain==="arb").reverse();
console.log("#",tag,JSON.stringify({...r,top:undefined}));for(const t of r.top||[])console.log("#",tag,"top",t);
console.log("#",tag,"servere",(servers||[]).map(s=>s.h+" "+s.ms).join(", "),"| ocazii",f.length,"total $",f.reduce((s,x)=>s+x.net*u,0).toFixed(4));
for(const x of f)console.log("$",tag,JSON.stringify({t:new Date(x.at).toISOString().slice(11,23),n:x.n,p:x.path,x:+x.x.toPrecision(4),usd:+(x.net*u).toPrecision(4),gas:x.gas,ms:x.ms,at3:x.at3!==undefined?+(x.at3*u).toPrecision(3):undefined,at10:x.at10!==undefined?+(x.at10*u).toPrecision(3):undefined,old:x.old,win:x.win&&{b:x.win.bot,ms:x.win.ms,kept:x.win.kept!==undefined?+(x.win.kept*u).toPrecision(3):undefined,paid:x.win.paid?+(x.win.paid*u).toPrecision(3):x.win.paid,tx:x.win.tx,tr:x.win.trades},legs:x.legs}));
