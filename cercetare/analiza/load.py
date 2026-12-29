import re,sys,json,gzip,base64
def load(path):
    parts={}
    for line in open(path,encoding='utf-8',errors='replace'):
        m=re.search(r'@@([A-Z0-9]+) (\d+)/(\d+) (\S+)',line)
        if m: parts.setdefault(m[1],{})[int(m[2])]=(int(m[3]),m[4])
    out={}
    for k,v in parts.items():
        n=next(iter(v.values()))[0]
        if len(v)!=n: print('LIPSESC randuri',k,len(v),n); continue
        out[k]=json.loads(gzip.decompress(base64.b64decode(''.join(v[i][1] for i in range(n)))))
    return out
