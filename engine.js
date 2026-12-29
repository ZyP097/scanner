// Motorul scannerului: citeste preturi si calculeaza trasee. Nu semneaza si nu trimite tranzactii.
// Folosit de pagina (index.html) si de agent (agent.mjs).
const low=s=>s.toLowerCase().replace(/^0x/,"");
const MC="ca11bde05977b3631167028862be2a173976ca11";
const PANCAKE={name:"PancakeSwap V3",f:"0bfbcf9fa4f9c56b0f40a671ad40e0805a091865",q:"b048bbc1ee6b733fffcfb9e9cef7375518e25997",fees:[100,500,2500,10000]};
const UNI={name:"Uniswap V3",f:"1f98431c8ad98523631ae4a59f267346ea31f984",q:"61ffe014ba17989e743c5f6cb21bf9697530b21e",fees:[100,500,3000,10000]};
const E16=10n**16n,E15=10n**15n;
export const CHAINS={
  eth:{id:1,name:"Ethereum",wait:6000,minLiq:5n*10n**18n,extraGas:0n,
    sizes:[1,2,5,10,20,50,100,200,500,1000,2000,5000].map(x=>BigInt(x)*E16),
    rpcs:["https://ethereum-rpc.publicnode.com","https://eth.drpc.org","https://rpc.mevblocker.io","https://mainnet.gateway.tenderly.co"],
    ws:["wss://ethereum-rpc.publicnode.com","wss://eth.drpc.org"],
    weth:"c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
    v2:[["Uniswap V2","5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f"],["SushiSwap","c0aee478e3658e2610c5f7a4a2e1777ce9e4f2ac"]],
    v3:[UNI,PANCAKE],
    usd:"a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
    hubs:{a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48:10n**10n,dac17f958d2ee523a2206206994597c13d831ec7:10n**10n,"2260fac5e5542a773aa44fbcfedf7c193bc2c599":10n**7n},
    tokens:["a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48","dac17f958d2ee523a2206206994597c13d831ec7","6b175474e89094c44da98b954eedeac495271d0f","2260fac5e5542a773aa44fbcfedf7c193bc2c599","514910771af9ca656af840dff83e8264ecf986ca","1f9840a85d5af5bf1d1762f925bdaddc4201f984","7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9","95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce","6982508145454ce325ddbe47a25d4ec3d2311933","d533a949740bb3306d119cc777fa900ba034cd52","5a98fcbea516cf06857215779fd812ca3bef1b32","c00e94cb662c3520282e6f5717214004a7f26888","c18360217d8f7ab5e7c516566761ea12ce7f9d72"]},
  arb:{id:42161,name:"Arbitrum",wait:3000,minLiq:2n*10n**18n,extraGas:60000n,tip:0n,
    sizes:[2,5,10,20,50,100,200,500,1000,2000,5000,20000].map(x=>BigInt(x)*E15),
    rpcs:["https://arb1.arbitrum.io/rpc","https://arbitrum-one-rpc.publicnode.com","https://arbitrum.drpc.org","https://arbitrum.gateway.tenderly.co"],
    weth:low("0x82aF49447D8a07e3bd95BD0d56f35241523fBab1"),
    v2:[["Uniswap V2",low("0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9")],["SushiSwap",low("0xc35DADB65012eC5796536bD9864eD8773aBc74C4")]],
    v3:[UNI,PANCAKE,{name:"SushiSwap V3",f:low("0x1af415a1EbA07a4986a52B6f2e7dE7003D82231e"),q:low("0x0524E833cCD057e4d7A296e3aaAb9f7675964Ce1"),fees:[100,500,3000,10000]}],
    usd:low("0xaf88d065e77c8cC2239327C5EDb3A432268e5831"),
    hubs:{[low("0xaf88d065e77c8cC2239327C5EDb3A432268e5831")]:5n*10n**9n,[low("0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9")]:5n*10n**9n,[low("0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f")]:5n*10n**6n},
    tokens:["0xaf88d065e77c8cC2239327C5EDb3A432268e5831","0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9","0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8","0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f","0x912CE59144191C1204E64559FE8253a0e49E6548","0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a","0xf97f4df75117a78c1A5a0DBb814Af92458539FB4","0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1","0x0c880f6761F1af8d9Aa9C466984b80DAb9a8c9e8","0xFa7F8980b0f1E64A2062791cc3b0871572f1F7f0","0x539bdE0d7Dbd336b79148AA742883198BBF60342"].map(low)},
  base:{id:8453,name:"Base",wait:3000,minLiq:2n*10n**18n,extraGas:0n,tip:10n**7n,l1:true,
    sizes:[2,5,10,20,50,100,200,500,1000,2000,5000,20000].map(x=>BigInt(x)*E15),
    rpcs:["https://mainnet.base.org","https://base-rpc.publicnode.com","https://base.drpc.org","https://base.gateway.tenderly.co"],
    weth:"4200000000000000000000000000000000000006",
    v2:[["Uniswap V2",low("0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6")],["SushiSwap",low("0x71524B4f93c58fcbF659783284E38825f0622859")]],
    v3:[{name:"Uniswap V3",f:low("0x33128a8fC17869897dcE68Ed026d694621f6FDfD"),q:low("0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a"),fees:[100,500,3000,10000]},PANCAKE,
      {name:"Aerodrome",f:low("0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A"),q:low("0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0"),ticks:[1,50,100,200,2000]}],
    usd:low("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"),
    hubs:{[low("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")]:5n*10n**9n,[low("0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf")]:5n*10n**6n},
    tokens:["0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913","0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA","0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22","0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf","0x940181a94A35A4569E4529A3CDfB74e38FD98631","0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed","0x532f27101965dd16442E59d40670FaF5eBB142E4","0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b","0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb","0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452","0xA88594D404727625A9437C3f886C7643872296AE"].map(low)},
};
CHAINS.op={id:10,name:"Optimism",gecko:"optimism",wait:3000,minLiq:10n**18n,extraGas:0n,tip:10n**6n,l1:true,sizes:CHAINS.base.sizes,
  rpcs:["https://mainnet.optimism.io","https://optimism-rpc.publicnode.com","https://optimism.drpc.org","https://optimism.gateway.tenderly.co"],
  weth:"4200000000000000000000000000000000000006",
  v2:[["Uniswap V2",low("0x0c3c1c532F1e39EdF36BE9Fe0bE1410313E074Bf")]],
  v3:[UNI,{name:"Velodrome",f:low("0xCc0bDDB707055e04e497aB22a59c2aF4391cd12F"),q:low("0x89D8218ed5fF1e46d8dcd33fb0bbeE3be1621466"),ticks:[1,50,100,200,2000]},
    {name:"SushiSwap V3",f:low("0x9c6522117e2ed1fE5bdb72bb0eD5E3f2bdE7DBe0"),q:low("0xb1E835Dc2785b52265711e17fCCb0fd018226a6e"),fees:[100,500,3000,10000]}],
  usd:low("0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85"),
  hubs:{[low("0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85")]:2n*10n**9n,[low("0x4200000000000000000000000000000000000042")]:2n*10n**21n},
  tokens:["0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85","0x7F5c764cBc14f9669B88837ca1490cCa17c31607","0x94b008aA00579c1307B0EF2c499aD98a8ce58e58","0x68f180fcCe6836688e9084f035309E29Bf0A2095","0x4200000000000000000000000000000000000042","0x1F32b1c2345538c0c6f582fCB022739c4A194Ebb","0x8700dAec35aF8Ff88c16BdF0418774CB3D7599B4","0x9560e827aF36c94D2Ac33a39bCE1Fe78631088Db","0x350a791Bfc2C21F9Ed5d10980Dad2e2638ffa7f6","0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1"].map(low)};
