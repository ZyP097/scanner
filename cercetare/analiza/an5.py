import sys,json,collections as C,statistics as st,bisect,datetime as dt
sys.path.insert(0,'/tmp/lich-an'); from load import load
D=load('/tmp/lich-an/run2.txt'); P=load('/tmp/lich-an/run3.txt'); R=json.load(open('/tmp/lich-an/res.json')); res=R['reserves']; rows=json.load(open('/tmp/lich-an/rows2.json')); rec=D['REC']['rec']; A=D['REC']['addrs']; AS=P['PRICE']['assets']; PX={int(k):v for k,v in P['PRICE']['px'].items()}; atok={(v['at'] or '').lower():k for k,v in res.items()}
ATLAS='0x8ad1ae9d97c79aa68a0a151e83ff3942f68f86c1'; Z='0x'+'0'*40; WETH='0x82af49447d8a07e3bd95bd0d56f35241523fbab1'; POOL='0x794a61358d6845594f94dc1db02a252b5b4814ad'
def price(b,a): a=atok.get(a,a); v=PX.get(b); return v[AS.index(a)]/1e8 if v and a in AS and v[AS.index(a)] else None
q=lambda v,p:sorted(v)[int(p*(len(v)-1))] if v else None
BIG={'12-03','12-04','12-05'}
bytx=C.defaultdict(list); [bytx[x['tx']].append(x) for x in rows]; kind=C.Counter()
for h,xs in bytx.items():
    x=xs[0]; b=x['b']; G=({y['l'] for y in xs}|({x['to'],x['fr']} if not x['atlas'] else set()))-{ATLAS,POOL}; fl=C.defaultdict(float); mv=0
    for l in rec[h][8]:
        if l[0]: continue
        t,f,to,v=A[l[1]],A[l[2]],A[l[3]],int(l[4]); u=atok.get(t,t); pr=price(b,u)
        if not pr: continue
        v=v/10**res[u]['dec']*pr
        if f in G and to not in G and not (to==Z and t==WETH): fl[u]-=v; mv+=v
        if to in G and f not in G and not (f==Z and t==WETH): fl[u]+=v
    pos=sum(v for v in fl.values() if v>0); neg=-sum(v for v in fl.values() if v<0); B=sum(y['bon'] for y in xs); D0=sum(y['deb'] for y in xs)
    k='inchis' if neg<=0.02*D0+0.01 and pos>0.02*B else 'stoc' if neg>0.5*D0 and pos>0.5*D0 else 'transferat'; 
    for y in xs: y['kind']=k; y['r3']=(pos-neg)*y['w']; kind[(k,y['atlas'])]+=1
print('tipuri',dict(kind))
for at in (True,False):
    for k in ('inchis','stoc','transferat'):
        s=[x for x in rows if x['kind']==k and x['atlas']==at]
        if s: B=sum(x['bon'] for x in s); print('atlas' if at else 'direct',k,len(s),'datorie',round(sum(x['deb'] for x in s)),'bonus',round(B),'realizat in tx',round(sum(x['r3'] for x in s)),f"{sum(x['r3'] for x in s)/B:.1%}",'mediana raport',f"{st.median(x['r3']/x['bon'] for x in s if x['bon']>0):.1%}",'costuri',round(sum(x['gas']+x['bid'] for x in s)),'net realizat',round(sum(x['r3']-x['gas']-x['bid'] for x in s)))
