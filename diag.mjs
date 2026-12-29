// verificare: functia winner() pe doua cazuri cunoscute, comparata cu socoteala facuta separat
import {createEngine} from "./engine.js";import {NETS} from "./nets.js";
const all=await (await fetch("https://chainlist.org/rpcs.json")).json(),rpcs=all.find(c=>c.chainId===56).rpc.map(r=>r.url||r).filter(u=>/^https:\/\/[^${}@]+$/.test(u)).map(u=>u.replace(/\/$/,"")).slice(0,50);
const G=createEngine({...NETS.bsc,rpcs:[]});await G.connect("",rpcs);await G.learnChain();
const P=["172fcd41e0913e95784454622d1c3724f546f849","b754f10cebf50b8862444cf4d6c1cc31a3b71c18","fc58462502b7c47f166292df6e6b11e1ae41f314","320e8096e5e7a46e43446141a5b15d801fc596f5","32c51041f3d7a66ac14aba7485444efb6e15efe1"];
console.log(await G.adopt(P.map(a=>({a,n:"p"})),460));await G.bench(2);
const by=a=>G.pools().find(p=>p.a===a);
for(const [n,l,net] of [[142171832,[3,4,0],.10864663],[142171837,[0,1,2],.00490659]]){
  const c={legs:l.map(i=>({p:by(P[i]),back:false})),net:BigInt(Math.round(net*1e18))};if(c.legs.some(x=>!x.p)){console.log("lipseste fondul",l,c.legs.map(x=>!!x.p));continue}
  try{console.log(n,await G.winner(c,n))}catch(e){console.log(n,"eroare",e.message)}
}
const h=Number(await (async()=>G.head)());console.log("lag pe un bloc vechi (ora blocului):",await G.lag(142171832,0));
process.exit(0);
