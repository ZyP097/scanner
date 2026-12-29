// verificare unica, doar citire: unde au ajuns banii din tranzactia de la blocul 142171833
const TX="0x8dad4304567f25b915aa33bb1742ee8e34d95e9a6069b228168ec5520797986d",WB="0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c";
const hx=n=>"0x"+n.toString(16),low=a=>(a||"").toLowerCase();
const all=await (await fetch("https://chainlist.org/rpcs.json")).json();
let urls=[...new Set(all.find(c=>c.chainId===56).rpc.map(r=>r.url||r).filter(u=>/^https:\/\/[^$]+$/.test(u)))];
async function call(u,m,p,t=12000){const r=await fetch(u,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:m,params:p}),signal:AbortSignal.timeout(t)});const j=await r.json();if(j.error)throw Error(JSON.stringify(j.error).slice(0,140));if(j.result==null)throw Error("gol");return j.result}
const live=(await Promise.all(urls.map(async u=>{const t=Date.now();try{await call(u,"eth_blockNumber",[],4000);return{u,t:Date.now()-t}}catch{return null}}))).filter(Boolean).sort((a,b)=>a.t-b.t);urls=live.map(o=>o.u);
async function any(m,p){let e;for(const u of urls){try{return await call(u,m,p)}catch(x){e=x}}throw e||Error("nimeni")}
const rc=await any("eth_getTransactionReceipt",[TX]),n=Number(rc.blockNumber),me=low(rc.from),pad=a=>a.slice(2).padStart(64,"0");
console.log("expeditor",me,"catre",low(rc.to),"bloc",n,"loguri",rc.logs.length);
const N={"0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef":"Transfer","0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c":"Deposit","0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65":"Withdrawal"};
for(const l of rc.logs)if(low(l.address)===WB)console.log("  WBNB",N[l.topics[0]]||l.topics[0].slice(0,10),l.topics.slice(1).map(t=>"0x"+t.slice(26,40)).join(" -> "),(Number(BigInt(l.data.slice(0,66)))/1e18).toFixed(8));
const wb=async(a,k)=>{for(const u of urls){try{return Number(BigInt(await call(u,"eth_call",[{to:WB,data:"0x70a08231"+pad(a)},hx(k)])))/1e18}catch{}}return NaN},nb=async(a,k)=>{for(const u of urls){try{return Number(BigInt(await call(u,"eth_getBalance",[a,hx(k)])))/1e18}catch{}}return NaN};
console.log("sold WBNB inainte/dupa:",await wb(me,n-1),await wb(me,n),"| BNB:",await nb(me,n-1),await nb(me,n));
const bl=await any("eth_getBlockByNumber",[hx(n),true]);const who=new Map([[low(bl.miner),"validator"],["0xffffffffffffffffffffffffffffffffffffFFFE".toLowerCase(),"sistem"]]);
for(const t of bl.transactions.slice(0,8)){who.set(low(t.from),"poz "+Number(t.transactionIndex)+" expeditor");if(t.to&&!who.has(low(t.to)))who.set(low(t.to),"poz "+Number(t.transactionIndex)+" destinatar")}
for(const l of rc.logs)for(const t of l.topics.slice(1))if(/^0x0{24}/.test(t)&&!who.has("0x"+t.slice(26)))who.set("0x"+t.slice(26),"in loguri");
for(const [a,q] of who){const [x,y]=await Promise.all([nb(a,n-1),nb(a,n)]);if(Math.abs(y-x)>1e-4)console.log("  BNB",a,q,(y-x).toFixed(6))}
let ok=false;for(const u of urls){for(const [m,p] of [["debug_traceTransaction",[TX,{tracer:"callTracer"}]],["trace_transaction",[TX]]]){try{const r=await call(u,m,p,15000);
  const out=[];const walk=c=>{if(c.value&&BigInt(c.value)>0n)out.push([c.type,low(c.from),low(c.to),Number(BigInt(c.value))/1e18]);(c.calls||[]).forEach(walk)};
  if(Array.isArray(r))for(const c of r){if(c.action?.value&&BigInt(c.action.value)>0n)out.push([c.action.callType,low(c.action.from),low(c.action.to),Number(BigInt(c.action.value))/1e18])}else walk(r);
  console.log("urma de la",new URL(u).host,m);for(const o of out)console.log("   ",...o);ok=true;break}catch{}}if(ok)break}
if(!ok)console.log("niciun server public nu da urma tranzactiei");