CHAINS.arb.gecko="arbitrum";CHAINS.base.gecko="base";
const hx=v=>BigInt(v).toString(16).padStart(64,"0"),pad=a=>a.padStart(64,"0");
const NAMES={fd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9:"USDT",ff970a61a04b1ca14834a43f5de4533ebddb5cc8:"USDC.e","7f5c764cbc14f9669b88837ca1490cca17c31607":"USDC.e"};
const word=(h,i)=>{const s=h.slice(64*i,64*i+64);return s?BigInt("0x"+s):0n};
function text(h){ // string ABI sau bytes32
  if(!h)return"";
  const s=h.length>=128&&word(h,0)===32n?h.slice(128,128+Number(word(h,1))*2):h.slice(0,64);
  return new TextDecoder().decode(Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16))).replace(/[^\x21-\x7e]/g,"").slice(0,12);
}
const quoteV2=(a,i,o)=>a*997n*o/(i*1000n+a*997n);
const legGas=p=>p.v===2?65000n:115000n;
const keep=l=>(l.back?1/l.p.rate:l.p.rate)*(1-l.p.fee/1e6);
const route=(m,legs)=>({m,legs,mar:legs.reduce((v,l)=>v*keep(l),1)-1,key:legs.map(l=>l.p.a+(l.back?"b":"a")).join()});
const legSym=l=>(l.back?l.p.x:l.p.y).sym;
export const pathText=c=>"ETH"+c.legs.map(l=>` → ${legSym(l)} (${l.p.name})`).join("");
export const midText=c=>c.legs.slice(0,-1).map(legSym).join(" + ");
export const host=u=>{try{return new URL(u).host}catch{return"adresă greșită"}};

