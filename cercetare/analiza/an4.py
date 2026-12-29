import sys,json,collections as C,statistics as st,datetime as dt
sys.path.insert(0,'/tmp/lich-an'); from load import load
D=load('/tmp/lich-an/run2.txt'); P=load('/tmp/lich-an/run3.txt'); R=json.load(open('/tmp/lich-an/res.json')); res=R['reserves']; rows=json.load(open('/tmp/lich-an/rows.json')); H={int(k):v for k,v in D['HEAD'].items()}
rec=D['REC']['rec']; A=D['REC']['addrs']; AS=P['PRICE']['assets']; PX={int(k):v for k,v in P['PRICE']['px'].items()}; atok={(v['at'] or '').lower():k for k,v in res.items()}; tre=R['TREASURY'].lower(); ATLAS='0x8ad1ae9d97c79aa68a0a151e83ff3942f68f86c1'; Z='0x'+'0'*40; WETH='0x82af49447d8a07e3bd95bd0d56f35241523fbab1'; POOL='0x794a61358d6845594f94dc1db02a252b5b4814ad'
def price(b,a): a=atok.get(a,a); v=PX.get(b); return v[AS.index(a)]/1e8 if v and a in AS and v[AS.index(a)] else None
q=lambda v,p:sorted(v)[int(p*(len(v)-1))] if v else None
# castig realizat in tranzactie: grupul lichidatorului plus adresele care doar primesc (portofelul de profit)
bytx=C.defaultdict(list)
for x in rows: bytx[x['tx']].append(x)
for h,xs in bytx.items():
    x=xs[0]; b=x['b']; G={y['l'] for y in xs}|({x['to'],x['fr']} if not x['atlas'] else set()); G-={ATLAS,POOL}; us={y['u'] for y in xs}; inn=C.defaultdict(float); out=C.defaultdict(float); usd=C.defaultdict(float)
    for l in rec[h][8]:
        if l[0]: continue
        t,f,to,v=A[l[1]],A[l[2]],A[l[3]],int(l[4]); u=atok.get(t,t); pr=price(b,u)
        if not pr: continue
        v=v/10**res[u]['dec']*pr
        if to==Z and t==WETH: usd[f]+=0; continue
        if f==Z and t==WETH: continue
        out[f]+=v; inn[to]+=v
    ben={a for a in inn if out.get(a,0)==0 and a not in atok and a not in (tre,Z,POOL,ATLAS) and a not in us and a not in G}; r2=sum(inn[a]-out.get(a,0) for a in G|ben)
    for y in xs: y['real2']=r2*y['w']
print('== REALIZAT IN TX (cu portofelele de profit) fata de bonusul la pretul oracolului')
for nm,s in (('toate',rows),('atlas',[x for x in rows if x['atlas']]),('direct',[x for x in rows if not x['atlas']])):
    g=[x for x in s if -0.5*x['bon']<=x['real2']<=1.5*x['bon']]; print(nm,'bonus',round(sum(x['bon'] for x in s)),'realizat',round(sum(x['real2'] for x in s)),'| cazuri coerente',len(g),'bonus',round(sum(x['bon'] for x in g)),'realizat',round(sum(x['real2'] for x in g)),'raport',f"{sum(x['real2'] for x in g)/sum(x['bon'] for x in g):.1%}",'net realizat',round(sum(x['real2']-x['gas']-x['bid'] for x in g)))
