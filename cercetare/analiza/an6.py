import sys,json,collections as C,statistics as st
sys.path.insert(0,'/tmp/lich-an'); from load import load
D=load('/tmp/lich-an/run2.txt'); R=json.load(open('/tmp/lich-an/res.json'))['reserves']; rows=json.load(open('/tmp/lich-an/rows2.json')); L=D['LONG']
exec(open('/tmp/lich-an/an5.py').read().split("print('tipuri'")[0].split("BIG=")[1].join(["BIG=",""]) if False else "")
import re
src=open('/tmp/lich-an/an5.py').read(); pre=src[:src.index("print('tipuri'")]; exec(pre)
rows=[x for xs in bytx.values() for x in xs]
c=[x for x in rows if x['kind']=='inchis']; d=[x for x in c if not x['atlas'] and not x['own'].startswith('0xf000042d')]; f=sum(x['r3'] for x in d)/sum(x['bon'] for x in d); print('direct inchise fara 0xf000:',len(d),'bonus',round(sum(x['bon'] for x in d)),'realizat',round(sum(x['r3'] for x in d)),f'{f:.4f}')
fa=sum(x['r3'] for x in c if x['atlas'])/sum(x['bon'] for x in c if x['atlas'])
adj=lambda x:(x['r3'] if x['kind']=='inchis' and x['atlas'] else x['bon']*(fa if x['atlas'] else f))-x['gas']-x['bid']
own=C.Counter(); [own.update({x['own']:x['net']}) for x in rows]; t3={o for o,_ in own.most_common(3)}
pd=C.defaultdict(float); po=C.defaultdict(float); oa=C.Counter()
for x in rows: a=adj(x); pd[x['day']]+=a; po[x['day']]+=a*(x['own'] not in t3); oa[x['own']]+=a
import datetime as dt
days=[(dt.date(2026,11,29)+dt.timedelta(i)).strftime('%m-%d') for i in range(30)]; v=[pd.get(k,0) for k in days]; o=[po.get(k,0) for k in days]
print('dupa schimb: total',round(sum(v)),'mediana',round(st.median(v),2),'zile mari',{k:round(pd[k]) for k in BIG},'atlas',round(sum(adj(x) for x in rows if x['atlas'])),'direct',round(sum(adj(x) for x in rows if not x['atlas'])),'afara top3',round(sum(o)),'mediana',round(st.median(o),2)); s=sum(oa.values()); print('top dupa schimb',[(k[:10],round(z),f'{z/s:.1%}') for k,z in oa.most_common(5)],'negativi',sum(z<0 for z in oa.values()))
for k in sorted(BIG): s=[x for x in rows if x['day']==k]; print(k,'atlas bonus',round(sum(x['bon'] for x in s if x['atlas'])),'direct bonus',round(sum(x['bon'] for x in s if not x['atlas'])),'operatori',len({x['own'] for x in s}))
mt=C.defaultdict(list); [mt[r[0]].append(r[1]) for r in D['ATL']['rows'] if r[2]=='1c8af922']; s=[x for x in rows if not x['atlas'] and x['D']==0]; print('acelasi bloc: dupa licitatie',sum(any(i<x['ix'] for i in mt.get(x['b'],[])) for x in s),'fara licitatie in bloc',sum(x['b'] not in mt for x in s),'din',len(s))
n=sum(L[k][0] for k in L if k>='2026-09-23'); print('23 sep - 28 nov lichidari',n,'zile cu >=100',sum(L[k][0]>=100 for k in L))
late=[x for x in rows if not x['atlas'] and x['D']>=18]; print('tarzii >=18 dupa schimb',round(sum(adj(x) for x in late)),'>=8',round(sum(adj(x) for x in rows if not x['atlas'] and x['D']>=8)),'in 3-5 dec',f"{sum(adj(x) for x in late if x['day'] in BIG)/sum(adj(x) for x in late):.4f}")
cal=[x for x in rows if x['day'] in days and x['day'] not in BIG]; print('27 zile calme dupa schimb',round(sum(adj(x) for x in cal),1),'cea mai buna',max((round(pd.get(k,0),1),k) for k in days if k not in BIG),'>=8 blocuri directe net',round(sum(x['net'] for x in cal if not x['atlas'] and x['D']>=8 and x['net']>0),2),'numar',sum(not x['atlas'] and x['D']>=8 and x['net']>0 for x in cal))
sb=[x for x in rows if x['atlas']]; print('oferta/bonus pe zile mari',f"{sum(x['bid'] for x in sb if x['day'] in BIG)/sum(x['bon'] for x in sb if x['day'] in BIG):.1%}",'zile calme',f"{sum(x['bid'] for x in sb if x['day'] not in BIG)/sum(x['bon'] for x in sb if x['day'] not in BIG):.1%}")
