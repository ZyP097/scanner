// Retelele urmarite de agent. slug = numele din DexScreener, sym = moneda retelei, weth = varianta ei "impachetata".
// v4 = contractele Uniswap V4 din documentatia oficiala. Restul (schimburi, tokenuri, servere) se afla automat.
const low=s=>s.toLowerCase().replace(/^0x/,""),OP="4200000000000000000000000000000000000006";
const four=(pm,view,posm)=>({pm:low(pm),view:low(view),posm:low(posm)}),PM="0x360e68faccca8ca495c1b759fd9eee466db9fb32",VW="0x76fd297e2d437cd7f76d50f01afe6160f86e9990";
export const NETS={
  base:{main:true,slug:"base",name:"Base",v4:four("0x498581ff718922c3f8e6a244956af099b2652b2b","0xa3c0c9b65bad0b08107aa264b0f3db444b867a71","0x7c5f5a4bbd8fd63184577525326123b519429bdc")},
  arb:{main:true,slug:"arbitrum",name:"Arbitrum",v4:four(PM,VW,"0xd88f38f930b7952f2db2432cb002e7abbf3dd869")},
  op:{main:true,slug:"optimism",name:"Optimism",v4:four("0x9a13f98cb987694c9f086b1f5eb990eea8264ec3","0xc18a3169788f4f75a170290584eca6395c75ecdb","0x3c3ea4b57a46241e54610e5f022e5c45859a1017")},
  unichain:{id:130,slug:"unichain",name:"Unichain",sym:"ETH",weth:OP,v4:four("0x1f98400000000000000000000000000000000004","0x86e8631a016f9068c3f085faf484ee3f5fdee8f2","0x4529a01c7a0410167c5740c487a8de60232617bf")},
  world:{id:480,slug:"worldchain",name:"World Chain",sym:"ETH",weth:OP,v4:four("0xb1860d529182ac3bc1f51fa2abd56662b7d13f33","0x51d394718bc09297262e368c1a481217fdeb71eb","0xc585e0f504613b5fbf874f21af14c65260fb41fa")},
  ink:{id:57073,slug:"ink",name:"Ink",sym:"ETH",weth:OP,v4:four(PM,VW,"0x1b35d13a2e2528f192637f14b05f0dc0e7deb566")},
  soneium:{id:1868,slug:"soneium",name:"Soneium",sym:"ETH",weth:OP,v4:four(PM,VW,"0x1b35d13a2e2528f192637f14b05f0dc0e7deb566")},
  zora:{id:7777777,slug:"zora",name:"Zora",sym:"ETH",weth:OP,v4:four("0x0575338e4c17006ae181b47900a84404247ca30f","0x385785af07d63b50d0a0ea57c4ff89d06adf7328","0xf66c7b99e2040f0d9b326b3b7c152e9663543d63")},
  mode:{id:34443,slug:"mode",name:"Mode",sym:"ETH",weth:OP},
  blast:{id:81457,slug:"blast",name:"Blast",sym:"ETH",weth:"4300000000000000000000000000000000000004"},
  linea:{id:59144,slug:"linea",name:"Linea",sym:"ETH",weth:low("0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f")},
  katana:{id:747474,slug:"katana",name:"Katana",sym:"ETH",weth:low("0xEE7D8BCFb72bC1880D0Cf19822eB0A2e6577aB62")},
  megaeth:{id:4326,slug:"megaeth",name:"MegaETH",sym:"ETH",weth:OP,v4:four("0xacb7e78fa05d562e0a5d3089ec896d57d057d38e","0x726f84e1dfb8d375a365e0808282f40d52d3e4e8","0x9ae0921e981aaa7308f176f8d4f9129b9247c89d")},
  robinhood:{id:4663,slug:"robinhood",name:"Robinhood Chain",sym:"ETH",v4:four("0x8366a39cc670b4001a1121b8f6a443a643e40951","0xf3334192d15450cdd385c8b70e03f9a6bd9e673b","0x58daec3116aae6d93017baaea7749052e8a04fa7")},
  bsc:{id:56,slug:"bsc",name:"BNB Chain",sym:"BNB",weth:low("0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c"),v4:four("0x28e2ea090877bf75740558f6bfb36a5ffee9e9df","0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4","0x7a4a5c919ae2541aed11041a1aeee68f1287f95b")},
  polygon:{id:137,slug:"polygon",name:"Polygon",sym:"POL",weth:low("0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270"),v4:four("0x67366782805870060151383f4bbff9dab53e5cd6","0x5ea1bd7974c8a611cbab0bdcafcb1d9cc9b3ba5a","0x1ec2ebf4f37e7363fdfe3551602425af0b3ceef9")},
  avax:{id:43114,slug:"avalanche",name:"Avalanche",sym:"AVAX",weth:low("0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7"),v4:four("0x06380c0e0912312b5150364b9dc4542ba0dbbc85","0xc3c9e198c735a4b97e3e683f391ccbdd60b69286","0xb74b1f14d2754acfcbbe1a221023a5cf50ab8acd")},
  sonic:{id:146,slug:"sonic",name:"Sonic",sym:"S",weth:low("0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38")},
  bera:{id:80094,slug:"berachain",name:"Berachain",sym:"BERA",weth:"6969696969696969696969696969696969696969"},
  hyper:{id:999,slug:"hyperevm",name:"HyperEVM",sym:"HYPE",weth:"5555555555555555555555555555555555555555",v4:four("0x12D4Fd9C5DeDd00ab8a0bCe2CF0167bbf94b6B1F","0x1656326235cb9E34Cb58CaDe53AE30789AB32A1A","0x0d7Ab5B3db668128Aff6F70C4eBC71D7d4DA9bf9")},
  monad:{id:143,slug:"monad",name:"Monad",sym:"MON",weth:low("0x3bd359C1119dA7Da1D913D1C4D2B7c461115433A"),v4:four("0x188d586ddcf52439676ca21a244753fa19f9ea8e","0x77395f3b2e73ae90843717371294fa97cc419d64","0x5b7ec4a94ff9bedb700fb82ab09d5846972f4016")},
  pulse:{id:369,slug:"pulsechain",name:"PulseChain",sym:"PLS",weth:low("0xA1077a294dDE1B09bB078844df40758a5D0f9a27")},
  gnosis:{id:100,slug:"gnosischain",name:"Gnosis",sym:"xDAI",weth:low("0xe91D153E0b41518A2Ce8Dd3D7944Fa863463a97d")},
  sei:{id:1329,slug:"seiv2",name:"Sei",sym:"SEI",weth:low("0xE30feDd158A2e3b13e9badaeABaFc5516e95e8C7")},
  plasma:{id:9745,slug:"plasma",name:"Plasma",sym:"XPL",weth:low("0x6100E367285b01F48D07953803A2d8dCA5D19873")},
  cronos:{id:25,slug:"cronos",name:"Cronos",sym:"CRO",weth:low("0x5C7F8A570d578ED84E63fdFA7b1eE72dEae1AE23")},
  ape:{id:33139,slug:"apechain",name:"ApeChain",sym:"APE",weth:low("0x48b62137EdfA95a428D35C09E44256a739F6B557")},
  xlayer:{id:196,slug:"xlayer",name:"X Layer",sym:"OKB",weth:low("0xe538905cf8410324e03A5A23C1c177a474D59b2b"),v4:four(PM,VW,"0xcf1eafc6928dc385a342e7c6491d371d2871458b")},
};