export function createEngine(chainKey){
  const C=CHAINS[chainKey],ETH={t:C.weth,dec:18,sym:"ETH"};
  const G={chain:C,url:null,ranked:[],servers:[],markets:null,cross:[],last:0};
  // cel mult 5 cereri deodata; la limita (429) sau eroare de retea incercam acelasi apel pe alt server
  let busy=0;const queue=[];
  async function rpc(method,params=[],u){
    if(u)return send(method,params,u);
    while(busy>=5)await new Promise(f=>queue.push(f));
    busy++;
    try{
      const l=[G.url,...G.ranked.map(x=>x.u).filter(x=>x!==G.url)];let err;
      for(const s of [...l,...l])try{return await send(method,params,s)}catch(e){
        if(/out of gas|revert/i.test(e.message))throw e;
        err=e;await new Promise(f=>setTimeout(f,250));
      }
      throw err;
    }finally{busy--;queue.shift()?.()}
  }
  async function send(method,params,u){
    const c=new AbortController(),t=setTimeout(()=>c.abort(),12000);
    try{
      const r=await fetch(u,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:c.signal});
      if(!r.ok)throw Error("HTTP "+r.status);
      const j=await r.json();if(j.error||j.result==null)throw Error(j.error?.message||"răspuns gol");
      return j.result;
    }finally{clearTimeout(t)}
  }
  // Multicall3.aggregate3: apeluri [adresa, date]; intoarce date hex sau null la esec
  async function multi(calls,block="latest",size=60){
    const parts=[];for(let i=0;i<calls.length;i+=size)parts.push(calls.slice(i,i+size));
    const one=async part=>{
      let head="",body="",off=part.length*32;
      for(const [to,d] of part){
        const len=d.length/2,t=pad(to)+hx(1)+hx(96)+hx(len)+d.padEnd(Math.ceil(len/32)*64,"0");
        head+=hx(off);body+=t;off+=t.length/2;
      }
      const a=(await rpc("eth_call",[{to:"0x"+MC,data:"0x82ad56cb"+hx(32)+hx(part.length)+head+body},block])).slice(130);
      return part.map((_,i)=>{const q=a.slice(Number(word(a,i))*2),len=Number(word(q,2));return word(q,0)&&len?q.slice(192,192+len*2):null});
    };
    // un singur apel prea scump poate strica tot grupul: atunci il impartim
    const safe=part=>one(part).catch(async e=>{
      if(!/gas|revert|execution/i.test(e.message))throw e;
      if(part.length===1)return[null];
      const h=part.length>>1;return(await Promise.all([safe(part.slice(0,h)),safe(part.slice(h))])).flat();
    });
    return(await Promise.all(parts.map(safe))).flat();
  }
  async function probe(u){
    try{
      if(Number(await rpc("eth_chainId",[],u))!==C.id)throw 0; // si deschide conexiunea
      let ms=0,n=0;
      for(let k=0;k<2;k++){const t=performance.now(),x=await rpc("eth_call",[{to:"0x"+MC,data:"0x42cbb15c"},"latest"],u);ms+=performance.now()-t;n=Number(BigInt(x))}
      return{u,ms:Math.round(ms/2),n};
    }catch{return{u,ms:null,n:0}}
  }
  G.connect=async(own="")=>{
    const res=await Promise.all([...new Set([...(own?[own]:[]),...C.rpcs])].map(probe)),top=Math.max(...res.map(x=>x.n));
    for(const x of res)x.ok=x.ms!==null&&x.n>=top-(C.id===1?1:5);
    res.sort((a,b)=>(b.ok-a.ok)||((b.u===own)-(a.u===own))||((a.ms??1e9)-(b.ms??1e9)));
    G.servers=res;G.ranked=res.filter(x=>x.ok);G.url=G.ranked[0]?.u;
    if(!G.url)throw Error(`Niciun server ${C.name} nu răspunde. Verifică internetul sau pune o adresă RPC proprie în Setări.`);
  };
  G.nextServer=async own=>{G.ranked.shift();if(G.ranked[0])G.url=G.ranked[0].u;else await G.connect(own)};

  const poolCalls=(x,y,v3only)=>[...(v3only?[]:C.v2).map(([name,f])=>({name,fee:3000,v:2,call:[f,"e6a43905"+pad(x)+pad(y)]})),
    ...C.v3.flatMap(d=>(d.ticks||d.fees).map(k=>({name:d.name+(d.ticks?" "+k:` ${(k/1e4).toLocaleString("ro-RO")}%`),fee:d.ticks?0:k,k,tick:!!d.ticks,quoter:d.q,v:3,call:[d.f,(d.ticks?"28af8d0b":"1698ee82")+pad(x)+pad(y)+hx(k)]})))];
  // perechi {x,y,min}: fonduri existente, cu lichiditate; x si y sunt {t,dec}
  async function findPools(list){
    const q=list.flatMap(o=>poolCalls(o.x.t,o.y.t,o.x.extra||o.y.extra).map(c=>({...c,...o,x0:BigInt("0x"+o.x.t)<BigInt("0x"+o.y.t)})));
    const adr=await multi(q.map(x=>x.call)),pools=q.map((x,i)=>({...x,a:adr[i]?.slice(24,64)})).filter(x=>x.a&&!/^0+$/.test(x.a));
    const bal=await multi(pools.map(p=>[p.x.t,"70a08231"+pad(p.a)])),ok=pools.filter((p,i)=>bal[i]&&word(bal[i],0)>=p.min);
    const tk=ok.filter(p=>p.tick),fee=tk.length?await multi(tk.map(p=>[p.a,"ddca3f43"])):[];
    tk.forEach((p,i)=>{p.fee=fee[i]?Number(word(fee[i],0)):1e6;p.name=p.name.replace(/ \d+$/,"")+` ${(p.fee/1e4).toLocaleString("ro-RO")}%`});
    return ok;
  }
  // extra: tokenuri gasite automat. Doar fonduri V3, fiindca in V2 un token cu taxa ascunsa ar parea profitabil.
  G.load=async(tokens,extra=[])=>{
    tokens=[...tokens,...extra.filter(t=>!tokens.includes(t))];
    const meta=await multi(tokens.flatMap(t=>[[t,"95d89b41"],[t,"313ce567"]]));
    const list=tokens.map((t,i)=>({t,extra:extra.includes(t)&&!C.tokens.includes(t),sym:NAMES[t]||text(meta[2*i]),dec:meta[2*i+1]?Number(word(meta[2*i+1],0)):-1})).filter(m=>m.sym&&m.dec>=0&&m.dec<=36);
    const ps=await findPools(list.map(y=>({x:ETH,y,min:C.minLiq})));
    for(const m of list)m.pools=ps.filter(p=>p.y===m);
    return list.filter(m=>m.pools.length);
  };
  G.loadCross=async()=>{
    const seen=new Set(),list=[];
    for(const x of G.markets.filter(m=>C.hubs[m.t]))for(const y of G.markets){const k=[x.t,y.t].sort().join();if(x!==y&&!seen.has(k)){seen.add(k);list.push({x,y,min:C.hubs[x.t]})}}
    G.cross=await findPools(list);
  };
  G.ready=async(custom=[],extra=[])=>{
    if(G.markets)return;
    const m=await G.load([...new Set([...C.tokens,...custom])],extra);
    if(!m.length)throw Error("Nu am putut citi lista de fonduri. Încearcă din nou.");
    if(!G.markets){G.markets=m;try{await G.loadCross()}catch{G.cross=[]}}
  };
  const quoteCall=(p,back,a)=>[p.quoter,(p.tick?"9e7defe6":"c6a5026a")+pad(back?p.y.t:p.x.t)+pad(back?p.x.t:p.y.t)+hx(a)+hx(p.k)+hx(0)];
  // legs: [{p,back,a}] -> sume de iesire (0n daca nu se poate). back = y -> x
  async function quotes(legs,block){
    const res=Array(legs.length).fill(0n),v3=[];
    legs.forEach((l,i)=>{if(!l.a)return;if(l.p.v===2)res[i]=l.back?quoteV2(l.a,l.p.ry,l.p.rx):quoteV2(l.a,l.p.rx,l.p.ry);else v3.push(i)});
    if(v3.length){const r=await multi(v3.map(i=>quoteCall(legs[i].p,legs[i].back,legs[i].a)),block,15);v3.forEach((i,k)=>{if(r[k])res[i]=word(r[k],0)})}
    return res;
  }
  // probe: la suma cea mai mica, un fond care da cu peste 5% sub pretul afisat este gol; il ignoram 10 minute
  async function run(items,block,probe){ // items: [{c,x}] -> i.a = suma finala
    for(const i of items)i.a=i.x;
    for(let k=0;k<3;k++){
      const go=items.filter(i=>i.c.legs[k]);if(!go.length)break;
      const o=await quotes(go.map(i=>({...i.c.legs[k],a:i.a})),block);go.forEach((i,j)=>{
        const {p,back}=i.c.legs[k],f=p.rate*10**(p.y.dec-p.x.dec);
        if(probe&&i.a&&Number(o[j])<.95*(1-p.fee/1e6)*(back?Number(i.a)/f:Number(i.a)*f)-2)p.dead=Date.now()+6e5;
        i.a=o[j];
      });
    }
  }
  async function evalSizes(items,block,probe){
    await run(items,block,probe);
    for(const {c,x,a} of items){const p=a-x;if(a&&(c.p===undefined||p>c.p)){c.p=p;c.x=x}}
  }
  function setRates(all,st){ // rate = cati y pentru 1 x
    all.forEach((p,i)=>{
      p.rate=0;if(!st[i]||p.dead>Date.now())return;
      let r;
      if(p.v===2){const a=word(st[i],0),b=word(st[i],1);[p.rx,p.ry]=p.x0?[a,b]:[b,a];r=Number(p.ry)/Number(p.rx)}
      else{const s=Number(word(st[i],0))/2**96;r=p.x0?s*s:1/(s*s)}
      p.rate=isFinite(r)&&r>0?r*10**(p.x.dec-p.y.dec):0;
    });
  }
  const stateCalls=all=>all.map(p=>[p.a,p.v===2?"0902f1ac":"3850c7bd"]);
  G.prices=async tag=>{
    const all=[...G.markets.flatMap(m=>m.pools),...G.cross],st=await multi(stateCalls(all),tag);
    if(st.every(x=>!x))throw Error("serverul nu a trimis prețuri");
    setRates(all,st);return all;
  };
  const cost=(c,price,l1)=>price*c.legs.reduce((g,l)=>g+legGas(l.p),100000n+C.extraGas)+l1;
  async function gas(block,tip){
    let l1=0n;
    if(C.l1){const r=await multi([["420000000000000000000000000000000000000f","f1c7a58b"+hx(600)]],block.number);if(!r[0])throw Error("nu am putut citi costul L1");l1=word(r[0],0)}
    return{price:BigInt(block.baseFeePerGas)+(C.tip??tip),l1};
  }
  // o scanare; null daca blocul nu e nou
  G.scan=async(tip=10n**9n)=>{
    const t0=performance.now(),block=await rpc("eth_getBlockByNumber",["latest",false]),n=Number(block.number),tag=block.number;
    if(n<=G.last)return null;
    const [all,{price,l1}]=await Promise.all([G.prices(tag),gas(block,tip)]),by=(a,b)=>b.mar-a.mar;
    let two,tri,rows,cand;
    for(let round=0;round<5;round++){
      two=[];tri=[];
      rows=G.markets.map(m=>{
        const ps=m.pools.filter(p=>p.rate),cs=[];
        for(const b of ps)for(const s of ps)if(b!==s)cs.push(route(m,[{p:b,back:false},{p:s,back:true}]));
        cs.sort(by);two.push(...cs.filter(c=>c.mar>0).slice(0,3));
        const top=back=>ps.map(p=>({p,back})).sort((a,b)=>keep(b)-keep(a))[0];
        m.buy=top(false);m.sell=top(true);
        return{m,ps,cs,top:cs[0]};
      }).filter(r=>r.top);
      for(const p of G.cross)if(p.rate&&p.x.buy&&p.y.buy)tri.push(route(p.y,[p.x.buy,{p,back:false},p.y.sell]),route(p.y,[p.y.buy,{p,back:true},p.x.sell]));
      tri.sort(by);
      cand=[...two.sort(by).slice(0,5),...tri.filter(c=>c.mar>0).slice(0,5)];
      if(!cand.length)break;
      await evalSizes(cand.map(c=>({c,x:C.sizes[0]})),tag,true);
      const dead=all.filter(p=>p.rate&&p.dead>Date.now());if(!dead.length)break;
      for(const p of dead)p.rate=0;
    }
    // marim suma doar cat timp profitul creste
    let grow=cand.filter(c=>c.p>0n);
    for(let i=1;i<C.sizes.length&&grow.length;i+=3){
      const z=C.sizes.slice(i,i+3);await evalSizes(grow.flatMap(c=>z.map(x=>({c,x}))),tag);
      grow=grow.filter(c=>c.x===z.at(-1));
    }
    const more=cand.filter(c=>c.p>0n);
    if(more.length)await evalSizes(more.flatMap(c=>[60n,75n,120n,150n].map(k=>({c,x:c.x*k/100n}))),tag);
    // ce tot pierde peste 2% la suma cea mai buna nu este o ocazie
    for(const c of cand)if(c.p===undefined||c.p<-c.x/50n)c.bad=true;
    cand=cand.filter(c=>!c.bad);tri=tri.filter(c=>!c.bad&&c.legs.every(l=>l.p.rate));
    for(const r of rows)r.top=r.cs.find(c=>!c.bad)||r.top;
    for(const c of cand)c.net=c.p-cost(c,price,l1);
    const good=cand.sort((a,b)=>a.net<b.net?1:-1);
    rows.sort((a,b)=>b.top.mar-a.top.mar);
    G.last=n;
    return{n,price,all:all.length,rows,tri,good,best:good[0],lead:[rows[0]?.top,tri[0]].filter(Boolean).sort(by)[0],ms:performance.now()-t0};
  };
  // Verificare realista: aceeasi suma, acelasi traseu, dar intr-un bloc de dupa `after`.
  G.recheck=async(c,after,tip=10n**9n)=>{
    for(let k=0;k<20;k++){
      const block=await rpc("eth_getBlockByNumber",["latest",false]);
      if(Number(block.number)>after){
        const v2=c.legs.map(l=>l.p).filter(p=>p.v===2);if(v2.length)setRates(v2,await multi(stateCalls(v2),block.number));
        const i={c,x:c.x};await run([i],block.number);const g=await gas(block,tip);
        return i.a?i.a-c.x-cost(c,g.price,g.l1):-c.x;
      }
      await new Promise(f=>setTimeout(f,C.id===1?1500:400));
    }
    return null;
  };
  // sold doar pentru citire
  G.balances=async a=>{
    const all=[...G.markets],[bal]=await Promise.all([multi([[MC,"4d2301cc"+pad(a)],[C.weth,"70a08231"+pad(a)],...all.map(m=>[m.t,"70a08231"+pad(a)])]),G.prices("latest")]);
    if(!bal[0])throw Error("serverul nu a trimis soldul");
    const mid=m=>{const p=m.pools.filter(p=>p.rate).map(p=>p.rate).sort((x,y)=>x-y);return p[p.length>>1]||0};
    const us=all.find(m=>m.t===C.usd),usd=us?mid(us):0;
    const items=[{s:"ETH",q:Number(word(bal[0],0))/1e18},{s:"WETH",q:Number(word(bal[1]||"",0))/1e18},...all.map((m,i)=>{const q=Number(word(bal[i+2]||"",0))/10**m.dec,r=mid(m);return{s:m.sym,q,e:r?q/r:0}})]
      .map(o=>({e:o.q,...o})).filter((o,i)=>i===0||o.q>0).sort((x,y)=>y.e-x.e);
    return{items,usd};
  };
  return G;
}