cl=[x for x in rows if x['kind']=='inchis']; print('inchise: net la pretul oracolului',round(sum(x['net'] for x in cl)),'net realizat',round(sum(x['r3']-x['gas']-x['bid'] for x in cl)),'| direct, >=8 blocuri',[(t,len(s),round(sum(x['bon'] for x in s)),round(sum(x['r3'] for x in s))) for t in (0,8,18) for s in [[x for x in cl if not x['atlas'] and x['D']>=t]]])
print('operatori inchisi (n, bonus, realizat, costuri)',[(o[:10],len(s),round(sum(x['bon'] for x in s)),round(sum(x['r3'] for x in s)),round(sum(x['gas']+x['bid'] for x in s))) for o,_ in C.Counter({o:sum(x['bon'] for x in cl if x['own']==o) for o in {x['own'] for x in cl}}).most_common(12) for s in [[x for x in cl if x['own']==o]]])
big=[x for x in rows if x['day'] in BIG]; cal=[x for x in rows if x['day'] not in BIG and x['day']!='12-29']; print('3-5 dec: net',round(sum(x['net'] for x in big)),'restul de 27 zile: n',len(cal),'datorie',round(sum(x['deb'] for x in cal)),'bonus',round(sum(x['bon'] for x in cal)),'licitatie',round(sum(x['bid'] for x in cal)),'gas',round(sum(x['gas'] for x in cal)),'net',round(sum(x['net'] for x in cal),1),'pozitive',round(sum(x['net'] for x in cal if x['net']>0),1),'operatori',len({x['own'] for x in cal}))
hh=C.defaultdict(lambda:[0,0.]); 
for x in big: k=dt.datetime.fromtimestamp(x['ts'],dt.timezone.utc).strftime('%m-%d %Hh'); hh[k][0]+=1; hh[k][1]+=x['net']
print('orele mari',[(k,v[0],round(v[1])) for k,v in sorted(hh.items(),key=lambda z:-z[1][1])[:8]],'pret ETH min/max 3-5 dec',round(min(x['pe'] for x in big)),round(max(x['pe'] for x in big)))
dr=[x for x in rows if not x['atlas']]; seen={}; 
for x in sorted(rows,key=lambda x:(x['b'],x['ix'],x['i'])): k=(x['u'],x['x']); x['first']=k not in seen; seen[k]=1
fs=[x for x in dr if x['first']]; print('directe, prima lichidare a pozitiei',len(fs),'mediana blocuri',q([x['D'] for x in fs],.5),'peste 500$:',sum(x['deb']>=500 for x in fs),q([x['D'] for x in fs if x['deb']>=500],.5),'p25',q([x['D'] for x in fs if x['deb']>=500],.25),'p75',q([x['D'] for x in fs if x['deb']>=500],.75),'p90',q([x['D'] for x in fs if x['deb']>=500],.9),'net >=8',round(sum(x['net'] for x in fs if x['D']>=8)),'net >=18',round(sum(x['net'] for x in fs if x['D']>=18)))
for t,s in (('acelasi bloc',[x for x in dr if x['D']==0]),('1-2 blocuri',[x for x in dr if 1<=x['D']<=2])): c=C.Counter(); [c.update({x['own']:x['net']}) for x in s]; print(t,len(s),'net',round(sum(c.values())),[(a[:10],round(v)) for a,v in c.most_common(6)])
sv=[x for x in dr if x['trg']=='alt']; print('fara licitatie SVR in blocul pragului',len(sv),'net',round(sum(x['net'] for x in sv)),'in 3-5 dec',round(sum(x['net'] for x in sv if x['day'] in BIG)),'D median',q([x['D'] for x in sv],.5),'D<=2',sum(x['D']<=2 for x in sv),round(sum(x['net'] for x in sv if x['D']<=2)))
print('cele mai mari 8',[(x['day'],x['l'][:10],x['cs'],x['ds'],round(x['deb']),round(x['net']),'D',x['D'],'A' if x['atlas'] else 'D','tip',round(x['tip'],2)) for x in sorted(rows,key=lambda x:-x['net'])[:8]])
for t in (8,18): po=C.Counter(); [po.update({x['own']:x['net']}) for x in dr if x['D']>=t]; v=list(po.values()); print('tarzii >=',t,'operatori',len(v),'net p25/med/p75/p90/max',[round(q(v,p),1) for p in (.25,.5,.75,.9,1)],'peste 1000$',sum(z>1000 for z in v),'top3 cota',f"{sum(sorted(v)[-3:])/sum(v):.0%}")
z=[x for x in dr if x['tip']<=0]; print('prioritate zero: net',round(sum(x['net'] for x in z)),'D<=4',sum(x['D']<=4 for x in z),round(sum(x['net'] for x in z if x['D']<=4)),[(a[:10],n) for a,n in C.Counter(x['own'] for x in z).most_common(4)])
po=C.Counter(); [po.update({x['own']:x['net']}) for x in rows]; v=list(po.values()); print('net pe operator, 100 operatori: p25/med/p75/p90/max',[round(q(v,p),1) for p in (.25,.5,.75,.9,1)],'>1000$',sum(z>1000 for z in v),'>10000$',sum(z>1e4 for z in v),'<=0',sum(z<=0 for z in v))
pe=sorted((x['b'],x['pe']) for x in rows); eth=lambda b:pe[min(len(pe)-1,bisect.bisect(pe,(b,0)))][1]; users={x['u'] for x in rows}; cid={}
for x in rows: cid[x['l']]=x['own']; cid[x['to']]=x['own']
cid.pop(ATLAS,None); own=set(cid.values()); T=C.defaultdict(lambda:[0,0.,set()]); no=C.Counter()
for o,ad in [(o,D['ATT']['addrs']) for o in D['ATT']['out']]+[(o,P['ATTB']['addrs']) for o in P['ATTB']['out']]:
    if o[11] or o[4]!=0: continue
    f,to=ad[o[2]],ad[o[3]]; c=o[5]*o[6]/1e18*eth(o[0]); w=to in cid or f in cid
    if not w and (f in users or (to==POOL and o[9]!='0x00a718a9')): no['ale utilizatorilor']+=1; continue
    g='castigatori' if w else 'altii, cu pozitia in calldata'; t=T[g]; t[0]+=1; t[1]+=c; t[2].add(cid.get(to,to)); 
    if not w: no[o[9]]+=1
print('esuate',{k:(v[0],round(v[1]),len(v[2])) for k,v in T.items()},no.most_common(8)); print('blocuri cautate',len(D['ATT']['info'])+len(P['ATTB']['heads']))
W=D['WHO']; e4=[x['fr'] for x in dr if x['own'].startswith('0x4210')]; print('0x4210 tx trimise',sum(W[a][1]-W[a][0] for a in set(e4)),'lichidari',len(e4),'| toate EOA directe',sum(W[a][1]-W[a][0] for a in {x['fr'] for x in dr}),'EOA noi (nonce 0 la inceput)',sum(W[a][0]==0 for a in {x['fr'] for x in dr}),'din',len({x['fr'] for x in dr}))
print('blocuri/s in intervalul mare',[round((max(x['b'] for x in big if x['day']==d)-min(x['b'] for x in big if x['day']==d))/(max(x['ts'] for x in big if x['day']==d)-min(x['ts'] for x in big if x['day']==d)),3) for d in sorted(BIG)])