o=C.defaultdict(lambda:[0,0.,0.])
for x in rows: v=o[x['own']]; v[0]+=1; v[1]+=x['bon']; v[2]+=x['real2']
print('operator bonus/realizat',[(k[:10],v[0],round(v[1]),round(v[2])) for k,v in sorted(o.items(),key=lambda z:-z[1][1])[:16]])
days=[(dt.date(2026,11,29)+dt.timedelta(i)).strftime('%m-%d') for i in range(30)]; own=C.Counter(); 
for x in rows: own[x['own']]+=x['net']
top3=[k for k,_ in own.most_common(3)]; day={d:C.Counter() for d in days+['12-29']}
for x in rows: d=day[x['day']]; d['n']+=1; [d.__setitem__(k,d[k]+x[k]) for k in ('deb','bon','gas','tip','bid','net')]; d['out']+=x['net']*(x['own'] not in top3); d['at']+=x['atlas']
print('== PE ZI: zi n atlas datorie bonus gas prioritate licitatie net net_in_afara_top3'); 
for d in days+['12-29']: print(d,*[round(day[d][k],1) for k in ('n','at','deb','bon','gas','tip','bid','net','out')])
N=[day[d]['net'] for d in days]; O=[day[d]['out'] for d in days]; print('30 zile intregi: net',round(sum(N)),'mediana',round(st.median(N),2),'max',round(max(N)),days[N.index(max(N))],'| afara top3',round(sum(O)),f'{sum(O)/sum(N):.1%}','mediana',round(st.median(O),2),'max',round(max(O)),'| zile <1$',sum(n<1 for n in N),'<10$',sum(n<10 for n in N),'<100$',sum(n<100 for n in N),'zile fara lichidari',sum(day[d]['n']==0 for d in days),'fara cele 4 zile mari',round(sum(sorted(N)[:26])))
cnt=C.Counter(x['own'] for x in rows); val=C.Counter(); [val.update({x['own']:x['deb']}) for x in rows]
for nm,c in (('numar',cnt),('valoare',val),('net',own)): s=sum(c.values()); m=c.most_common(10); print('cota dupa',nm,*[f'top{k} {sum(v for _,v in m[:k])/s:.1%}' for k in (1,3,5,10)],[(a[:10],round(v)) for a,v in m[:3]])
B=[('<50',0,50),('50-500',50,500),('>500',500,1e18)]
print('== MARIMI')
for nm,a,b in B:
    s=[x for x in rows if a<=x['deb']<b]; c=C.Counter(x['own'] for x in s); g=[x['net'] for x in s]; print(nm,len(s),f'{len(s)/len(rows):.1%}','datorie',round(sum(x['deb'] for x in s)),'bonus med',round(st.median(x['bon'] for x in s),4),'gas med',round(st.median(x['gas'] for x in s),4),'net tot',round(sum(g)),'med',round(st.median(g),4),'negativ',sum(v<0 for v in g),'operatori',len(c),[(o[:10],n) for o,n in c.most_common(4)],f'top3 {sum(n for _,n in c.most_common(3))/len(s):.0%}','atlas',sum(x['atlas'] for x in s),'sub 1$ datorie',sum(x['deb']<1 for x in s))
AB={r[0] for r in D['ATL']['rows'] if r[2]=='1c8af922'}; 
for x in rows: x['D']=x['b']-x['x'] if x['x']>0 else 10**8; x['trg']='veche' if x['x']<=0 else 'svr' if x['x'] in AB else 'alt'
dr=[x for x in rows if not x['atlas']]; BK=[(0,0),(1,1),(2,2),(3,4),(5,8),(9,20),(21,106),(107,1000),(1001,20000),(20001,10**9)]
print('== VITEZA directe: blocuri dupa prag: numar, net'); 
for nm,s in (('toate',dr),('>500',[x for x in dr if x['deb']>=500]),('50-500',[x for x in dr if 50<=x['deb']<500]),('<50',[x for x in dr if x['deb']<50])): print(nm,len(s),'mediana',q([x['D'] for x in s],.5),'mediana ponderata cu bonusul',next((d for d,c in (lambda z:[(z[i][0],sum(w for _,w in z[:i+1])) for i in range(len(z))])(sorted((x['D'],x['bon']) for x in s)) if c>=sum(x['bon'] for x in s)/2),None) if len(s)<4600 else '',' '.join(f"{a}-{b if b<10**9 else ''}:{sum(a<=x['D']<=b for x in s)}/{sum(x['net'] for x in s if a<=x['D']<=b):.0f}$" for a,b in BK))
print('declansate de o licitatie SVR',sum(x['trg']=='svr' for x in dr),'net',round(sum(x['net'] for x in dr if x['trg']=='svr')))
print('== LASATE DESCHISE: cel putin N blocuri: numar, operatori, net, mediana/zi, max/zi, net pe operator median, cu datorie>=50')
for t in (4,8,18,36,106,1000,12000):
    s=[x for x in dr if x['D']>=t and x['net']>0]; pz=C.Counter(); po=C.Counter(); [ (pz.update({x['day']:x['net']}),po.update({x['own']:x['net']})) for x in s]; v=[pz.get(d,0) for d in days]; print(t,f'{t*.2823:.0f}s',len(s),len(po),round(sum(x['net'] for x in s)),round(st.median(v),2),round(max(v)),round(st.median(po.values()),2),sum(x['deb']>=50 for x in s),'in afara celor 4 zile mari',round(sum(v)-sum(sorted(v)[-4:])))
