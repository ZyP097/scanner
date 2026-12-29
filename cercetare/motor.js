// Copie adaptata a engine.js pentru cercetare: in plus fonduri Curve, Fluid, Metric, WOOFi, DODO, Liquidity Book, Balancer, Maverick, Spark PSM3 si Wombat.
// Motorul scannerului: citeste preturi, calculeaza trasee si simuleaza tranzactia.
// Nu are chei, nu semneaza si nu trimite tranzactii. Folosit de pagina (index.html) si de agent (agent.mjs).
import {SIM} from "./sim2.js";
const low=s=>s.toLowerCase().replace(/^0x/,"");
const MC="ca11bde05977b3631167028862be2a173976ca11",SIMADDR="0x51b51b51b51b51b51b51b51b51b51b51b51b51b5",USER="0x7d3a1c5e92b04f68d1e7a3c4b5f60829d4e1c7a6",ZERO="0".repeat(40);
// tipuri de fonduri
const v2=(name,f,fee=3000)=>({t:"v2",name,f:low(f),vars:[{k:fee}]});
const v3=(name,f,fees=[100,500,3000,10000])=>({t:"v3",name,f:low(f),vars:fees.map(k=>({k}))});
const cl=(name,f,ticks=[1,50,100,200,2000])=>({t:"cl",name,f:low(f),vars:ticks.map(k=>({k}))});
const sol=(name,f)=>({t:"sol",name,f:low(f),vars:[{stable:false},{stable:true}]});
const cam=(name,f)=>({t:"cam",name,f:low(f),vars:[{}]});
const alg=(name,f)=>({t:"alg",name,f:low(f),vars:[{}]});
const v4=(pm,view)=>({t:"v4",name:"Uniswap V4",pm:low(pm),view:low(view),vars:[[100,1],[500,10],[3000,60],[10000,200]].map(([k,sp])=>({k,sp}))});
const UNI=v3("Uniswap V3","0x1F98431c8aD98523631AE4a59f267346ea31F984"),PANCAKE=v3("PancakeSwap V3","0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865",[100,500,2500,10000]);
const PANCAKE2=v2("PancakeSwap V2","0x02a84c1b3BBD7401a5f7fa98a384EBC70bB5749E",2500);
const OPWETH="0x4200000000000000000000000000000000000006";
// every: pauza dintre scanari (ms); hold: cat trebuie sa reziste o ocazie ca sa o poata prinde o tranzactie trimista atunci
export const CHAINS={
  base:{id:8453,name:"Base",gecko:"base",block:200,every:200,hold:400,tip:10n**7n,l1:true,weth:OPWETH,
    rpcs:["https://mainnet.base.org","https://base-rpc.publicnode.com","https://base.drpc.org","https://base.gateway.tenderly.co"],
    dex:[v2("Uniswap V2","0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6"),v2("SushiSwap","0x71524B4f93c58fcbF659783284E38825f0622859"),PANCAKE2,
      v3("Uniswap V3","0x33128a8fC17869897dcE68Ed026d694621f6FDfD"),PANCAKE,v3("SushiSwap V3","0xc35DADB65012eC5796536bD9864eD8773aBc74C4"),
      cl("Aerodrome CL","0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A"),cl("Aerodrome CL2","0xaDe65c38CD4849aDBA595a4323a8C7DdfE89716a"),cl("Aerodrome CL3","0xf8f2eB4940CFE7d13603DDDD87f123820Fc061Ef"),
      sol("Aerodrome","0x420DD381b31aEf6683db6B902084cB0FFECe40Da"),v4("0x498581fF718922c3f8e6A244956aF099B2652b2b","0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71")],
    usd:"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    hubs:["0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913","0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf","0x940181a94A35A4569E4529A3CDfB74e38FD98631","0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b"],
    tokens:["0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913","0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA","0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22","0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf","0x940181a94A35A4569E4529A3CDfB74e38FD98631","0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed","0x532f27101965dd16442E59d40670FaF5eBB142E4","0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b","0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb","0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452","0xA88594D404727625A9437C3f886C7643872296AE"]},
  op:{id:10,name:"Optimism",gecko:"optimism",block:2000,every:250,hold:400,tip:10n**6n,l1:true,pending:true,weth:OPWETH,
    rpcs:["https://mainnet.optimism.io","https://optimism-rpc.publicnode.com","https://optimism.drpc.org","https://optimism.gateway.tenderly.co"],
    dex:[v2("Uniswap V2","0x0c3c1c532F1e39EdF36BE9Fe0bE1410313E074Bf"),UNI,v3("SushiSwap V3","0x9c6522117e2ed1fE5bdb72bb0eD5E3f2bdE7DBe0"),
      cl("Velodrome CL","0xCc0bDDB707055e04e497aB22a59c2aF4391cd12F"),cl("Velodrome CL2","0xe13Dd1fbA721Aa81a1826D9523AC9BC7d260c879"),
      sol("Velodrome","0xF1046053aa5682b4F9a81b5481394DA16BE5FF5a"),v4("0x9a13F98Cb987694C9F086b1F5eB990EeA8264Ec3","0xc18a3169788F4F75A170290584ECA6395C75Ecdb")],
    usd:"0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
    hubs:["0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85","0x4200000000000000000000000000000000000042","0x9560e827aF36c94D2Ac33a39bCE1Fe78631088Db"],
    tokens:["0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85","0x7F5c764cBc14f9669B88837ca1490cCa17c31607","0x94b008aA00579c1307B0EF2c499aD98a8ce58e58","0x68f180fcCe6836688e9084f035309E29Bf0A2095","0x4200000000000000000000000000000000000042","0x1F32b1c2345538c0c6f582fCB022739c4A194Ebb","0x8700dAec35aF8Ff88c16BdF0418774CB3D7599B4","0x9560e827aF36c94D2Ac33a39bCE1Fe78631088Db","0x350a791Bfc2C21F9Ed5d10980Dad2e2638ffa7f6","0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1"]},
  arb:{id:42161,name:"Arbitrum",gecko:"arbitrum",block:250,every:250,hold:500,tip:0n,bn:["64".padStart(40,"0"),"a3b1b31d"],weth:"0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
    rpcs:["https://arb1.arbitrum.io/rpc","https://arbitrum-one-rpc.publicnode.com","https://arbitrum.drpc.org","https://arbitrum.gateway.tenderly.co"],
    dex:[v2("Uniswap V2","0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9"),v2("SushiSwap","0xc35DADB65012eC5796536bD9864eD8773aBc74C4"),PANCAKE2,UNI,PANCAKE,v3("SushiSwap V3","0x1af415a1EbA07a4986a52B6f2e7dE7003D82231e"),
      cam("Camelot V2","0x6EcCab422D763aC031210895C81787E87B43A652"),alg("Camelot V3","0x1a3c9B1d2F0529D97f2afC5136Cc23e58f1FD35B"),v4("0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32","0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990")],
    usd:"0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    hubs:["0xaf88d065e77c8cC2239327C5EDb3A432268e5831","0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9","0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f","0x912CE59144191C1204E64559FE8253a0e49E6548"],
    tokens:["0xaf88d065e77c8cC2239327C5EDb3A432268e5831","0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9","0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8","0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f","0x912CE59144191C1204E64559FE8253a0e49E6548","0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a","0xf97f4df75117a78c1A5a0DBb814Af92458539FB4","0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1","0x0c880f6761F1af8d9Aa9C466984b80DAb9a8c9e8","0xFa7F8980b0f1E64A2062791cc3b0871572f1F7f0","0x539bdE0d7Dbd336b79148AA742883198BBF60342"]},
  eth:{id:1,name:"Ethereum",block:12000,every:6000,hold:12500,weth:"0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
    rpcs:["https://ethereum-rpc.publicnode.com","https://eth.drpc.org","https://rpc.mevblocker.io","https://mainnet.gateway.tenderly.co"],
    ws:["wss://ethereum-rpc.publicnode.com","wss://eth.drpc.org"],
    dex:[v2("Uniswap V2","0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f"),v2("SushiSwap","0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac"),UNI,PANCAKE],
    usd:"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    hubs:["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","0xdAC17F958D2ee523a2206206994597C13D831ec7","0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599"],
    tokens:["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","0xdAC17F958D2ee523a2206206994597C13D831ec7","0x6B175474E89094C44Da98b954EedeAC495271d0F","0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599","0x514910771AF9Ca656af840dff83E8264EcF986CA","0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984","0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9","0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE","0x6982508145454Ce325dDbE47a25d4ec3d2311933","0xD533a949740bb3306d119CC777fa900bA034cd52","0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32","0xc00e94Cb662C3520282E6f5717214004A7f26888","0xC18360217D8F7Ab5e7c516566761Ea12Ce7F9D72"]},
};
for(const c of Object.values(CHAINS)){c.weth=low(c.weth);c.usd=low(c.usd);c.hubs=c.hubs.map(low);c.tokens=c.tokens.map(low);c.bn??=[MC,"42cbb15c"];c.tip??=null}
// simbolurile scrise neclar pe retea
const NAMES={fd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9:"USDT",ff970a61a04b1ca14834a43f5de4533ebddb5cc8:"USDC.e","7f5c764cbc14f9669b88837ca1490cca17c31607":"USDC.e"};

const hx=v=>BigInt(v).toString(16).padStart(64,"0"),pad=a=>a.padStart(64,"0"),wait=ms=>new Promise(f=>setTimeout(f,ms));
const word=(h,i)=>{const s=h.slice(64*i,64*i+64);return s?BigInt("0x"+s):0n};
function text(h){ // string ABI sau bytes32
  if(!h)return"";
  const s=h.length>=128&&word(h,0)===32n?h.slice(128,128+Number(word(h,1))*2):h.slice(0,64);
  return new TextDecoder().decode(Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16))).replace(/[^\x21-\x7e]/g,"").slice(0,12);
}
export function keccak(hex){ // pentru identificatorul fondurilor Uniswap V4
  const M=(1n<<64n)-1n,rot=(x,n)=>n?((x<<n)|(x>>(64n-n)))&M:x,s=Array(25).fill(0n),b=(hex.match(/../g)||[]).map(x=>parseInt(x,16));
  b.push(1);while(b.length%136)b.push(0);b[b.length-1]|=128;
  for(let o=0;o<b.length;o+=136){
    for(let i=0;i<17;i++){let v=0n;for(let k=7;k>=0;k--)v=v<<8n|BigInt(b[o+i*8+k]);s[i]^=v}
    let R=1;
    for(let r=0;r<24;r++){
      const c=[0,1,2,3,4].map(x=>s[x]^s[x+5]^s[x+10]^s[x+15]^s[x+20]);
      for(let x=0;x<5;x++){const d=c[(x+4)%5]^rot(c[(x+1)%5],1n);for(let y=0;y<25;y+=5)s[x+y]^=d}
      let x=1,y=0,t=s[1];
      for(let k=0;k<24;k++){[x,y]=[y,(2*x+3*y)%5];const i=x+5*y,u=s[i];s[i]=rot(t,BigInt((k+1)*(k+2)/2%64));t=u}
      for(let y=0;y<25;y+=5){const a=s.slice(y,y+5);for(let x=0;x<5;x++)s[y+x]=a[x]^(~a[(x+1)%5]&M&a[(x+2)%5])}
      for(let j=0;j<7;j++){R=((R<<1)^((R>>7)*0x71))%256;if(R&2)s[0]^=1n<<((1n<<BigInt(j))-1n)}
    }
  }
  return s.slice(0,4).map(v=>{let h="";for(let k=0;k<8;k++)h+=Number(v>>BigInt(8*k)&255n).toString(16).padStart(2,"0");return h}).join("");
}
const legSym=l=>(l.back?l.p.x:l.p.y).sym;
export const pathText=c=>(c.from||c.sym||"ETH")+c.legs.map(l=>` → ${legSym(l)} (${l.p.name})`).join("");
export const midText=c=>(c.from?c.from+" / ":"")+c.legs.slice(0,-1).map(legSym).join(" + ");
export const host=u=>{try{return new URL(u).host}catch{return"adresă greșită"}};
const KIND={v2:0,v3:1,cl:1,alg:1,sol:2,cam:2,v4:3},GAS={v2:62000,cam:75000,sol:90000,v3:95000,cl:105000,alg:125000,v4:85000,curve:160000,fluid:170000,metric:200000,woo:150000,dodo:120000,lb:120000,bal2:110000,bal3:130000,mav:110000,psm:90000,wombat:170000},BASEGAS=32000;
const pctName=f=>` ${(f*100).toLocaleString("ro-RO",{maximumFractionDigits:3})}%`;

