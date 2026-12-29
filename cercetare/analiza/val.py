import sys,json,collections as C,datetime as dt,statistics as st
sys.path.insert(0,'/tmp/lich-an'); from load import load
D=load('/tmp/lich-an/run2.txt'); P=load('/tmp/lich-an/run3.txt'); R=json.load(open('/tmp/lich-an/res.json')); ev=json.load(open('/tmp/lich-an/ev.json'))['ev']; res=R['reserves']
rec=D['REC']['rec']; A=D['REC']['addrs']; T=D['REC']['topics']; AS=P['PRICE']['assets']; PX={int(k):v for k,v in P['PRICE']['px'].items()}; H={int(k):v for k,v in D['HEAD'].items()}
HF={(h[0],h[1]):h for h in D['HF']}; tre=R['TREASURY'].lower(); atok={(v['at'] or '').lower():k for k,v in res.items()}
ATLAS='0x8ad1ae9d97c79aa68a0a151e83ff3942f68f86c1'; Z='0x'+'0'*40; WETH='0x82af49447d8a07e3bd95bd0d56f35241523fbab1'; SOL=T.index('0x94e79da376f3bc5202c947c2466a329832d3e9af2f4e094a18c160868453273c'); MET=T.index('0x1c8af9222013876e762969f616bf76d9bd3a356e39ce598256dd515b6cb7f82b')
def price(b,a):
    a=atok.get(a,a); v=PX.get(b); return v[AS.index(a)]/1e8 if v and a in AS and v[AS.index(a)] else None
W=lambda d,i:int(d[2+64*i:66+64*i] or '0',16)
par={}
def find(a):
    while par.setdefault(a,a)!=a: par[a]=par[par[a]]; a=par[a]
    return a
def join(a,b): par[find(a)]=find(b)
per=C.Counter(e['tx'] for e in ev); deb=C.Counter(); rows=[]
for e in ev: deb[e['tx']]+=int(e['dv'])/10**res[e['d']]['dec']*(price(e['b'],e['d']) or 0)
for e in ev:
    c,d=res[e['c']],res[e['d']]; x=dict(e); r=rec[e['tx']]; b=e['b']; pc,pd,pe=price(b,e['c']),price(b,e['d']),price(b,WETH); h=H[b]; logs=r[8]
    x.update(cs=c['s'],ds=d['s'],n=per[e['tx']],ts=h[0],bf=h[1],day=dt.datetime.fromtimestamp(h[0],dt.timezone.utc).strftime('%m-%d'),pe=pe,pc=pc,fr=A[r[0]],to=A[r[1]],g=r[2],gp=r[4],ix=r[5],ty=r[6])
    x['col']=int(e['cv'])/10**c['dec']*pc; x['deb']=int(e['dv'])/10**d['dec']*pd; x['bon']=x['col']-x['deb']; w=x['deb']/deb[e['tx']] if deb[e['tx']] else 1/x['n'] # costurile tranzactiei se impart dupa datoria platita
    at=(c['at'] or '').lower(); x['fee']=sum(int(l[4]) for l in logs if l[0]==0 and A[l[1]]==at and A[l[2]]==e['u'] and A[l[3]]==tre)/10**c['dec']*pc
    sol=[l for l in logs if l[0]==4 and l[1]==SOL and A[l[2]]==ATLAS]; met=[l for l in logs if l[0]==4 and l[1]==MET and A[l[2]]==ATLAS]; x['atlas']=bool(met); G={e['l'],x['to']}-{ATLAS}
    gas=r[2]*r[4]/1e18*pe; tip=max(0,r[4]-h[1])*r[2]/1e18*pe; x['bid']=0; x['tipg']=max(0,r[4]-h[1])/1e9; x['fails']=0
    if met:
        win=[l for l in sol if W(l[4],3)==1]; x['fails']=len(sol)-len(win); x['bidtok']=[hex(W(l[4],0)) for l in win]; x['bid']=sum(W(l[4],1) for l in win)/1e18*pe*w; gas=sum(W(l[4],1)+W(l[4],2) for l in met)/1e18*pe; x['rgas']=r[2]*r[4]/1e18*pe
        G={e['l']}; 
        for l in win: G|={A[l[3][0]]}; x['sf']=A[l[3][1]]; join(e['l'],A[l[3][0]]); join(e['l'],A[l[3][1]])
        tip=0
    else: G.add(x['fr']); join(e['l'],x['fr']); join(e['l'],x['to'])
    x['gas'],x['tip'],x['w']=gas*w,tip*w,w; fl=C.defaultdict(int)
    for l in logs:
        if l[0]: continue
        t,f,to,v=A[l[1]],A[l[2]],A[l[3]],int(l[4])
        if f in G and to not in G and not (to==Z and t==WETH): fl[t]-=v
        if to in G and f not in G and not (f==Z and t==WETH): fl[t]+=v
    real=unk=0
    for t,v in fl.items():
        u=atok.get(t,t); pr=price(b,u)
        if pr: real+=v/10**res[u]['dec']*pr
        elif v: unk+=1
    x['real'],x['unk']=real*w,unk; k=HF[(e['u'],b)]; x['x'],x['uc'],x['ud'],x['h0']=k[2],k[3],k[4],k[5]; x['net']=x['bon']-x['gas']-x['bid']; rows.append(x)
