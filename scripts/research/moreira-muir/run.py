"""Moreira–Muir Mkt lane, Python standard library only."""
import csv, io, re, statistics as st, sys, zipfile, hashlib, math
from collections import defaultdict
from pathlib import Path
TR=('192701','201512')
TE=('201801','202512')
def load(p):
    with zipfile.ZipFile(p) as z:
        text=z.read(z.namelist()[0]).decode('utf-8-sig')
    rows=defaultdict(list)
    last=''
    for row in csv.reader(io.StringIO(text)):
        if not row or not re.fullmatch(r'\d{8}',row[0].strip()): continue
        d=row[0].strip()
        m,rf=map(lambda x:float(x)/100,(row[1],row[4]))
        if d<=last or not all(math.isfinite(x) and abs(x)<.9 for x in (m,rf)): raise ValueError(d)
        rows[d[:6]].append((m,rf));last=d
    for (a,b) in zip(rows,list(rows)[1:]):
        if int(b[:4])*12+int(b[4:])-int(a[:4])*12-int(a[4:])!=1: raise ValueError(f'gap {a}/{b}')
    return rows
def aggregate(bars):
    cash=math.prod(1+rf for _,rf in bars)
    market=math.prod(1+m+rf for m,rf in bars)
    return market-cash,cash-1
def series(rows):
    months=list(rows)
    return [(b,rows[b],st.variance([m for m,_ in rows[a]]),*aggregate(rows[b])) for a,b in zip(months,months[1:]) if len(rows[a])>=10]
def select(data,bounds):
    return [r for r in data if bounds[0]<=r[0]<=bounds[1]]
def fit(train):
    c=st.stdev([m for _,_,_,m,_ in train])/st.stdev([m/v for _,_,v,m,_ in train])
    exposure=st.mean(min(1,c/v) for _,_,v,_,_ in train)
    return c,exposure
def replay(data,target,fee):
    w=0.;out=[];turnover=0.
    for i,(_,bars,v,_,_) in enumerate(data):
        nav,rfnav=1.,1.
        for j,(m,rf) in enumerate(bars):
            if j==1:
                wanted=target(v); change=abs(wanted-w); turnover+=change
                nav*=1-fee*change
                w=wanted
            equity,wcash=w*(1+m+rf),(1-w)*(1+rf)
            growth=equity+wcash;nav*=growth;rfnav*=1+rf;w=equity/growth
        if i==len(data)-1:
            turnover+=w;nav*=1-fee*w
        out.append((nav-1,rfnav-1))
    return out,turnover
def metrics(data):
    nav=peak=1.;dd=0
    for ret,_ in data:
        nav*=1+ret;peak=max(peak,nav);dd=max(dd,1-nav/peak)
    x=[a-b for a,b in data]
    sd=st.stdev(x);sharp=st.mean(x)/sd*math.sqrt(12) if sd>1e-14 else None
    return (nav**(12/len(data))-1,sharp,dd)
def show(label,returns,turn=None):
    c,s,d=metrics(returns)
    print(f'{label:23} CAGR={c:8.2%} Sharpe={s if s is not None else "n/a"!s:>19} maxDD={d:7.2%} turn={turn if turn is not None else "n/a"}')
import random
def paired_ci(a,b,block=6,draws=5000):
    d=[x-y for (x,_),(y,_) in zip(a,b,strict=True)]
    rng=random.Random(22208); n=len(d); boot=[]
    for _ in range(draws):
        sample=[]
        while len(sample)<n:
            k=rng.randrange(n);sample.extend(d[(k+j)%n] for j in range(block))
        boot.append(12*st.mean(sample[:n]))
    boot.sort()
    return tuple(round(x*100,4) for x in (12*st.mean(d),boot[int(.025*draws)],boot[int(.975*draws)]))
def main(p):
    rows=load(p)
    data=series(rows);tr,te=select(data,TR),select(data,TE)
    assert len(tr)==89*12 and len(te)==8*12
    c,x=fit(tr)
    print(f'ZIP_SHA256={hashlib.sha256(Path(p).read_bytes()).hexdigest()} dataset={min(rows)}..{max(rows)} train={len(tr)} test={len(te)} c={c:.12g} training_mean_target={x:.9f}')
    for label,window in [('TRAIN',tr),('POST_PUBLICATION',te)]:
        print(label)
        show('Article-style gross',[(rf+c/v*m,rf) for _,_,v,m,rf in window])
        show('Unmanaged gross',[(rf+m,rf) for _,_,_,m,rf in window])
        print('Article weight range',min(c/v for _,_,v,_,_ in window),max(c/v for _,_,v,_,_ in window),
              'capped mean target',st.mean(min(1,c/v) for _,_,v,_,_ in window))
        for bp in (0,10,30,50):
            for name,target in [('Capped timing',lambda v:min(1,c/v)),('Frozen matched',lambda v:x),('Buy and hold',lambda v:1),('Cash',lambda v:0)]:
                show(f'{name} {bp}bp',*replay(window,target,bp/10000))
    # Retrospective comparator only: its exposure is learned from the evaluation period.
    ex=st.mean(min(1,c/v) for _,_,v,_,_ in te)
    timed,_=replay(te,lambda v:min(1,c/v),.003)
    oracle,turn=replay(te,lambda v:ex,.003)
    frozen,_=replay(te,lambda v:x,.003)
    show('OOS matched DIAG 30bp',oracle,turn)
    print('Paired NAV-return difference annualized pp, 95% block CI vs train-matched',paired_ci(timed,frozen))
    print('Paired NAV-return difference annualized pp, 95% block CI vs OOS-matched DIAG',paired_ci(timed,oracle))
if __name__=='__main__':main(sys.argv[1])