const MOVE="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",WRAP="0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c",UNWRAP="0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65"; // Transfer, Deposit, Withdrawal
const SWAPS=["0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f","0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822","0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67","0x19b47279256b2a23a1665c810c8d55a1758940ee09377d4f8d26497a3577dc83","0xb3e2773606abfd36b5bd91394b3a54d1398336c65005baf7bf7a05efeffaf75b","0x121cb44ee54098b1a04743c487e7460d8dd429b27f88b1f4d4767396e1a59f79"]; // evenimentul de schimb: V4, V2, V3, PancakeSwap V3, Solidly, Algebra
export const id=t=>keccak(Buffer.from(t).toString("hex")),sel=t=>id(t).slice(0,8);
// evenimentele de schimb ale tipurilor pe care scannerul vechi nu le cauta
export const XT={integral:["Swap(address,address,int256,int256,uint160,uint128,int24,uint24,uint24)"],curve:["TokenExchange(address,int128,uint256,int128,uint256)","TokenExchange(address,uint256,uint256,uint256,uint256)","TokenExchange(address,uint256,uint256,uint256,uint256,uint256,uint256)","TokenExchangeUnderlying(address,int128,uint256,int128,uint256)"],
  fluid:["Swap(bool,uint256,uint256,address)"],metric:["Swap(address,address,uint256,uint256,uint256)"],woo:["WooSwap(address,address,uint256,uint256,address,address,address,uint256,uint256)"],dodo:["DODOSwap(address,address,uint256,uint256,address,address)"],lb:["Swap(address,address,uint24,bytes32,bytes32,uint24,bytes32,bytes32)"],
  bal2:["Swap(bytes32,address,address,uint256,uint256)"],bal3:["Swap(address,address,address,uint256,uint256,uint256,uint256)"],mav:["PoolSwap(address,address,(uint256,bool,bool,int32),uint256,uint256)"],wombat:["Swap(address,address,address,uint256,uint256,address)"]};
