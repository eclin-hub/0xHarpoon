"""Private Faber monthly ETF adaptation; no broker or order interface."""
from pathlib import Path
import hashlib, json, statistics, math, sys
from datetime import date
import argparse
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--archive',type=Path,required=True,help='Authorized pre-2026 daily USD ETF JSON, with 2009–10 warmup')
parser.add_argument('--evaluation',type=Path,required=True,help='Authorized daily USD ETF JSON 2026 Jan–Nov only')
args=parser.parse_args()
A=['SPY','EFA','IEF','GLD','DBC']
def load_bytes(path):
    with path.open('rb') as f:
        blob=f.read(24_000_001)
    if len(blob)>24_000_000: raise ValueError('Input exceeds 24 MB')
    return blob
old,new=load_bytes(args.archive),load_bytes(args.evaluation)
u,v=json.loads(old),json.loads(new)
from datetime import datetime, timezone
for symbol in A:
    for panel,lo,hi in [(u,'2009-01-01','2026-01-01'),(v,'2026-01-01','2026-12-01')]:
        rows=panel[symbol]
        if not isinstance(rows,list) or not rows: raise ValueError('Empty ETF panel')
        last=None
        for row in rows:
            d=row['date']
            actual=date.fromisoformat(d)
            if actual.isoformat()!=d or not lo<=d<hi or actual.weekday()>4 or last is not None and d<=last:
                raise ValueError('Invalid or overlapping calendar input '+symbol)
            day=int(datetime.fromisoformat(d).replace(tzinfo=timezone.utc).timestamp()*1000)
            a,b=row['openTime'],row['time']
            if type(a) is not int or type(b) is not int or not day<=a<b<day+86400000:
                raise ValueError('Invalid decision/open clock '+symbol)
            nums=[row[k] for k in ('open','close','dividend')]
            if any(type(x) not in (int,float) or not math.isfinite(x) for x in nums) or min(nums[:2])<=0 or nums[2]<0:
                raise ValueError('Invalid price or distribution '+symbol)
            last=d
R={s:u[s]+v[s] for s in A}
D=[r['date'] for r in R[A[0]]]
assert D[-1]=='2026-11-30' and D==sorted(set(D))
assert all([z['date'] for z in R[s]]==D for s in A)
W={}
for s in A:
    a=R[s];x=[1.]
    for p,r in zip(a,a[1:]):
        assert p['time']<r['openTime']<r['time'] and r['dividend']>=0
        x.append(x[-1]*(r['close']+r['dividend'])/p['close'])
    W[s]=x
boundary=[i for i in range(1,len(D)) if D[i][:7]!=D[i-1][:7]]
signal={}
last=[0]*len(A)
for k,i in enumerate(boundary):
    if k<9:continue
    ends=[j-1 for j in boundary[k-9:k+1]]
    assert len(ends)==10 and ends[-1]==i-1
    for z,s in enumerate(A):
        x=W[s][i-1]; avg=statistics.mean(W[s][j] for j in ends)
        if x!=avg:last[z]=int(x>avg)
    signal[i]=last[:]
def run(lo,hi,bps,mode,cap=1.):
    idx=[i for i,d in enumerate(D) if lo<=d<hi]
    assert idx[0] in signal
    n=5;c=1000.;shares=[0.]*n;receivables=paid=0.;trade=0
    nav=[1000.];exposure=[]
    for i in idx:
        bars=[R[s][i] for s in A]
        receivables+=sum(q*b['dividend'] for q,b in zip(shares,bars))
        if i in signal and (mode!='hold' or i==idx[0]):
            assert all(R[s][i-1]['time']<R[s][i]['openTime'] for s in A)
            weights=[v/5 for v in signal[i]] if mode=='faber' else [cap/5]*n
            prev=[q*b['open'] for q,b in zip(shares,bars)]
            liquid=c+sum(prev);moves=[w*liquid-p for w,p in zip(weights,prev)]
            f=bps/10000;sales=[-z if z<=-10 else 0 for z in moves]
            buys=[z if z>=10 else 0 for z in moves]
            c+=sum(sales)*(1-f)
            if sum(buys):
                scale=min(1,c/((1+f)*sum(buys)))
                buys=[scale*z if scale*z>=10 else 0 for z in buys]
            c-=sum(buys)*(1+f)
            assert c>=-1e-8
            paid+=(sum(sales)+sum(buys))*f;trade+=sum(z>0 for z in sales+buys)
            shares=[q+(x-y)/b['open'] for q,x,y,b in zip(shares,buys,sales,bars)]
        held=sum(q*b['close'] for q,b in zip(shares,bars))
        nav.append(c+receivables+held);exposure.append(held/nav[-1])
    ret=[z/v-1 for v,z in zip(nav,nav[1:])]
    peak=1.;dd=0.
    for x in nav:
        peak=max(peak,x);dd=max(dd,1-x/peak)
    yrs=(date.fromisoformat(hi)-date.fromisoformat(lo)).days/365.2425
    return dict(net=nav[-1]/1000-1,cagr=(nav[-1]/1000)**(1/yrs)-1,drawdown=dd,vol=statistics.stdev(ret)*math.sqrt(252),sessions=len(idx),fills=trade,cost=paid/1000,meanExposure=statistics.mean(exposure))
dev=('2011-01-01','2019-01-01')
panels=[dev,('2019-01-01','2026-01-01'),('2026-01-01','2026-12-01')]
out={'paper':'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=962461','assets':A,'sha256':{k:hashlib.sha256(v).hexdigest() for k,v in [('archive',old),('2026',new)]},'rows':[]}
for fee in (45,90):
    target=run(*dev,fee,'faber')['vol']
    lo,hi=0.,1.
    for _ in range(20):
        mid=(lo+hi)/2
        if run(*dev,fee,'hold',mid)['vol']<target:lo=mid
        else:hi=mid
    w=(lo+hi)/2
    for b,e in panels:
        x=run(b,e,fee,'faber');eq=run(b,e,fee,'equal');m=run(b,e,fee,'hold',w)
        out['rows'].append(dict(begin=b,end=e,fee=fee,faber=x,equalMonthly=eq,matchedStatic=m,matchedStartWeight=w,cash=0,netExcessVsMatched=x['net']-m['net']))
print(json.dumps(out,indent=2,sort_keys=True))