for x in rows: x['own']=find(x['l'])
nm=C.defaultdict(C.Counter)
for x in rows: nm[x['own']][x['l']]+=1
for x in rows: x['own']=nm[x['own']].most_common(1)[0][0]
json.dump(rows,open('/tmp/lich-an/rows.json','w'))
for t,s in (('toate',rows),('atlas',[x for x in rows if x['atlas']]),('direct',[x for x in rows if not x['atlas']])):
    k=lambda f:round(sum(x[f] for x in s)); print(t,len(s),'tx',len({x['tx'] for x in s}),'datorie',k('deb'),'garantie',k('col'),'bonus',k('bon'),'taxa protocol',k('fee'),'gas',k('gas'),'prioritate',k('tip'),'licitatie',k('bid'),'net oracol',k('net'),'| miscari reale in tx',k('real'),'net real',round(sum(x['real']-x['gas']-x['bid'] for x in s)),'jetoane necunoscute',sum(x['unk']>0 for x in s),'bonus<0',sum(x['bon']<0 for x in s))
a=[x for x in rows if x['atlas']]; q=lambda v,p:sorted(v)[int(p*(len(v)-1))]
tx={}; 
for x in a: t=tx.setdefault(x['tx'],C.Counter()); t['bon']+=x['bon']; t['bid']+=x['bid']; t['real']+=x['real']; t['gas']+=x['gas']; t['rgas']=x['rgas']; t['fails']=x['fails']
sh=[t['bid']/t['bon'] for t in tx.values() if t['bon']>0]; print('ATLAS tx',len(tx),'cota licitatiei din bonus: mediana',f'{st.median(sh):.1%}','p25',f'{q(sh,.25):.1%}','p75',f'{q(sh,.75):.1%}','ponderata',f"{sum(t['bid'] for t in tx.values())/sum(t['bon'] for t in tx.values()):.1%}",'jeton oferta',C.Counter(str(x['bidtok']) for x in a).most_common(3),'solutii esuate in aceleasi tx',sum(t['fails'] for t in tx.values()),'gas chitanta',round(sum(t['rgas'] for t in tx.values())))
print('ATLAS castigatori',C.Counter(x['own'] for x in a).most_common(8)); s=C.Counter()
for r in D['ATL']['rows']:
    if r[2]=='94e79da3': s['operatii']+=1; s['reusite']+=r[4][3]=='1'; s['executate']+=r[4][2]=='1'
    if r[2]=='1c8af922': s['licitatii']+=1; s['licitatii reusite']+=r[4][0]=='1'
print('ATLAS toate protocoalele, 30 zile',dict(s))
print('grupuri operator',len({x['own'] for x in rows}),'dintre',len({x['l'] for x in rows}),'contracte'); o=C.defaultdict(lambda:[0,0.,0.,0.,0.,0])
for x in rows: v=o[x['own']]; v[0]+=1; v[1]+=x['bon']; v[2]+=x['real']; v[3]+=x['gas']+x['bid']; v[4]+=x['net']; v[5]+=x['unk']>0
print('operator: n, bonus oracol, miscari reale, gas+licitatie, net oracol, tx cu jeton necunoscut')
for k,v in sorted(o.items(),key=lambda z:-z[1][4])[:22]: print(k,v[0],*[round(z) for z in v[1:5]],v[5])
v=[z[4] for z in o.values()]; print('net pe operator in 30 zile: mediana',round(st.median(v),2),'peste 1000:',sum(z>1000 for z in v),'100-1000:',sum(100<z<=1000 for z in v),'sub 100:',sum(0<=z<=100 for z in v),'negativ:',sum(z<0 for z in v))
print('preturi lipsa',sum(any(y is None for y in PX[x['b']]) for x in rows),'control taxa protocol / (bonus brut)',round(sum(x['fee'] for x in rows)/sum(x['fee']+x['bon'] for x in rows),4))
