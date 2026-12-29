// verificare unica, doar citire: ocazia care parea ca tine 10 secunde pe BNB Chain
const TX="0xdd5ba88224fe376c1fc08f144673b21d48a03213667a74244ad9ab83965e1a05",N=142157468,PM="0x28e2ea090877bf75740558f6bfb36a5ffee9e9df",POSM="0x7a4a5c919ae2541aed11041a1aeee68f1287f95b";
const hx=n=>"0x"+n.toString(16),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const all=await (await fetch("https://chainlist.org/rpcs.json")).json();
const urls=[...new Set(all.find(c=>c.chainId===56).rpc.map(r=>r.url||r).filter(u=>/^https:\/\/[^$]+$/.test(u)))];
async function call(u,m,p,t=9000){const r=await fetch(u,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:m,params:p}),signal:AbortSignal.timeout(t)});const j=await r.json();if(j.error)throw Error(JSON.stringify(j.error).slice(0,160));if(j.result==null)throw Error("gol");return j.result}
async function any(m,p,ok=()=>true){let e;for(const u of urls){try{const r=await call(u,m,p);if(ok(r))return r}catch(x){e=x}}throw e||Error("nimeni")}
console.log("servere",urls.length);
const rc=await any("eth_getTransactionReceipt",[TX]),tx=await any("eth_getTransactionByHash",[TX]);
console.log("tx bloc",Number(rc.blockNumber),"from",tx.from,"to",tx.to,"status",rc.status,"gas",Number(rc.gasUsed),"pret",Number(rc.effectiveGasPrice)/1e9,"loguri",rc.logs.length);
const T="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",S4="0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
const s=v=>{v=BigInt.asIntN(256,BigInt("0x"+v));return Number(v)/1e18};
for(const l of rc.logs){const a=l.address.toLowerCase(),d=l.data.slice(2),w=[];for(let i=0;i<Math.min(6,d.length/64);i++)w.push(s(d.slice(i*64,i*64+64)).toPrecision(8));
  if(l.topics[0]===T)console.log("  transfer",a,"0x"+l.topics[1].slice(26),"->","0x"+l.topics[2].slice(26),w[0]);
  else console.log("  log",a,l.topics[0].slice(0,10),l.topics.slice(1).map(t=>t.slice(0,66)).join(" "),w.join(" "))}
const ids=[...new Set(rc.logs.filter(l=>l.address.toLowerCase()===PM&&l.topics[0]===S4).map(l=>l.topics[1]))];
for(const id of ids){
  const k=await any("eth_call",[{to:POSM,data:"0x86b6be7d"+id.slice(2,52)+"0".repeat(14)},"latest"]).catch(e=>e.message);
  console.log("fond v4",id,"cheie",String(k).match(/[0-9a-f]{64}/g)?.map(x=>x.replace(/^0+/,"")||"0").join(" | "));
  let L=[];for(let a=N-600;a<N+1200;a+=300){try{L.push(...await any("eth_getLogs",[{fromBlock:hx(a),toBlock:hx(a+299),address:PM,topics:[S4,id]}],Array.isArray))}catch(e){console.log("  loguri",a,e.message)}}
  console.log("  schimburi in",N-600,"..",N+1200,":",L.length);
  for(const l of L.slice(0,60)){const d=l.data.slice(2),a0=s(d.slice(0,64)),a1=s(d.slice(64,128));const fee=parseInt(d.slice(320,384),16);console.log("   ",Number(l.blockNumber)-N,l.transactionHash.slice(0,12),"a0",a0.toPrecision(7),"a1",a1.toPrecision(7),"pret",(-a1/a0).toFixed(6),"L",Number(BigInt("0x"+d.slice(192,256))).toPrecision(4),"taxa",fee,"de la 0x"+l.topics[2].slice(26))}
}