print('== PRIORITATE directe'); 
for nm,s in (('toate',dr),*[(n,[x for x in dr if a<=x['deb']<b]) for n,a,b in B],('D<=4',[x for x in dr if x['D']<=4]),('D>4',[x for x in dr if x['D']>4])):
    r=[x['tip']/x['bon'] for x in s if x['bon']>0]; print(nm,len(s),'total$',round(sum(x['tip'] for x in s),1),'med$',round(st.median(x['tip'] for x in s),5),'p90$',round(q([x['tip'] for x in s],.9),3),'max$',round(max(x['tip'] for x in s),1),'cota: med',f'{st.median(r):.3%}','p90',f'{q(r,.9):.1%}','ponderata',f"{sum(x['tip'] for x in s)/sum(x['bon'] for x in s):.2%}",'zero',sum(x['tip']<=0 for x in s),'gwei med',round(st.median(x['tipg'] for x in s),4),'p90',round(q([x['tipg'] for x in s],.9),2))
z=[x for x in dr if x['tip']<=0]; print('castigate cu prioritate zero',len(z),'net',round(sum(x['net'] for x in z)),'operatori',len({x['own'] for x in z}),'D median',q([x['D'] for x in z],.5))
pe=sorted((x['b'],x['pe']) for x in rows); import bisect
def eth(b): i=min(len(pe)-1,bisect.bisect(pe,(b,0))); return pe[i][1]
E=[(o,D['ATT']['addrs']) for o in D['ATT']['out']]+[(o,P['ATTB']['addrs']) for o in P['ATTB']['out']]; cid={}
for x in rows: cid[x['l']]=x['own']; cid[x['to']]=x['own']
cid.pop(ATLAS,None); f=C.defaultdict(lambda:[0,0.,0,0.]); tot=C.Counter(); perx=C.defaultdict(set)
for o,ad in E:
    if o[11]: continue
    c=o[5]*o[6]/1e18*eth(o[0]); to=ad[o[3]]; k=cid.get(to,to); v=f[k]; i=0 if o[4]==0 else 2; v[i]+=1; v[i+1]+=c; tot[('esuat' if o[4]==0 else 'fara efect','n')]+=1; tot[('esuat' if o[4]==0 else 'fara efect','usd')]+=c; tot[('pozitia lichidata in calldata','n')]+=o[7]
print('== INCERCARI ESUATE',{str(k):round(v) for k,v in tot.items()},'contracte',len(f),'fara nicio lichidare castigata',sum(k not in own for k in f),'cost esuate mediana$',round(st.median(o[5]*o[6]/1e18*eth(o[0]) for o,_ in E if o[4]==0),5))
print('operator: esuate, cost$, fara efect, cost$, castigate, net'); 
for k,v in sorted(f.items(),key=lambda z:-(z[1][1]+z[1][3]))[:12]: print(k[:12],v[0],round(v[1]),v[2],round(v[3]),cnt.get(k,0),round(own.get(k,0)))
dj=json.load(open('/tmp/lich-an/days.json')); L=D['LONG']; lv={}
for d,b in dj.items(): lv[d]=sum(int(v)/10**res[a]['dec']*(price(b,a) or 0) for a,v in L[d][1].items())
tq=[v for d,v in lv.items()]; print('== INAINTE 7 iul - 28 nov: zile 145, cu evenimente',len(lv),'lichidari',sum(L[d][0] for d in L),'datorie aprox',round(sum(tq)),'zile peste 100k',sum(v>1e5 for v in tq),'peste 1M',sum(v>1e6 for v in tq),'cele mai mari',[(d,L[d][0],round(v)) for d,v in sorted(lv.items(),key=lambda z:-z[1])[:6]],'mediana/zi',round(st.median(tq+[0]*(145-len(tq)))))
json.dump(rows,open('/tmp/lich-an/rows2.json','w'))