const XTOP=new Map(Object.entries(XT).flatMap(([k,l])=>l.map(t=>["0x"+id(t),k])));
const VAULT2="ba12222222228d8ba445958a75a0704d566bf2c8",VAULT3="ba1333333333a1ba1108e8412f11850a5c319ba9",NATIVE="e".repeat(40);
export function createEngine(chain){ // cheie din CHAINS sau o configurare proprie: {id,name,sym,weth,rpcs,v4}
  const C=typeof chain==="string"?CHAINS[chain]:{bn:[MC,"42cbb15c"],tip:0n,block:1000,every:300,hold:0,rpcs:[],dex:[],hubs:[],tokens:[],usd:"",auto:true,...chain},ETH={t:C.weth,dec:18,sym:C.sym||"ETH"};
  const G={chain:C,tag:"latest",url:null,ranked:[],servers:[],markets:null,cross:[],last:0,head:0,px:0,stat:{reads:0,stale:0},price:0n,l1:0n,spread:1};
  // ---------- servere ----------
  async function send(method,params,u,ms=8000){
    const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);
    try{
      const r=await fetch(u,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:c.signal});
      if(!r.ok)throw Error("HTTP "+r.status);
      const j=await r.json();if(j.error||j.result==null)throw Error(j.error?.message||"răspuns gol");
      return j.result;
    }finally{clearTimeout(t)}
  }
  // cererile se impart intre cele mai bune servere; la eroare sau limita (429) serverul ia o pauza si incercam altul
  let busy=0,turn=0;const queue=[];
  async function rpc(method,params=[],own=false,info){
    while(busy>=12)await new Promise(f=>queue.push(f));
    busy++;
    try{
      let err;
      for(let round=0;round<3;round++){
        const now=Date.now(),all=own?G.ranked.filter(s=>s.own):G.ranked,ok=all.filter(s=>!(s.off>now)),l=ok.length?ok:all.length?all:G.ranked;
        const first=own?0:turn++%Math.min(l.length,G.spread);
        for(const s of [l[first],...l.filter((_,i)=>i!==first)])try{const t=performance.now(),r=await send(method,params,s.u);s.bad=0;if(info){info.s=s;info.t=performance.now();info.ms=info.t-t}return r}catch(e){
          if(/out of gas|revert/i.test(e.message))throw e;
          if(/not found|unknown block|header|beyond|future|missing trie|archive|historical|pruned|state is not|state at block/i.test(e.message)){err=e;continue} // nu are inca blocul cerut
          s.bad=(s.bad||0)+1;s.off=Date.now()+Math.min(60000,400*2**s.bad);err=e;
        }
        await wait(300);
      }
      throw err||Error("niciun server");
    }finally{busy--;queue.shift()?.()}
  }
  function multiData(calls){ // Multicall3.aggregate3
    let head="",body="",off=calls.length*32;
    for(const [to,d] of calls){
      const len=d.length/2,t=pad(to)+hx(1)+hx(96)+hx(len)+d.padEnd(Math.ceil(len/32)*64,"0");
      head+=hx(off);body+=t;off+=t.length/2;
    }
    return"0x82ad56cb"+hx(32)+hx(calls.length)+head+body;
  }
  function multiParse(r,n){
    const a=r.slice(130);if(!a)throw Error("răspuns gol");
    return Array.from({length:n},(_,i)=>{const q=a.slice(Number(word(a,i))*2),len=Number(word(q,2));return word(q,0)&&len?q.slice(192,192+len*2):null});
  }
  async function multi(calls,block="latest",size=150,info){
    const parts=[];for(let i=0;i<calls.length;i+=size)parts.push(calls.slice(i,i+size));
    const one=async p=>multiParse(await rpc("eth_call",[{to:"0x"+MC,data:multiData(p)},block],false,info),p.length);
    // un apel prea scump poate strica tot grupul: atunci il impartim
    const safe=p=>one(p).catch(async e=>{
      if(!/gas|revert|execution/i.test(e.message))throw e;
      if(p.length===1)return[null];
      const h=p.length>>1;return(await Promise.all([safe(p.slice(0,h)),safe(p.slice(h))])).flat();
    });
    return(await Promise.all(parts.map(safe))).flat();
  }
  // primul test: raspunde, e reteaua buna, e la zi
  G.connect=async(own="",more=[])=>{
    const res=await Promise.all([...new Set([...(own?[own]:[]),...C.rpcs,...more])].map(async u=>{
      const s={u,own:u===own||C.rpcs.includes(u),ms:null,n:0};
      try{
        if(Number(await send("eth_chainId",[],u,5000))!==C.id)throw 0; // deschide si conexiunea
        const t=performance.now();s.n=Number(await send("eth_blockNumber",[],u,5000));s.ms=Math.round(performance.now()-t);
        s.sim=(await send("eth_call",[{from:USER,to:SIMADDR,data:simData([])},"latest",simState()],u,5000).catch(()=>"")).length>=130;
      }catch{}
      return s;
    }));
    const up=res.filter(x=>x.ms!==null).map(x=>x.n).sort((a,b)=>a-b),mine=res.filter(x=>x.own&&x.ms!==null).map(x=>x.n);
    const top=mine.length?Math.max(...mine):up[up.length>>1]||0; // fara servere cunoscute, luam mijlocul, ca un server care minte sa nu conteze
    for(const x of res)x.ok=x.ms!==null&&x.n>=top-Math.max(1,3000/C.block);
    res.sort((a,b)=>b.ok-a.ok||(b.u===own)-(a.u===own)||(a.ms??1e9)-(b.ms??1e9));
    const hosts=new Set();for(const x of res)if(x.ok){const h=host(x.u);if(hosts.has(h)&&!x.own)x.ok=false;hosts.add(h)} // o singura adresa pentru fiecare server
    G.servers=res;G.ranked=res.filter(x=>x.ok);if(G.ranked.some(x=>x.sim))G.ranked=G.ranked.filter(x=>x.sim);G.url=G.ranked[0]?.u;G.spread=1;
    if(!G.url)throw Error(`Niciun server ${C.name} nu răspunde. Verifică internetul sau pune o adresă RPC proprie în Setări.`);
  };
  // al doilea test, pe munca reala: aceleasi date ca majoritatea, simulare permisa, cat de repede vede blocul nou
  G.bench=async(rounds=4)=>{
    const calls=[C.bn,...G.pools().filter(p=>!p.ext).slice(0,60).flatMap(stateCalls)],data={to:"0x"+MC,data:multiData(calls)};
    let l=G.ranked.slice(0,24);
    const at="0x"+(Math.max(...l.filter(s=>s.own).map(s=>s.n),0)||l[0].n).toString(16),seen=new Map();
    await Promise.all(l.map(async s=>{
      try{s.fix=await send("eth_call",[data,at],s.u);seen.set(s.fix,(seen.get(s.fix)||0)+1+(s.own?.5:0))}catch{s.fix=null}
    }));
    const truth=[...seen].sort((a,b)=>b[1]-a[1])[0]?.[0];
    for(const s of l){s.good=!!s.fix&&s.fix===truth;delete s.fix}
    const best=l.filter(s=>s.good&&s.sim);G.simOK=best.length>0;l=G.simOK?best:l.filter(s=>s.good);
    if(C.pending&&l.length){ // Optimism: servere care arata blocul in lucru, la fiecare 200 ms
      await Promise.all(l.map(async s=>{
        const v=[];
        for(let k=0;k<6;k++){try{const [b,n]=await Promise.all([send("eth_getBlockByNumber",["pending",false],s.u,3000),send("eth_blockNumber",[],s.u,3000)]);v.push([Number(b.number),b.transactions.length,Number(n)])}catch{}await wait(250)}
        s.live=v.some((a,i)=>a[0]>a[2]&&v.slice(i+1).some(b=>b[0]===a[0]&&b[1]>a[1]));
      }));
      const live=l.filter(s=>s.live);G.tag=live.length?"pending":"latest";if(live.length)l=live;
    }
    // nota = cat de veche este informatia cand ajunge la noi (raspuns lent sau server ramas in urma)
    for(const s of l){s.sum=0;s.cnt=0;s.raw=0}
    for(let k=0;k<rounds;k++){
      const r=await Promise.all(l.map(async s=>{const t=performance.now();try{const h=await send("eth_call",[data,G.tag],s.u,4000),e=performance.now();return{s,ms:e-t,off:G.tag==="pending"?e-t:e-Number(word(multiParse(h,1)[0],0))*C.block}}catch{return{s}}})),ok=r.filter(x=>x.ms);
      if(!ok.length)continue;
      const lo=Math.min(...ok.map(x=>x.off)),fast=Math.min(...ok.map(x=>x.ms));
      for(const x of ok){x.s.cnt++;x.s.raw+=x.ms;x.s.sum+=x.off-lo+fast}
      await wait(150);
    }
    l=l.filter(s=>s.cnt>rounds/2);if(!l.length)return;
    for(const s of l){s.score=Math.round(s.sum/s.cnt);s.ms=Math.round(s.raw/s.cnt)}
    l.sort((a,b)=>a.score-b.score);
    G.ranked=l.slice(0,8);G.servers=[...G.ranked,...G.servers.filter(s=>!G.ranked.includes(s)).map(s=>({...s,ok:false}))];rank();
  };
  function rank(){
    G.ranked.sort((a,b)=>a.score-b.score);G.url=G.ranked[0].u;
    G.spread=Math.max(1,G.ranked.filter(s=>s.score<=G.ranked[0].score+120).slice(0,4).length);
  }
  // nota se corecteaza din mers, dupa fiecare citire; durata unui bloc se masoara (pe Arbitrum variaza)
  let seen=[],reads=0,blockMs=C.block;
  function rate(info,n){
    if(!info.s||!n)return;
    const live=G.tag==="pending",f=x=>x.t-x.n*blockMs;seen.push({t:info.t,n});if(seen.length>120)seen.shift();
    const a=seen[0],b=seen.at(-1);if(b.n-a.n>20)blockMs=(b.t-a.t)/(b.n-a.n);
    const age=live?info.ms:info.ms/2+f(b)-Math.min(...seen.slice(-40).map(f));
    info.s.score=Math.round((info.s.score??200)*.9+.1*Math.min(age,5000));info.s.ms=Math.round(info.s.ms*.9+.1*info.ms);
    if(++reads%25===0)rank();
  }
  // retea noua: masoara durata blocului, felul in care se numara blocurile si daca exista cost L1 separat
  G.learnChain=async()=>{
    const n=Number(await rpc("eth_blockNumber")),h=x=>"0x"+x.toString(16),k=Math.min(n,300),[a,b]=await Promise.all([rpc("eth_getBlockByNumber",[h(n-k),false]),rpc("eth_getBlockByNumber",[h(n),false])]);
    C.block=blockMs=Math.max(50,(Number(b.timestamp)-Number(a.timestamp))*1000/Math.max(1,k));
    const [arb,l1]=await multi([["64".padStart(40,"0"),"a3b1b31d"],["420000000000000000000000000000000000000f","f1c7a58b"+hx(500)]]);
    if(arb&&Number(word(arb,0))>n*.5&&Number(word(arb,0))<n*2)C.bn=["64".padStart(40,"0"),"a3b1b31d"];
    C.l1=!!l1;C.hold=Math.max(400,Math.round(2*C.block));C.every=Math.round(Math.min(1000,Math.max(200,C.block/2)));
  };
  G.nextServer=async own=>{await G.connect(own);if(G.markets)await G.bench(2)};

  // ---------- fonduri ----------
  const isEth=t=>t.t===C.weth;
  function findCall(d,v,x,y){
    const a=pad(x.t)+pad(y.t);
    switch(d.t){
      case"v2":case"cam":return[d.f,"e6a43905"+a];
      case"v3":return[d.f,"1698ee82"+a+hx(v.k)];
      case"cl":return[d.f,"28af8d0b"+a+hx(v.k)];
      case"sol":return[d.f,"79bc57d5"+a+hx(v.stable?1:0)];
      case"alg":return[d.f,"d9a641e1"+a];
    }
  }
  const PROBE=d=>10n**BigInt(d===8?5:d>=16?d-2:d+1); // suma mica de proba; a doua proba este de 100 de ori mai mare
  function stateCalls(p){
    if(p.stable)return(p.q||=[PROBE(p.x.dec),PROBE(p.x.dec)*100n]).map(q=>[p.a,"f140a35a"+hx(q)+pad(p.x.t)]);
    switch(p.t){
      case"v3":case"cl":return[[p.a,"3850c7bd"],[p.a,"1a686502"]];
      case"alg":return[[p.a,"e76c01e4"],[p.a,"1a686502"]];
      case"v4":return[[p.view,"c815641c"+p.id],[p.view,"fa6793d5"+p.id]];
      default:return[[p.a,"0902f1ac"]];
    }
  }
  // X, Y: rezerve (la V3/V4 rezerve virtuale in intervalul curent). rate = cati y pentru 1 x
  const M128=(1n<<128n)-1n,M160=(1n<<160n)-1n,fe=(w,k)=>Number(w>>k&0xffffffn),SK={v3:1n,cl:1n,alg:2n,v4:3n,v2:4n,sol:4n,cam:6n};
  function stateWords(p){
    const a=BigInt("0x"+(p.t==="v4"?p.view:p.a))<<8n;
    if(p.stable)return[a|5n,BigInt("0x"+p.x.t),...(p.q||=[PROBE(p.x.dec),PROBE(p.x.dec)*100n])];
    return p.t==="v4"?[a|3n,BigInt("0x"+p.id)]:[a|SK[p.t]];
  }
  const fix=p=>{const now=Date.now();return[p.kf&&p.kf.until>now?p.kf.k:1,p.kb&&p.kb.until>now?p.kb.k:1]}; // corectii de adancime invatate din simulari
  function setState(p,A,B){
    p.X=p.Y=p.rate=0;if((!A&&!B)||p.dead>Date.now())return;
    const sx=10**p.x.dec,sy=10**p.y.dec;let a,b;
    if(p.stable){
      const q=Number(p.q[0])/sx,k=Number(p.q[1])/Number(p.q[0]),o1=Number(A)/sy/q,o2=Number(B)/sy/(q*k);if(!o1||!o2)return;
      const v=(k-1)*q/Math.max(o1/o2-1,1e-9),r=o1*(1+q/v);a=p.gx*Math.min(v,1e12);b=r*a/p.gx; // iesire = r*x/(1+x/v)
    }else if(p.t==="v2"||p.t==="sol"||p.t==="cam"){
      const q=[Number(A&M128),Number(B&M128)];if(!p.x0)q.reverse();
      a=q[0]/sx;b=q[1]/sy;
      if(p.t==="cam"){const f=[A,B].map(w=>1-Number(w>>128n)/1e5);if(!p.x0)f.reverse();[p.gx,p.gy]=f}
    }else{
      const z=Number(A&M160)/2**96,L=Number(B);if(!z||!L)return;
      a=p.x0?L/z/sx:L*z/sx;b=p.x0?L*z/sy:L/z/sy;
      if(p.t==="alg"){const f=(p.one?[160n,160n]:[160n,184n]).map(i=>1-fe(A,i)/1e6);if(!p.x0)f.reverse();[p.gx,p.gy]=f.map(g=>g*(p.cal||1))}
      if(p.t==="v4"){const pr=fe(A,160n),lp=fe(A,184n),f=[pr&4095,pr>>12].map(q=>1-(q+lp*(1e6-q)/1e6)/1e6);if(!p.x0)f.reverse();[p.gx,p.gy]=f.map(g=>g*(p.cal||1))}
    }
    if(!(a>0&&b>0&&isFinite(a)&&isFinite(b)))return;
    p.X=a;p.Y=b;p.rate=b/a;
    const [kf,kb]=fix(p);p.f=[p.gx*b*kf,a*kf,p.gx];p.b=[p.gy*a*kb,b*kb,p.gy]; // schimbul x->y si y->x ca functie A*v/(B+C*v)
  }
  // ---------- fonduri fara formula simpla: pretul vine din cotatii reale, cate una pe directie, iar adancimea se remasoara rar ----------
  const lens=(data,tag,info)=>rpc("eth_call",[{from:USER,to:SIMADDR,data},tag,simState()],false,info);
  const ask=(p,back,v)=>({w:back?p.wb:p.wf,p:p.sa||p.a,a:(back?p.y:p.x).t,b:(back?p.x:p.y).t,v});
  async function quotes(list,tag,size=30){
    const out=Array(list.length).fill(0n),parts=[];for(let i=0;i<list.length;i+=size)parts.push([i,list.slice(i,i+size)]);
    const one=async([o,l])=>{
      const w=l.flatMap(q=>[q.w,"0x"+q.p,"0x"+q.a,"0x"+q.b,q.v]);
      try{const h=(await lens("0x15b15935"+hx(32)+hx(w.length)+w.map(hx).join(""),tag)).slice(130);if(!h)throw Error("gas");l.forEach((q,i)=>{out[o+i]=word(h,i+1)})}
      catch(e){if(l.length>1&&/gas|revert|execution|limit/i.test(e.message)){const m=l.length>>1;await Promise.all([one([o,l.slice(0,m)]),one([o+m,l.slice(m)])])}else if(l.length>1)throw e}
    };
    await Promise.all(parts.map(one));return out;
  }
  function setExt(p,of,ob){
    const sx=10**p.x.dec,sy=10**p.y.dec;p.rf=Number(of)/sy/(Number(p.qx)/sx);p.rb=Number(ob)/sx/(Number(p.qy)/sy);
    if(p.dead>Date.now()||(!p.rf&&!p.rb)){p.X=p.Y=p.rate=0;return}
    p.rate=p.rf&&p.rb?Math.sqrt(p.rf/p.rb):p.rf||1/p.rb;p.X=Math.min(p.vx,p.capx*4);p.Y=Math.min(p.vy,p.capy*4);
    const [kf,kb]=fix(p);p.f=[p.rf,1,1/(p.vx*kf)];p.b=[p.rb,1,1/(p.vy*kb)];
  }
  // adancimea: aceeasi cotatie la 10, 100 si 1000 de ori suma de proba
  G.deepen=async(list,tag=G.tag)=>{
    const ks=[1n,10n,100n,1000n],o=await quotes(list.flatMap(p=>[false,true].flatMap(back=>ks.map(k=>ask(p,back,(back?p.qy:p.qx)*k)))),tag);
    list.forEach((p,i)=>{for(const back of [false,true]){
      const r=o.slice(i*8+(back?4:0),i*8+(back?4:0)+4).map(Number),base=Number(back?p.qy:p.qx)/10**(back?p.y:p.x).dec;let j=0;for(let k=1;k<4;k++)if(r[k]>0)j=k;
      const k=Number(ks[j]),d=j&&r[0]?r[0]/(r[j]/k)-1:0;p[back?"vy":"vx"]=d>1e-9?(k-1)*base/d:1e15;p[back?"capy":"capx"]=base*k*(j===3?5:3);
    }setExt(p,o[i*8],o[i*8+4]);p.deepAt=Date.now()});
  };
  const PROP=new Set(["metric","woo","fluid"]);let extTurn=0;
  async function readExt(tag){ // preturile de oracol la fiecare scanare, restul pe rand
    const all=G.pools().filter(p=>p.ext),k=extTurn++,due=all.filter((p,i)=>PROP.has(p.t)||(i+k)%3===0),now=Date.now(),old=all.filter(p=>now-(p.deepAt||0)>(PROP.has(p.t)?25000:75000)).slice(0,8);for(const p of old)p.deepAt=now;
    const o=await quotes(due.flatMap(p=>[ask(p,false,p.qx),ask(p,true,p.qy)]),tag);if(old.length)G.deepen(old,tag).catch(()=>{});
    return{sig:o.join(),apply:()=>due.forEach((p,i)=>setExt(p,o[2*i],o[2*i+1]))};
  }
  // perechi {x,y}: fonduri existente
  async function findPools(list){
    const q=[];
    for(const {x,y} of list)for(const d of C.dex)for(const v of d.vars){
      const p={t:d.t,name:d.name,x,y,k:v.k||0,sp:v.sp||0,stable:!!v.stable,x0:BigInt("0x"+x.t)<BigInt("0x"+y.t)};
      if(d.t==="v4"){
        const a=isEth(x)?ZERO:x.t,b=isEth(y)?ZERO:y.t;p.x0=BigInt("0x"+a)<BigInt("0x"+b);p.a=d.pm;p.view=d.view;
        p.nat=a===ZERO||b===ZERO;p.id=keccak(pad(p.x0?a:b)+pad(p.x0?b:a)+hx(p.k)+hx(p.sp)+hx(0));
      }else p.call=findCall(d,v,x,y);
      p.d=d;q.push(p);
    }
    const ask=q.filter(p=>p.call),adr=await multi(ask.map(p=>p.call));
    ask.forEach((p,i)=>{p.a=adr[i]?.slice(24,64);if(/^0*$/.test(p.a||""))p.a=null});
    const ok=q.filter(p=>p.a),info=ok.map(p=>p.t==="cl"?[p.a,"ddca3f43"]:p.t==="sol"?[p.d.f,"cc56b2c5"+pad(p.a)+hx(p.stable?1:0)]:p.t==="cam"?[p.a,"9e548b7f"]:null);
    const ans=await multi(info.filter(Boolean));let i=0;
    ok.forEach((p,j)=>{
      const v=info[j]?ans[i++]:null,n=v?Number(word(v,0)):0;
      const fee=p.t==="cl"?(v?n/1e6:1):p.t==="sol"?(v?n/1e4:1):p.t==="cam"||p.t==="alg"?0:p.k/1e6;
      if(p.t==="cam"&&n)p.stable=true;
      p.gx=p.gy=1-fee;p.fee=fee;p.name+=p.stable?" stabil":p.t==="cam"||p.t==="alg"||p.t==="v2"?"":pctName(fee);
      delete p.d;delete p.call;
    });
    await read(ok,"latest");
    return ok;
  }
  async function read(pools,tag,lazy){
    pools=pools.filter(p=>!p.ext);const info={},parts=[];for(let i=0;i<pools.length||!i;i+=400)parts.push(pools.slice(i,i+400));
    const raw=(await Promise.all(parts.map((l,k)=>{const w=l.flatMap(stateWords);return lens("0x2031d3bf"+hx(64)+hx(l.length)+hx(w.length)+w.map(hx).join(""),tag,k?undefined:info)}))).map(h=>{if(h.length<194)throw Error("răspuns gol");return h.slice(130)});
    const n=Math.min(...raw.map(h=>Number(word(h,0)))),apply=()=>parts.forEach((l,k)=>l.forEach((p,i)=>setState(p,word(raw[k],1+2*i),word(raw[k],2+2*i))));
    if(tag===G.tag)rate(info,n);if(!lazy)apply();return{n,raw:raw.map(h=>h.slice(64)),apply};
  }
  G.pools=()=>[...G.markets.flatMap(m=>m.pools),...G.cross];
  G.load=async tokens=>{
    const meta=await multi(tokens.flatMap(t=>[[t,"95d89b41"],[t,"313ce567"]]));
    const list=tokens.map((t,i)=>({t,sym:NAMES[t]||text(meta[2*i]),dec:meta[2*i+1]?Number(word(meta[2*i+1],0)):-1})).filter(m=>m.sym&&m.dec>=0&&m.dec<=36&&m.t!==C.weth);
    const ps=(await findPools(list.map(y=>({x:ETH,y})))).filter(p=>p.X>=2); // sub 2 ETH adancime nu incape nimic util
    for(const m of list)m.pools=ps.filter(p=>p.y===m);
    return list.filter(m=>m.pools.length);
  };
  const mid=m=>{if(m===ETH)return 1;let p=null;for(const q of m.pools||[])if(q.X>0&&(!p||(!!p.ext-!!q.ext||q.X-p.X)>0))p=q;return p?p.rate:0};G.mid=mid;G.ETH=ETH; // pretul din fondul cel mai adanc
  G.loadCross=async()=>{
    const seen=new Set(),list=[];
    for(const x of G.markets.filter(m=>C.hubs.includes(m.t)))for(const y of G.markets){const k=[x.t,y.t].sort().join();if(x!==y&&!seen.has(k)){seen.add(k);list.push({x,y})}}
    G.cross=(await findPools(list)).filter(p=>p.X/(mid(p.x)||1/0)>=2);
  };
  G.ready=async(custom=[],extra=[])=>{
    if(G.markets)return;
    const m=await G.load([...new Set([...C.tokens,...custom,...extra])]);
    if(!m.length)throw Error("Nu am putut citi lista de fonduri. Încearcă din nou.");
    if(!G.markets){G.markets=m;try{await G.loadCross()}catch{G.cross=[]}G.prune()}
  };
  // pastreaza doar fondurile care pot face parte dintr-un traseu; asa citirea ramane rapida
  G.prune=()=>{
    for(let k=0;k<4;k++){ // un token cu un singur fond nu poate inchide un traseu
      const deg=new Map(G.markets.map(m=>[m,m.pools.length]));for(const p of G.cross)for(const t of [p.x,p.y])deg.set(t,(deg.get(t)||0)+1);
      const keep=new Set(G.markets.filter(m=>deg.get(m)>1||C.hubs.includes(m.t)));if(keep.size===G.markets.length)break;
      G.markets=G.markets.filter(m=>keep.has(m));G.cross=G.cross.filter(p=>keep.has(p.x)&&keep.has(p.y));
    }
  };
  // fondurile in care s-a tranzactionat in ultimele ore, citite direct din retea (prin sondaj): si cele mici, pe care listele publice nu le arata
  G.active=async({hours=12,windows=220,ms=6000,max=4000}={})=>{
    const n=Number(await rpc("eth_blockNumber")),span=Math.max(1,Math.round(ms/C.block)),back=Math.min(n-span-1,Math.round(hours*3.6e6/C.block)),h=x=>"0x"+x.toString(16),seen=new Map(),ext={},count={};let bad=0;
    await Promise.all(Array.from({length:windows},async(_,i)=>{
      const a=n-span-Math.round(back*(i+.5)/windows);
      try{for(const l of await rpc("eth_getLogs",[{fromBlock:h(a),toBlock:h(a+span-1),topics:[[...SWAPS,...XTOP.keys()]]}])){
        const k=XTOP.get(l.topics[0]),adr=l.address.slice(2).toLowerCase();
        if(k&&k!=="integral"){const s=ext[k]??=new Map(),key=k==="bal2"?l.topics[1].slice(2):k==="bal3"?l.topics[1].slice(26):adr;const o=s.get(key)||{n:0,toks:new Set()};o.n++;if(k==="wombat"||k==="dodo"){o.toks.add(l.data.slice(26,66));o.toks.add(l.data.slice(90,130))}s.set(key,o);count[k]=(count[k]||0)+1;continue}
        const v4=l.topics[0]===SWAPS[0];if(v4&&adr!==C.v4?.pm)continue;const t=v4?"v4":k||["v4","v2","v3","pancake3","solidly","algebra"][SWAPS.indexOf(l.topics[0])];count[t]=(count[t]||0)+1;
        const id=(v4?l.topics[1].slice(2):adr).toLowerCase();seen.set(id,(seen.get(id)||0)+1);
      }}catch{bad++}
    }));
    return{bad,windows,seconds:(windows-bad)*span*C.block/1000,count,ext,total:seen.size,list:[...seen].sort((a,b)=>b[1]-a[1]).slice(0,max).map(([a,c])=>({a,c,n:a.length===64?"uniswap v4":"fond"}))};
  };
  // ---------- schimburile care nu au formula simpla ----------
  // seen: ce s-a vazut in evenimente; usdOf(token): pretul in USD dintr-o sursa separata, pentru marimea probei si filtrul de lichiditate
  G.findExt=async(seen,usdOf,cand,log=()=>{})=>{
    const adr=h=>h&&h.length>=64?h.slice(24,64):null,N=t=>t===NATIVE||t===ZERO?C.weth:t,defs=[],rep={},big=h=>h?word(h,0):0n;
    const add=(t,a,name,A,B,wf,wb,o={})=>{if(A&&B&&N(A)!==N(B)){(rep[t]??={gasite:0}).gasite++;defs.push({t,a,name,A:N(A),B:N(B),wf,wb,...o})}};
    const pairAll=(t,a,name,toks,w,o)=>toks.forEach((A,i)=>toks.forEach((B,j)=>{if(i<j)add(t,a,name,A,B,w(i,j),w(j,i),{ij:i+"-"+j,...o})}));
    const safe=async(n,f)=>{try{await f()}catch(e){log("tip",n,"eroare",e.message.slice(0,160))}};
    await safe("fluid",async()=>{const h=(await rpc("eth_call",[{to:"0xb8f526718ff58758e256d9ad86bc194a9ff5986d",data:"0x"+sel("getAllPools()")},"latest"])).slice(2),c=Number(word(h,1));
      for(let i=0;i<c;i++){const [a,A,B]=[2,3,4].map(k=>h.slice(64*(k+4*i)+24,64*(k+4*i)+64)),e=t=>t===NATIVE;add("fluid",a,"Fluid",A,B,5n|(1n|(e(A)?2n:0n)|(e(B)?4n:0n))<<8n,5n|((e(B)?2n:0n)|(e(A)?4n:0n))<<8n)}});
    await safe("metric",async()=>{const F="2a53833cc95548cf52c7b159110e22d3a9018f32",[c]=await multi([[F,sel("nextPoolIdx()")]]),ps=(await multi(Array.from({length:Number(big(c))-1},(_,i)=>[F,sel("idxToPool(uint256)")+hx(i+1)]))).map(adr),im=await multi(ps.map(a=>[a,sel("getImmutables()")]));
      ps.forEach((a,i)=>{const h=im[i];if(h)add("metric",a,"Metric",h.slice(88,128),h.slice(152,192),6n|1n<<8n,6n)})});
    await safe("woo",async()=>{for(const P of ["ed9e3f98bbed560e66b89aac922e29d4596a9642","5520385bfcf07ec87c4c53a7d8d65595dff69fa4"]){
      const [q]=await multi([[P,sel("quoteToken()")]]),Q=adr(q);if(!Q)continue;const r=await multi(cand.map(t=>[P,sel("tokenInfos(address)")+pad(t)]));cand.forEach((t,i)=>{if(t!==Q&&r[i]&&word(r[i],0)>0n)add("woo",P,"WOOFi",Q,t,7n,7n,{ij:t.slice(0,6)})})}});
    await safe("dodo",async()=>{const l=[...(seen.dodo||new Map()).keys()],r=await multi(l.flatMap(a=>[[a,"4a248d2a"],[a,"d4b97046"]]));l.forEach((a,i)=>add("dodo",a,"DODO",adr(r[2*i]),adr(r[2*i+1]),8n|1n<<8n,8n))});
    await safe("lb",async()=>{const l=[...new Set([...(seen.lb||new Map()).keys(),...(G.lbHint||[])])],r=await multi(l.flatMap(a=>[[a,sel("getTokenX()")],[a,sel("getTokenY()")]]));l.forEach((a,i)=>add("lb",a,"LFJ Liquidity Book",adr(r[2*i]),adr(r[2*i+1]),9n|1n<<8n,9n))});
    await safe("mav",async()=>{const F="0a7e848aca42d879ef06507fca0e7b33a0a63c1e",[c]=await multi([[F,sel("poolCount()")]]),n=Math.min(400,Number(big(c))),l=new Set((seen.mav||new Map()).keys());
      for(let i=0;i<n;i+=100)try{const h=(await rpc("eth_call",[{to:"0x"+F,data:"0x"+sel("lookup(uint256,uint256)")+hx(i)+hx(Math.min(n,i+100))},"latest"])).slice(2),k=Number(word(h,1));for(let j=0;j<k;j++)l.add(h.slice(64*(j+2)+24,64*(j+3)))}catch{}
      const L=[...l],r=await multi(L.flatMap(a=>[[a,sel("tokenA()")],[a,sel("tokenB()")]]));L.forEach((a,i)=>add("mav",a,"Maverick V2",adr(r[2*i]),adr(r[2*i+1]),12n|1n<<8n,12n))});
    await safe("bal2",async()=>{const l=[...(seen.bal2||new Map()).keys()];for(const pid of l){const h=(await multi([[VAULT2,sel("getPoolTokens(bytes32)")+pid]]))[0];if(!h)continue;const o=Number(word(h,0))/32,c=Number(word(h,o)),t=Array.from({length:c},(_,i)=>h.slice(64*(o+1+i)+24,64*(o+2+i))),w=()=>10n|BigInt("0x"+pid.slice(40))<<160n;pairAll("bal2",VAULT2,"Balancer V2",t.filter(x=>x!==pid.slice(0,40)),w,{id:pid,sa:pid.slice(0,40)})}});
    await safe("bal3",async()=>{for(const a of (seen.bal3||new Map()).keys()){const h=(await multi([[VAULT3,sel("getPoolTokens(address)")+pad(a)]]))[0];if(!h)continue;const c=Number(word(h,1)),t=Array.from({length:c},(_,i)=>h.slice(64*(2+i)+24,64*(3+i)));pairAll("bal3",VAULT3,"Balancer V3",t,()=>11n,{id:pad(a),sa:a})}});
    await safe("wombat",async()=>{for(const [a,o] of seen.wombat||[]){const t=[...o.toks];pairAll("wombat",a,"Wombat",t,()=>15n)}});
    await safe("psm",async()=>{const P="2b05f8e1cacc6974fd79a673a341fe1f58d27266",t=(await multi(["usdc()","usds()","susds()"].map(f=>[P,sel(f)]))).map(adr);if(t.every(Boolean))pairAll("psm",P,"Spark PSM3",t,()=>13n)});
    await safe("curve",async()=>{const l=new Set(["7f90122bf0700f9e7e1f688fe926940e8839f353","c9b8a3fdecb9d5b218d02555a8baf332e5b740d5","960ea3e3c7fb317332d990873d354e18d7645590","30df229cefa463e991e29d42db0bae2e122b2ac7","6eb2dc694eb516b16dc9fbc678c60052bbdd7d80","a827a652ead76c6b0b3d19dba05452e06e25c27e","3e01dd8a5e1fb3481f0f589056b428fc308af0fb",...(seen.curve||new Map()).keys()]);
      for(const F of ["b17b674d9c5cb2e441f8e196a2f048a81355d031","9af14d26075f142eb3f292d5065eb3faa646167b","98ee851a00abee0d95d08cf4ca2bdce32aeaaf7f","bc0797015fcfc47d9c1856639cae50d0e69fbee8"]){const [c]=await multi([[F,sel("pool_count()")]]);for(const h of await multi(Array.from({length:Math.min(900,Number(big(c)))},(_,i)=>[F,sel("pool_list(uint256)")+hx(i)])))if(adr(h))l.add(adr(h))}
      const L=[...l],K=[0,1,2,3],co=await multi(L.flatMap(a=>K.map(i=>[a,sel("coins(uint256)")+hx(i)]))),ba=await multi(L.flatMap(a=>K.map(i=>[a,sel("balances(uint256)")+hx(i)])));rep.curve={gasite:0,adrese:L.length};
      const all=[...new Set(co.map(adr).filter(Boolean).map(N))],dec=await multi(all.map(t=>[t,"313ce567"])),D=new Map(all.map((t,i)=>[t,dec[i]?Number(big(dec[i])):18]));
      L.forEach((a,i)=>{const t=K.map(k=>adr(co[4*i+k])),usd=K.map(k=>t[k]?Number(big(ba[4*i+k]))/10**D.get(N(t[k]))*(usdOf(N(t[k]))||0):0),ok=K.filter(k=>t[k]&&usd[k]>400);
        for(const x of ok)for(const y of ok)if(x<y)add("curve",a,"Curve",t[x],t[y],4n|BigInt(x|y<<8)<<8n,4n|BigInt(y|x<<8)<<8n,{ij:x+"-"+y,tvl:usd.reduce((p,q)=>p+q,0)})})});
    return{defs,rep};
  };
  G.adoptExt=async({defs,rep},usdOf)=>{
    const by=new Map(G.markets.map(m=>[m.t,m])),need=[...new Set(defs.flatMap(d=>[d.A,d.B]))].filter(t=>t!==C.weth&&!by.has(t)),meta=await multi(need.flatMap(t=>[[t,"95d89b41"],[t,"313ce567"]]));
    need.forEach((t,i)=>{const sym=NAMES[t]||text(meta[2*i]),dec=meta[2*i+1]?Number(word(meta[2*i+1],0)):-1;if(sym&&dec>=0&&dec<=36)by.set(t,{t,sym,dec,pools:[]})});
    const usdT=m=>m===ETH?G.usd():usdOf(m.t)||(mid(m)?G.usd()/mid(m):0),ps=[];
    for(const d of defs){
      let A=d.A===C.weth?ETH:by.get(d.A),B=d.B===C.weth?ETH:by.get(d.B);if(!A||!B){rep[d.t].faraToken=(rep[d.t].faraToken||0)+1;continue}
      const depth=m=>m===ETH?1/0:Math.max(0,...m.pools.filter(p=>!p.ext).map(p=>p.X||0)),flip=depth(B)>depth(A),p={t:d.t,ext:true,name:d.name,a:d.a,ij:d.ij,k:0,sp:0,gx:1,gy:1,x0:true,tvl:d.tvl};if(d.id)p.id=d.id;if(d.sa)p.sa=d.sa;
      [p.x,p.y]=flip?[B,A]:[A,B];[p.wf,p.wb]=flip?[d.wb,d.wf]:[d.wf,d.wb];const ux=usdT(p.x),uy=usdT(p.y);
      if(!depth(p.x)||!ux||!uy){rep[d.t].faraPret=(rep[d.t].faraPret||0)+1;continue}
      const amt=(m,u)=>BigInt(Math.max(1,Math.round(50/u*10**Math.min(m.dec,12))))*10n**BigInt(Math.max(0,m.dec-12));p.qx=amt(p.x,ux);p.qy=amt(p.y,uy);ps.push(p); // proba: 50 USD
    }
    // Curve are doua forme ale functiei: o incercam pe a doua unde prima nu raspunde
    await G.deepen(ps,"latest");const again=ps.filter(p=>p.t==="curve"&&!p.rf&&!p.rb);for(const p of again){p.wf|=1n<<24n;p.wb|=1n<<24n}if(again.length)await G.deepen(again,"latest");
    const live=ps.filter(p=>p.rf&&p.rb);for(const p of ps)if(!(p.rf&&p.rb))rep[p.t].faraCotatie=(rep[p.t].faraCotatie||0)+1;
    // proba reala: cumparat si vandut inapoi 20 USD, prin schimburile adevarate
    const list=live.map(p=>({p,c:{legs:[{p,back:false},{p,back:true}],pre:p.x===ETH?undefined:[{p:p.x.pools.filter(q=>!q.ext).reduce((a,b)=>b.X>a.X?b:a),back:false}]},xs:[wei(20/G.usd())]})),old=[G.price,G.l1];
    G.price=G.l1=0n;try{await G.simulate(list,"latest",false,4)}finally{[G.price,G.l1]=old}
    const fresh=new Set();for(const {p,c} of list){const g=c.sim&&c.sim.start?Math.sqrt(Number(c.sim.out)/Number(c.sim.start)):0,R=rep[p.t];
      if(!(g>.93)){R.nuTrecProba=(R.nuTrecProba||0)+1;(R.ex??=[]).length<3&&R.ex.push(p.a.slice(0,10)+" "+p.x.sym+"/"+p.y.sym+" "+g.toFixed(4));continue}
      p.name+=pctName(Math.max(0,1-g));R.bune=(R.bune||0)+1;if(p.x===ETH)p.y.pools.push(p);else G.cross.push(p);fresh.add(p.x).add(p.y)}
    const have=new Set(G.markets.map(m=>m.t));for(const m of fresh)if(m!==ETH&&!have.has(m.t)){have.add(m.t);G.markets.push(m)}
    return rep;
  };
  // taxele care se schimba din mers (Aero, Ramses si altele): recitite periodic
  G.refees=async()=>{const l=G.pools().filter(p=>p.t==="v3"&&p.late),r=await multi(l.map(p=>[p.a,"ddca3f43"]));let c=0;l.forEach((p,i)=>{const k=r[i]?Number(word(r[i],0)):0;if(k>0&&k<1e6&&k!==p.k){p.k=k;p.gx=p.gy=1-k/1e6;c++}});return c};
  G.usd=()=>{const m=C.usd&&G.markets?.find(m=>m.t===C.usd);return m?mid(m):G.px};
  // ---------- fonduri gasite dupa adresa, indiferent de DEX ----------
  // Afla singur tipul fiecaruia, apoi il probeaza cu un dus-intors simulat: asa stim taxa reala si ca se poate vinde inapoi.
  G.adopt=async(list,px=0,keepTok=new Set())=>{
    if(px)G.px=px;
    const adr=h=>h&&h.length>=64?h.slice(24,64):null,known=new Set(G.markets?G.pools().map(p=>p.id||p.a):[]),isN=t=>t===C.weth||t===ZERO;
    list=list.filter(o=>!known.has(o.a));
    const plain=list.filter(o=>o.a.length===40),four=C.v4?list.filter(o=>o.a.length===64):[],Q=["0dfe1681","d21220a7","3850c7bd","1a686502","ddca3f43","e76c01e4","0902f1ac","22be3de1"];
    const r=await multi(plain.flatMap(o=>Q.map(d=>[o.a,d])),"latest",160),keys=await multi(four.map(o=>[C.v4.posm,"86b6be7d"+o.a.slice(0,50).padEnd(64,"0")]));
    const raw=[...plain.map((o,i)=>{const [t0,t1,s0,liq,fee,gs,rs,st]=r.slice(i*8,i*8+8);return{o,t0:adr(t0),t1:adr(t1),s0,liq,fee,gs,rs,st}}),
      ...four.map((o,i)=>{const k=keys[i];return k&&k.length>=320&&word(k,1)?{o,v4:true,t0:k.slice(24,64),t1:k.slice(88,128),k:Number(word(k,2)),sp:Number(word(k,3)&0xffffffn),hooks:k.slice(280,320)}:{o}})].filter(q=>q.t0&&q.t1&&q.t0!==q.t1);
    if(G.wide)for(let k=0;k<4;k++){ // tokenurile cu un singur fond nu pot inchide un traseu
      const deg=new Map();for(const q of raw)for(const t of [q.t0,q.t1])deg.set(t,(deg.get(t)||0)+1);
      const keep=raw.filter(q=>[q.t0,q.t1].every(t=>isN(t)||deg.get(t)>1||keepTok.has(t)||(G.markets||[]).some(m=>m.t===t)));if(keep.length===raw.length)break;raw.splice(0,raw.length,...keep);
    }
    // tokenuri
    const tok=new Map((G.markets||[]).map(m=>[m.t,m])),need=[...new Set(raw.flatMap(q=>[q.t0,q.t1]))].filter(t=>!isN(t)&&!tok.has(t));
    const meta=await multi(need.flatMap(t=>[[t,"95d89b41"],[t,"313ce567"]]));
    need.forEach((t,i)=>{const sym=NAMES[t]||text(meta[2*i]),dec=meta[2*i+1]?Number(word(meta[2*i+1],0)):-1;if(sym&&dec>=0&&dec<=36)tok.set(t,{t,sym,dec,pools:[]})});
    // V2 simplu sau de tip Solidly (are getAmountOut)
    const two=raw.filter(q=>!q.v4&&q.rs&&!(q.s0&&q.liq)&&!(q.gs&&q.liq));for(const q of two)q.R=[word(q.rs,0),word(q.rs,1)];
    const ga=await multi(two.flatMap(q=>[[q.o.a,"f140a35a"+hx(q.R[0]/1000n)+pad(q.t0)],[q.o.a,"f140a35a"+hx(q.R[1]/1000n)+pad(q.t1)]]));
    two.forEach((q,i)=>{q.ga=[ga[2*i],ga[2*i+1]].map(h=>h?word(h,0):0n)});
    const ps=[];
    for(const q of raw){
      const n0=isN(q.t0),n1=isN(q.t1),A=n0?ETH:tok.get(q.t0),B=n1?ETH:tok.get(q.t1);if(!A||!B||(n0&&n1))continue;
      const depth=m=>m===ETH?1/0:Math.max(0,...m.pools.map(p=>p.X||0)),flip=n1||(!n0&&depth(B)>depth(A)),[x,y]=flip?[B,A]:[A,B];
      const p={name:q.o.n||"?",x,y,x0:!flip,a:q.o.a,k:0,sp:0,stable:false,gx:1,gy:1,late:true};
      if(q.v4){p.t="v4";p.id=q.o.a;p.a=C.v4.pm;p.view=C.v4.view;p.k=q.k;p.sp=q.sp;p.nat=q.t0===ZERO;if(!/^0+$/.test(q.hooks))p.hooks=q.hooks}
      else if(q.s0&&q.liq){p.t="v3";p.k=q.fee?Number(word(q.fee,0)):3000;if(p.k>=1e6)continue;p.gx=p.gy=1-p.k/1e6}
      else if(q.gs&&q.liq){p.t="alg";p.one=true}
      else if(q.R&&q.R[0]>10000n&&q.R[1]>10000n){
        p.stable=!!q.st&&word(q.st,0)===1n;
        if(q.ga[0]&&q.ga[1]){
          p.t="sol";const [R0,R1]=q.R.map(Number),g=[[R0,R1,q.ga[0]],[R1,R0,q.ga[1]]].map(([i,o,out])=>{const a=Math.floor(i/1000),v=Number(out);return v*i/(a*(o-v))});
          if(p.stable)p.q=[q.R[flip?1:0]/10000n||1n,q.R[flip?1:0]/50n||2n];else{if(g.some(v=>!(v>.8&&v<1.0005)))continue;[p.gx,p.gy]=flip?[g[1],g[0]]:g}
        }else{if(p.stable)continue;p.t="v2";p.guess=true}
      }else continue;
      ps.push(p);
    }
    await read(ps,"latest");
    const min=(G.wide?200:3000)/(G.usd()||G.px||1500),nat=await proof(ps.filter(p=>p.x===ETH&&p.X>=min));
    for(const p of nat){p.y.pools.push(p)}
    const crs=await proof(ps.filter(p=>{
      if(p.x===ETH)return false;
      if(!p.x.pools?.length&&p.y.pools?.length){[p.x,p.y]=[p.y,p.x];p.x0=!p.x0;[p.gx,p.gy]=[p.gy,p.gx];[p.X,p.Y]=[p.Y,p.X];if(p.q)p.q=null} // pornim mereu din tokenul care se poate cumpara cu moneda retelei
      return p.x.pools?.length&&p.X/(mid(p.x)||1/0)>=min;
    }));
    for(const p of crs)G.cross.push(p);
    const have=new Set((G.markets||[]).map(m=>m.t)),used=new Set(crs.flatMap(p=>[p.x,p.y]));G.markets=[...(G.markets||[]),...[...tok.values()].filter(m=>(m.pools.length||used.has(m))&&!have.has(m.t))];
    return{raw:raw.length,native:nat.length,cross:crs.length};
  };
  async function proof(ps){
    const list=[],ks=[500,1000,1700,2000,2500,3000,5000,10000];
    for(const p of ps){
      const pre=p.x===ETH?undefined:[{p:p.x.pools.reduce((a,b)=>b.X>a.X?b:a),back:false}],v=(p.x===ETH?p.X:p.X/mid(p.x))*1e-4;
      for(const k of p.guess?ks:[p.k]){const q={...p,k};list.push({p,k,c:{legs:[{p:q,back:false},{p:q,back:true}],pre},xs:[wei(Math.max(v,1e-8))]})}
    }
    const old=[G.price,G.l1];G.price=G.l1=0n;try{await G.simulate(list,"latest",false,8)}finally{[G.price,G.l1]=old}
    const ok=[];
    for(const p of ps){
      const o=list.find(o=>o.p===p&&o.c.sim&&o.c.sim.start);if(!o)continue; // cea mai mica taxa acceptata de fond
      const g=Math.sqrt(Number(o.c.sim.out)/Number(o.c.sim.start));if(!(g>.95&&g<1.0002))continue;
      if(p.guess){p.k=o.k;p.gx=p.gy=1-o.k/1e6}
      const nom=p.stable?1:Math.sqrt(p.gx*p.gy);
      if(p.stable)p.gx=p.gy=Math.min(1,g);
      else if(Math.abs(g/nom-1)>2e-4){p.cal=g/nom;if(p.t!=="alg"&&p.t!=="v4"){p.gx*=p.cal;p.gy*=p.cal}}
      p.name+=(p.stable?" stabil":"")+pctName(Math.max(0,1-g));ok.push(p);
    }
    await read(ok,"latest");return ok.filter(p=>p.X>0);
  }

  // ---------- simulare ----------
  const simState=()=>({[SIMADDR]:{code:"0x"+SIM,balance:"0x"+(10n**27n).toString(16)},[USER]:{balance:"0x"+(10n**27n).toString(16)}});
  // expeditor obisnuit si pret real al gasului: unele tokenuri se poarta frumos doar cand vad ca sunt simulate
  const simCall=data=>({from:USER,to:SIMADDR,data,...(G.price>0n?{gasPrice:"0x"+G.price.toString(16)}:{})});
  function simData(list){
    const w=[list.reduce((n,o)=>n+o.xs.length,0)];
    for(const {c,xs} of list){
      const pre=c.pre||[];w.push((pre.length+c.legs.length)|pre.length<<8);
      for(const {p,back} of [...pre,...c.legs]){const [i,o]=back?[p.y,p.x]:[p.x,p.y];w.push(p.ext?(back?p.wb:p.wf):BigInt(KIND[p.t])|BigInt(p.t==="v4"||p.t==="v2"?p.k:0)<<8n|BigInt(p.sp)<<40n|BigInt("0x"+(p.hooks||"0"))<<96n,"0x"+(p.sa||p.a),"0x"+i.t,"0x"+o.t)}
      w.push(xs.length,...xs);
    }
    return"0xcaada984"+pad(C.weth)+hx(64)+hx(w.length)+w.map(hx).join("");
  }
  // ruleaza schimburile reale (transferuri, callback-uri, taxe) intr-un eth_call; noteaza cea mai buna suma din xs
  G.simulate=async(list,tag=G.tag,own=false,chunk=2)=>{
    const one=async l=>{
      const h=(await rpc("eth_call",[simCall(simData(l)),tag,simState()],own)).slice(130);let o=0;
      if(!h)throw Error("serverul nu permite simularea");
      for(const {c,xs} of l){
        const l0=c.legs[0],t0=l0&&(l0.back?l0.p.y:l0.p.x),unit=c.pre?10**t0.dec*mid(t0)/1e18:0;let best=null; // unitati din tokenul de pornire pentru 1 wei
        for(const x of xs){
          const [out,g,start,...mids]=Array.from({length:6},()=>word(h,o++));if(!out)continue;
          learn(c.legs,start,mids);
          const gas=g+BigInt(BASEGAS),a=Number(out-start)/unit,b=Number(x)*(Number(out)/Number(start)-1), // a doua socoteala, fara pret: cat la suta a crescut suma platita
            win=c.pre?BigInt(Math.round(a>0?Math.min(a,b):a)):out-start,net=win-gas*G.price-G.l1;
          if(!best||net>best.net)best={net,x,gas,out,start};
        }
        c.sim=best;
      }
      for(const q of l)q.c.simN=Number(word(h,o));
    };
    const safe=l=>one(l).catch(async e=>{ // unele servere au limita mica de gas: impartim
      if(!/gas|revert|execution/i.test(e.message))throw e;
      if(l.length===1){l[0].c.sim=null;return}
      const h=l.length>>1;await Promise.all([safe(l.slice(0,h)),safe(l.slice(h))]);
    });
    const parts=[];for(let i=0;i<list.length;i+=chunk)parts.push(list.slice(i,i+chunk));
    await Promise.all(parts.map(safe));
  };
  // Compara fiecare schimb simulat cu formula. Daca fondul s-a dovedit mai putin adanc, tine minte asta un minut.
  function learn(legs,start,mids){
    let a=start;
    legs.forEach(({p,back},i)=>{
      const [din,dout]=back?[p.y.dec,p.x.dec]:[p.x.dec,p.y.dec],v=Number(a)/10**din,o=Number(mids[i])/10**dout,g=p.ext?1:back?p.gy:p.gx,R=p.ext?(back?p.rb:p.rf):back?1/p.rate:p.rate,D=p.ext?(back?p.vy:p.vx):back?p.Y:p.X;a=mids[i];p.ok=true;if(p.ext&&v>(back?p.capy:p.capx))return;
      if(!(v>0&&o>0&&D>0))return;
      const loss=g*R*v/o-1;if(loss<=0)return;
      const k=g*v/loss/D,key=back?"kb":"kf",old=p[key]&&p[key].until>Date.now()?p[key].k:1;
      if(k<old*.9&&loss>1e-6)p[key]={k:Math.max(k,1e-6),until:Date.now()+60000};
    });
  }
  let priced=0,l1At=0;const gasSeen=[];
  async function gasPrice(tip){
    const now=Date.now();if(now-priced<3000)return;priced=now;
    try{
      G.price=BigInt((await rpc("eth_getBlockByNumber",["latest",false])).baseFeePerGas||0)+(C.tip??tip);
      if(C.auto){ // unele servere umfla pretul gasului: luam mijlocul ultimelor raspunsuri
        gasSeen.push(BigInt(await rpc("eth_gasPrice")));if(gasSeen.length>7)gasSeen.shift();const g=[...gasSeen].sort((a,b)=>a<b?-1:1)[gasSeen.length>>1];if(g>G.price)G.price=g}
      if(C.l1&&now-l1At>30000){l1At=now;const r=await multi([["420000000000000000000000000000000000000f","f1c7a58b"+hx(500)]]);if(r[0])G.l1=word(r[0],0)}
    }catch(e){priced=0;throw e}
  }
  // ---------- trasee ----------
  const mul=(l,m)=>[l[0]*m[0],l[1]*m[1],m[1]*l[2]+m[2]*l[0]];
  const gasOf=legs=>legs.reduce((g,l)=>g+GAS[l.p.t],BASEGAS);
  function score(t,gas){ // castigul estimat dupa gas; daca nu e castig, cat de aproape e pretul
    const mar=t[0]/t[1]-1,d=Math.sqrt(t[0])-Math.sqrt(t[1]);
    return mar>0?d*d/t[2]-gas:mar*.01-gas;
  }
  const pk=p=>(p.id||p.a)+(p.ij||"");G.pk=pk;
  function cand(m,legs,t,s){
    const mar=t[0]/t[1]-1;
    return{m,legs,sym:ETH.sym,mar,est:s,xo:best(t,legs),key:legs.map(l=>pk(l.p)+(l.back?"b":"a")).join()};
  }
  const ghosts=new Map(); // trasee care par bune pe hartie, dar pierd in simulare
  const ghost=(key,est)=>{const g=ghosts.get(key);return!!g&&g.until>Date.now()&&est<g.est*1.3};
  // cat incape: la fondurile cu cotatii pretul poate ramane drept pana la epuizarea stocului
  const capOf=legs=>{let c=1/0;for(const {p,back} of legs)if(p.ext){const m=back?p.y:p.x,e=mid(m);if(e)c=Math.min(c,(back?p.capy:p.capx)/e)}return c};
  const best=(t,legs)=>t[0]>t[1]?Math.min(200*Math.max(1,unit()),(Math.sqrt(t[0]*t[1])-t[1])/t[2],capOf(legs)):0;
  const lim=(l,k)=>l.length<9?l:[...new Set([...[...l].sort((a,b)=>b[k][0]/b[k][1]-a[k][0]/a[k][1]).slice(0,6),...[...l].sort((a,b)=>b.X-a.X).slice(0,3)])];
  function routes(free){
    const g1=free?0:(Number(G.price))/1e18,l1=free?0:Number(G.l1)/1e18,cost=(...p)=>p.reduce((g,x)=>g+GAS[x.t],BASEGAS)*g1+l1,hits=[],rows=[],tri=[];let count=0;
    let top,ts;const reset=()=>{top=null;ts=-1/0};
    const take=(m,legs,t,v)=>{ // pastreaza cel mai bun traseu din grup si toate cele pe plus
      count++;if(v<=ts&&v<=0)return;
      if(v>0&&legs.some(l=>l.p.ext)){const x=best(t,legs);v=t[0]*x/(t[1]+t[2]*x)-x-(free?0:gasOf(legs)*g1+l1);if(v<=ts&&v<=0)return}
      const c=cand(m,legs,t,v);if(v>0){if(ghost(c.key,v))return;hits.push(c)}
      if(v>ts){ts=v;top=c}
      return c;
    };
    for(const m of G.markets){
      const ps=m.live=m.pools.filter(p=>p.X>0);m.inL=lim(ps,"f");m.outL=lim(ps,"b");reset();
      for(const b of ps)for(const s of ps)if(b!==s){const t=mul(b.f,s.b);take(m,[{p:b,back:false},{p:s,back:true}],t,score(t,cost(b,s)))}
      if(top)rows.push({m,ps,top});
    }
    const pairs=new Map(),adj=new Map(),link=(a,b,l)=>{if(!adj.has(a))adj.set(a,new Map());const m=adj.get(a);if(!m.has(b))m.set(b,[]);m.get(b).push(l)};
    for(const q of G.cross)if(q.X>0){
      const k=q.x.t<q.y.t?q.x.t+q.y.t:q.y.t+q.x.t;if(!pairs.has(k))pairs.set(k,[]);pairs.get(k).push(q);link(q.x,q.y,{p:q,back:false});link(q.y,q.x,{p:q,back:true});reset();
      for(const [from,md,to,back] of [[q.x,q.f,q.y,false],[q.y,q.b,q.x,true]])for(const a of from.inL){
        const h=mul(a.f,md);
        for(const z of to.outL){const t=mul(h,z.b);take(q.y,[{p:a,back:false},{p:q,back},{p:z,back:true}],t,score(t,cost(a,q,z)))}
      }
      if(top)tri.push(top);
    }
    for(const ps of pairs.values())if(ps.length>1){ // intre doua fonduri fara ETH, de ex. USDC -> cbBTC -> USDC; sumele se trec in ETH
      const [A,B]=[ps[0].x,ps[0].y],dp=m=>(m.live||[]).reduce((a,b)=>b.ext?a:Math.max(a,b.X),0),x=dp(B)>dp(A)?B:A,e=mid(x),en=(x.live||[]).filter(p=>!p.ext),entry=en.length?en.reduce((a,b)=>b.X>a.X?b:a):null;reset();if(!e||!entry)continue;
      const go=ps.map(p=>({p,back:p.x!==x})),ret=ps.map(p=>({p,back:p.x===x})),fx=l=>l.back?l.p.b:l.p.f;
      for(const g of go)for(const r of ret)if(g.p!==r.p){const u=mul(fx(g),fx(r)),t=[u[0]*e,u[1]*e,u[2]*e*e],c=take(g.back?g.p.x:g.p.y,[g,r],t,score(t,cost(g.p,r.p)));if(c){c.from=x.sym;c.pre=[{p:entry,back:false}]}} // v (ETH) = x/e
      if(top)tri.push(top);
    }
    // trei tokenuri fara moneda retelei, de ex. USDC -> WETH -> LINK -> USDC
    const fn=l=>l.back?l.p.b:l.p.f,few=l=>l.length<4?l:[...l].sort((a,b)=>fn(b)[0]/fn(b)[1]-fn(a)[0]/fn(a)[1]).slice(0,4),order=new Map(G.markets.map((m,i)=>[m,i]));
    for(const [a,na] of adj)if(a.live?.length){
      const e=mid(a),en=a.live.filter(p=>!p.ext),entry=en.length?en.reduce((x,y)=>y.X>x.X?y:x):null;if(!e||!entry)continue;
      for(const [b,ab] of na)for(const [c,bc] of adj.get(b)||[]){
        const ca=c!==a&&adj.get(c)?.get(a);if(!ca||(b.live?.length&&order.get(b)<order.get(a))||(c.live?.length&&order.get(c)<order.get(a)))continue;
        reset();
        for(const l1 of few(ab))for(const l2 of few(bc)){const h=mul(fn(l1),fn(l2));for(const l3 of few(ca)){
          const u=mul(h,fn(l3)),t=[u[0]*e,u[1]*e,u[2]*e*e],k=take(b,[l1,l2,l3],t,score(t,cost(l1.p,l2.p,l3.p)));if(k){k.from=a.sym;k.pre=[{p:entry,back:false}]}
        }}
        if(top)tri.push(top);
      }
    }
    const by=(a,b)=>b.est-a.est;
    rows.sort((a,b)=>by(a.top,b.top));tri.sort(by);hits.sort(by);
    return{hits,rows,tri,count};
  }
  const wei=x=>BigInt(Math.max(1,Math.round(x*1e9)))*10n**9n;
  const unit=()=>{const u=G.usd();return u?1565/u:1}; // cate monede native fac cat 1 ETH (1.565 USD)
  const sizes=c=>{const u=unit();return c.xo>.0002*u?[.15,.4,.7,1,1.5].map(k=>wei(Math.max(.0002*u,c.xo*k))):[wei(.001*u),wei(.005*u),wei(.02*u)]};
  G.paper=new Map();const note=(c,why)=>{const o=G.paper.get(c.key)||{n:0,p:pathText(c),why,est:0,net:null,legs:c.legs};o.n++;o.why=why;if(c.est>o.est){o.est=c.est;o.net=c.sim?Number(c.sim.net)/1e18:null}G.paper.set(c.key,o);if(G.paper.size>4000)G.paper.delete(G.paper.keys().next().value)};
  let old="",lastFull=0,todo=[],current=null;
  // o scanare; null daca nu s-a schimbat nimic. full: simuleaza mereu primele trasee (pentru afisare)
  G.scan=async({tip=10n**9n,full=false}={})=>{
    const t0=performance.now(),pools=G.pools(),[st,qx]=await Promise.all([read(pools,G.tag,true),readExt(G.tag),gasPrice(tip)]),now=Date.now();
    G.stat.reads++;G.head=Math.max(G.head,st.n);if(st.n&&st.n<G.last){G.stat.stale++;return null} // server ramas in urma
    const sig=st.raw.join()+qx.sig,same=sig===old;let pick,r=current;
    const many=G.wide?64:8; // cautare larga: mai multe trasee deodata, mai rar
    if(same){if(!todo.length)return null;pick=todo.splice(0,many)} // nimic nou: mai trecem prin cele ramase
    else{
      if(!/[1-9a-f]/.test(st.raw[0]))throw Error("serverul nu a trimis prețuri");
      old=sig;G.last=st.n;st.apply();qx.apply();r=current=routes();
      const uses=new Map();todo=[]; // cel mult 3 trasee prin acelasi fond, ca un fond ciudat sa nu ocupe toate locurile
      for(const c of r.hits){if(todo.length>=(G.wide?256:60))break;if(c.legs.some(l=>(uses.get(l.p)||0)>=3))continue;for(const l of c.legs)uses.set(l.p,(uses.get(l.p)||0)+1);todo.push(c)}
      pick=todo.splice(0,many);
      if(full||now-lastFull>10000){lastFull=now;const k=new Set(pick.map(c=>c.key));pick=[...pick,...[...r.rows.slice(0,4).map(x=>x.top),...r.tri.slice(0,3)].filter(c=>!k.has(c.key))].slice(0,many+2)}
    }
    if(pick.length&&G.simOK!==false)await G.simulate(pick.map(c=>({c,xs:sizes(c)})));
    if(ghosts.size>3000)for(const [k,g] of ghosts)if(g.until<now)ghosts.delete(k);
    const good=pick.filter(c=>c.sim);
    for(const c of good){c.net=c.sim.net;c.x=c.sim.x;c.gas=c.sim.gas;if(c.est>0&&c.net<=0n){ghosts.set(c.key,{est:c.est,until:now+15000});note(c,"pierde")}}
    for(const c of pick)if(!c.sim&&c.est>0){ // schimbul esueaza: token blocat sau fond special
      ghosts.set(c.key,{est:c.est*3,until:now+120000});note(c,"esueaza");
      for(const {p} of c.legs)if(!p.ok&&(p.fails=(p.fails||0)+1)>=3)p.dead=now+18e5;
    }
    good.sort((a,b)=>a.net<b.net?1:-1);
    const same_=new Map(good.map(c=>[c.key,c]));
    for(const x of r.rows)x.top=same_.get(x.top.key)||x.top;
    return{n:st.n,at:Date.now(),same,keys:r.keys||=new Set(r.hits.map(c=>c.key)),price:G.price,all:pools.length,routes:r.count,rows:r.rows,tri:r.tri.map(c=>same_.get(c.key)||c),good,best:good[0],hits:r.hits.length,ms:performance.now()-t0};
  };
  // Cat rezista ocazia: aceeasi suma, acelasi traseu, simulata din nou dupa hold/2, hold, 2x, 4x... pe serverele cunoscute.
  G.track=async(c,at=Date.now(),res={ms:0,after:null,at:{}})=>{
    const steps=[...new Set([C.hold/2,C.hold,1000,2000,3000,5000,10000,20000,40000,...(G.wide?[90000,180000]:[])].filter(t=>t>=C.hold/2))].sort((a,b)=>a-b);
    for(let k0=0;k0<steps.length;k0++){
      const k=steps[k0];await wait(at+k-Date.now());
      const o={c:{legs:c.legs,pre:c.pre},xs:[c.x]};let net=null;
      try{
        let tag=G.tag; // cere explicit cel mai nou bloc vazut, ca un server ramas in urma sa nu arate o ocazie deja disparuta
        if(tag==="latest"){G.head=Math.max(G.head,Number(await rpc("eth_blockNumber",[],true)));tag="0x"+G.head.toString(16)}
        await G.simulate([o],tag,true);net=o.c.sim?o.c.sim.net:-c.x/100n;
      }catch{if((res.err=(res.err||0)+1)>3){res.rupt=true;break}k0--;await wait(200);continue}
      if(k===C.hold||(res.after===null&&net<=0n))res.after=net;
      if(net<=0n)break;
      res.ms=k;res.at[k]=net;res.n=o.c.simN||res.n;res.next=(steps[steps.indexOf(k)+1]||k+3000)-k;
    }
    return res;
  };
  G.ladder=async(c,n)=>{
    const u=unit(),base=[1,3,10,30,100,300,1000,3000,10000,30000,100000,300000].map(d=>d/(G.usd()||1500)),xs=[...new Set([...base,...[.5,.75,.9,1,1.1,1.3,2].map(k=>Number(c.x)/1e18*k)])].map(wei),o={c:{legs:c.legs,pre:c.pre},xs};
    await G.simulate([o],"0x"+n.toString(16));return o.c.sim;
  };
  // trasee cu castig inainte de gas: arata cate diferente raman deschise doar fiindca nu platesc gasul
  G.gross=async(k=40)=>{const r=routes(true),pick=r.hits.slice(0,k);if(pick.length)await G.simulate(pick.map(c=>({c,xs:sizes(c)})));return{all:r.hits.length,list:pick.filter(c=>c.sim&&c.sim.net+c.sim.gas*G.price+G.l1>0n)}};
  // Cine a luat ocazia vazuta la blocul n si ce i-a ramas. Nu ajunge ca o tranzactie sa treaca prin aceleasi fonduri:
  // socotim din transferuri cat a scos botul, apoi din soldul lui cat a pastrat. Diferenta a platit-o ca sa fie primul,
  // prin gas sau direct celui care construieste blocul (plata directa nu apare in pretul gasului).
  G.winner=async(c,n,more=0)=>{
    if(G.tag==="pending"||!n)return null;
    const h=x=>"0x"+x.toString(16),span=Math.ceil((3000+more)/C.block),head=Math.max(G.head,Number(await rpc("eth_blockNumber",[],true)));if(head<=n)return null;
    const logs=await rpc("eth_getLogs",[{fromBlock:h(n+1),toBlock:h(Math.min(head,n+span)),address:[...new Set(c.legs.map(l=>"0x"+l.p.a))]}],true),txs=new Map();
    for(const g of logs){
      const l=c.legs.find(({p})=>g.address.toLowerCase()==="0x"+p.a&&(!p.id||g.topics[1]==="0x"+p.id));if(!l)continue;
      const t=txs.get(g.transactionHash)||{h:g.transactionHash,n:Number(g.blockNumber),i:Number(g.transactionIndex),pools:new Set()};t.pools.add(l.p);txs.set(t.h,t);
    }
    const all=[...txs.values()].sort((a,b)=>a.n-b.n||a.i-b.i),want=Number(c.net)/1e18*.25; // credem ca el a luat-o daca a scos macar un sfert din ce vedeam noi
    const some=[...all].sort((a,b)=>b.pools.size-a.pools.size).slice(0,14).sort((a,b)=>a.n-b.n||a.i-b.i),rcs=await Promise.all(some.map(t=>rpc("eth_getTransactionReceipt",[t.h],true)));
    for(let k=0;k<some.length;k++){
      const t=some[k],rc=rcs[k],who=[...new Set([rc.from,rc.to].filter(Boolean).map(a=>a.toLowerCase().slice(2)))],g=flows(rc,who);if(!g||(g.out<want&&!g.odd)||g.out>want*24)continue; // mult peste ce vedeam noi = un schimb obisnuit, nu ocazia noastra
      const bal=await Promise.all(who.flatMap(a=>[t.n-1,t.n].map(b=>rpc("eth_getBalance",["0x"+a,h(b)],true))));let d=0;
      for(let q=0;q<bal.length;q+=2)d+=Number(BigInt(bal[q+1])-BigInt(bal[q]))/1e18;
      const kept=g.tok+g.wrap+d,fee=Number(BigInt(rc.effectiveGasPrice)*BigInt(rc.gasUsed)+BigInt(rc.l1Fee||0))/1e18;if(Math.max(kept,g.odd?-1:g.out)<want||kept>want*24)continue;
      const bf=await rpc("eth_getBlockByNumber",[h(t.n),false]).then(b=>BigInt(b.baseFeePerGas||0)).catch(()=>null),tip=bf===null?null:Number((BigInt(rc.effectiveGasPrice)-bf)*BigInt(rc.gasUsed))/1e18;
      return{bot:true,ms:(t.n-n)*C.block,kept,paid:g.odd?null:Math.max(fee,g.out-kept),fee,tip,pos:t.i,tb:!!rc.timeboosted,to:rc.to,tx:t.h};
    }
    return{bot:false,trades:all.length,ms:all[0]?(all[0].n-n)*C.block:null};
  };
  // Ce a intrat minus ce a iesit din conturile botului, in moneda retelei: tok = transferuri, wrap = impachetari, out = cat a scos din schimburi.
  // null = nu este arbitraj (a dat un token al carui pret nu-l stim). odd = a trecut printr-un fond V4 necunoscut, deci out nu este sigur.
  function flows(rc,who){
    const by=new Map(G.markets.map(m=>[m.t,m])),v4=new Map(G.pools().filter(p=>p.t==="v4").map(p=>["0x"+p.id,p])),sum=new Map(),ad=t=>(t||"").slice(26).toLowerCase(),big=l=>Number(BigInt(l.data.slice(0,66)));let wrap=0,native=0,odd=false;
    const mint=rc.logs.some(l=>l.address.toLowerCase().slice(2)===C.weth&&l.topics[0]===MOVE&&l.topics.length===3&&(/^0x0+$/.test(l.topics[1])||/^0x0+$/.test(l.topics[2])));
    for(const l of rc.logs){
      const t=l.address.toLowerCase().slice(2);if(l.data.length<66)continue;
      if(l.topics[0]===MOVE&&l.topics.length===3){const d=(who.includes(ad(l.topics[2]))?1:0)-(who.includes(ad(l.topics[1]))?1:0);if(d)sum.set(t,(sum.get(t)||0)+d*big(l))}
      else if(t===C.weth&&!mint&&l.topics.length===2&&who.includes(ad(l.topics[1])))wrap+=(l.topics[0]===WRAP?1:l.topics[0]===UNWRAP?-1:0)*big(l)/1e18; // nu apare ca transfer
      else if(l.topics[0]===SWAPS[0]){const p=v4.get(l.topics[1]);if(!p)odd=true;else if(p.nat)native+=Number(BigInt.asIntN(128,BigInt("0x"+l.data.slice(34,66))))/1e18} // moneda retelei, direct din fondul V4
    }
    let tok=0;
    for(const [t,v] of sum){
      if(t===C.weth){tok+=v/1e18;continue}
      const m=by.get(t),q=m&&mid(m);if(q)tok+=v/10**m.dec/q;else if(v<0)return null;
    }
    return{tok,wrap,out:tok+native,odd};
  }
  // la cate milisecunde dupa crearea blocului stiam deja rezultatul (doar unde blocul are ora exacta, ca pe BNB Chain)
  G.lag=async(n,at)=>{const b=await rpc("eth_getBlockByNumber",["0x"+n.toString(16),false],true),t=Number(b.milliTimestamp||0);return t?at-t:null};
  // test: dus-intors prin acelasi fond, pe fiecare tip de DEX; trebuie sa ramana suma minus doua taxe
  G.selftest=async()=>{
    const out={};
    for(const p of G.markets.flatMap(m=>m.pools).filter(p=>p.X>5).sort((a,b)=>b.X-a.X)){
      const k=p.t+(p.stable?"-stabil":"");if((out[k]||[]).length>=4)continue;
      const c={legs:[{p,back:false},{p,back:true}]},x=10n**15n;
      try{await G.simulate([{c,xs:[x]}])}catch(e){(out[k]??=[]).push(p.name+" "+p.y.sym+": "+e.message);continue}
      (out[k]??=[]).push(`${p.name} ${p.y.sym}: ${c.sim?(Number(c.sim.out)/1e15).toFixed(5)+" / "+(p.gx*p.gy).toFixed(5)+" gas "+(c.sim.gas):"esuat"}`);
    }
    return out;
  };
  // moneda "impachetata" este cea buna? (depunerea trebuie sa mearga)
  G.wrapOK=async()=>{const c={legs:[]};await G.simulate([{c,xs:[10n**15n]}],"latest");return!!c.sim&&c.sim.out===10n**15n};
  // sold doar pentru citire
  G.balances=async a=>{
    const all=[...G.markets],[bal]=await Promise.all([multi([[MC,"4d2301cc"+pad(a)],[C.weth,"70a08231"+pad(a)],...all.map(m=>[m.t,"70a08231"+pad(a)])]),read(G.pools(),"latest")]);
    if(!bal[0])throw Error("serverul nu a trimis soldul");
    const items=[{s:ETH.sym,q:Number(word(bal[0],0))/1e18},{s:"W"+ETH.sym,q:Number(word(bal[1]||"",0))/1e18},...all.map((m,i)=>{const q=Number(word(bal[i+2]||"",0))/10**m.dec,r=mid(m);return{s:m.sym,q,e:r?q/r:0}})]
      .map(o=>({e:o.q,...o})).filter((o,i)=>i===0||o.q>0).sort((x,y)=>y.e-x.e);
    return{items,usd:G.usd()};
  };
  G.multi=multi;G.rpc=rpc;
  // serverele care pot rula o simulare pe starea unui bloc vechi
  G.archive=async n=>{const l=[],data=simCall(simData([{c:{legs:[]},xs:[10n**15n]}]));await Promise.all(G.servers.filter(s=>s.ms!==null).map(async s=>{try{const h=await send("eth_call",[data,"0x"+n.toString(16),simState()],s.u,8000);if(h.length>=130&&Math.abs(Number(word(h.slice(130),6))-n)<=1)l.push(s)}catch{}}));return l};
  G.use=l=>{G.ranked=l;G.url=l[0]?.u;G.spread=Math.max(1,Math.min(4,l.length));for(const s of l)s.off=s.bad=0};
  return G;
}
