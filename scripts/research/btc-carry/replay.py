import argparse, re
from pathlib import Path
from bisect import bisect_left
import xml.etree.ElementTree as ET
import concurrent.futures as cf, csv, datetime as dt, hashlib, io, json, statistics, urllib.request, zipfile
D=86400000
BASE="https://data.binance.vision/data/"
SERIES={"s":"spot/monthly/klines/BTCUSDT/1d/BTCUSDT-1d","p":"futures/um/monthly/klines/BTCUSDT/1d/BTCUSDT-1d","m":"futures/um/monthly/markPriceKlines/BTCUSDT/1h/BTCUSDT-1h","f":"futures/um/monthly/fundingRate/BTCUSDT/BTCUSDT-fundingRate"}
MONTHS=[f"{y}-{m:02}" for y in range(2023,2026) for m in range(1,13)]+["2022-12"]+[f"2026-{m:02}" for m in range(1,12)]
def stamp(s):return int(dt.datetime.fromisoformat(s).replace(tzinfo=dt.timezone.utc).timestamp()*1000)
RF_URL="https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_daily_CSV.zip"
def get_bytes(file,url,fetch):
 if file.is_file():return file.read_bytes()
 if not fetch:raise FileNotFoundError(f"offline archive missing: {file}")
 for _ in range(3):
  try:
   with urllib.request.urlopen(url,timeout=12) as res: raw=res.read()
   file.parent.mkdir(parents=True,exist_ok=True)
   file.write_bytes(raw)
   return raw
  except OSError as e: err=e
 raise err
def get(item):
 k,month,archive,fetch=item
 location=SERIES[k].replace("/monthly/","/daily/") if len(month)==10 else SERIES[k]
 url=BASE+location+"-"+month+".zip"
 raw=get_bytes(archive/f"{k}-{month}.zip",url,fetch)
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  lines=csv.reader(io.StringIO(z.read(z.namelist()[0]).decode()))
  data={}
  for row in lines:
   if not row[0].isdigit():continue
   t=int(row[0]); t=t//1000 if t>10**14 else t
   if k=="f":
    nearest=round(t/3600000)*3600000
    assert abs(t-nearest)<=5000, (t,nearest)
    t=nearest
   assert t not in data
   data[t]=float(row[2]) if k=="f" else (float(row[1]),float(row[2]))
 return k,month,hashlib.sha256(raw).hexdigest(),data
def replay(data,begin,end,rate,mode):
 s,p,m,f=(data[k] for k in "spmf")
 funding_marks=set(f)
 start=stamp(begin); stop=stamp(end)
 first=s[start][0]; capital=3*first
 cash=capital; locked=0; carry=0; basis=0; fees=0; q=0; turnover=0; trades=0
 nav=[]; peak=capital; maxdd=0; min_wallet=float("inf"); before=None; min_daily=0; halt=None
 max_entry_fraction=0; missing_marks=0; missing_funding_marks=0
 for t in range(start,stop+1,D):
  S=s[t][0]; P=p[t][0]
  if t in f and q:
   if t not in m:missing_funding_marks+=1
   else:
    d=q*m[t][0]*f[t]; carry+=d; locked+=d
  if q and t>start:
   v=q*((S-before[0])-(P-before[1])); basis+=v; locked+=q*(before[1]-P); cash+=q*(S-before[0])
  want=t < stop and halt is None and (mode=="always" or mode=="gate" and f[max(k for k in funding_marks if k<t)]>0)
  if q and not want:
   charges=q*(S+P)*rate; fees+=charges; cash+=locked-charges; locked=0; q=0; trades+=2
  if want and not q:
   # One BTC unit max; size down only to obey 100% full spot + perp entry collateral and fees.
   q=min(1.,cash/((S+P)*(1+rate)))
   if q>0:
    charges=q*(S+P)*rate; fees+=charges; locked=cash-q*S-charges; cash=q*S
    max_entry_fraction=max(max_entry_fraction,q*(S+P)/(cash+locked+charges)); trades+=2
   else:q=0; halt=t
  eq=cash+locked
  assert abs(eq-(capital+basis+carry-fees)) < 1e-6
  peak=max(peak,eq); maxdd=max(maxdd,1-eq/peak)
  if nav:min_daily=min(min_daily,eq/nav[-1]-1)
  nav.append(eq); before=(S,P)
  if q:
   turnover+=1
   # Conservative within-day short-wallet bound: worst hourly mark and all negative
   # funding today, without giving credit for positive funding before that high.
   marks=[m[t+j*3600000][1] for j in range(24) if t+j*3600000 in m]
   missing_marks+=24-len(marks)
   neg=sum(q*m[k][0]*f[k] for k in range(t+3600000,t+D,3600000) if k in f and k in m and f[k]<0)
   bound=locked+q*(P-max(marks,default=P))+neg
   min_wallet=min(min_wallet,bound)
   if bound<=0:halt=t
   for k in range(t+3600000,t+D,3600000):
    if k not in f:continue
    if k not in m:missing_funding_marks+=1
    else:
     d=q*m[k][0]*f[k]; carry+=d; locked+=d
 out={"mode":mode,"bpPerLeg":rate*10000,"net":nav[-1]-capital,"cagr":(nav[-1]/capital)**(365.2425/((stop-start)/D))-1,
      "funding":carry,"basisPnl":basis,"cost":fees,"initialSpotNotional":first,"initialPerpNotional":p[start][0],"initialCapital":capital,"drawdown":maxdd,"worstDaily":min_daily,
      "heldDays":turnover,"fills":trades,"walletLowerBound":None if min_wallet==float("inf") else min_wallet,
      "shortCollateralBoundBreached":halt is not None,"missingHeldHourlyMarks":missing_marks,"missingFundingMarks":missing_funding_marks}
 return out
def cash_reference(raw,begin,end,capital):
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  lines=csv.reader(io.StringIO(z.read(z.namelist()[0]).decode("utf-8-sig")))
  rf={}
  for row in lines:
   if len(row)<5 or not re.fullmatch(r"[0-9]{8}",row[0].strip()):continue
   date=dt.datetime.strptime(row[0].strip(),"%Y%m%d").date()
   val=float(row[4])/100
   if -0.02<val<.02:rf[date]=val
 a,b=dt.date.fromisoformat(begin),dt.date.fromisoformat(end)
 # Return labelled on date d accrues to that day's close; end boundary is open.
 subset=[v for d,v in sorted(rf.items()) if a<=d<b]
 if not subset or min(rf)>a+dt.timedelta(days=7) or max(rf)<b-dt.timedelta(days=7):raise ValueError(f"T-bill coverage insufficient: {begin} through {end}")
 growth=1.
 for v in subset:growth*=1+v
 return {"totalReturn":growth-1,"cagr":growth**(365.2425/(b-a).days)-1,"netUsd":capital*(growth-1),"observations":len(subset)}
TREASURY_URL="https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value="
def treasury_reference(rates,begin,end,capital):
 a,b=dt.date.fromisoformat(begin),dt.date.fromisoformat(end)
 keys=sorted(rates); growth=1.
 for j in range((b-a).days):
  t=a+dt.timedelta(days=j)
  pos=bisect_left(keys,t)-1
  if pos<0 or (t-keys[pos]).days>7:raise ValueError(f"Treasury reference stale on {t}")
  growth*=1+rates[keys[pos]]/365
 return {"totalReturn":growth-1,"cagr":growth**(365.2425/(b-a).days)-1,"netUsd":capital*(growth-1),
   "observations":(b-a).days,"model":"prior-date official 3-month Treasury par yield, ACT/365 proxy"}
def load_treasury(archive,fetch):
 rates,hashes={},{}
 for year in range(2022,2027):
  raw=get_bytes(archive/f"Treasury-{year}.xml",TREASURY_URL+str(year),fetch)
  hashes[str(year)]=hashlib.sha256(raw).hexdigest()
  for props in ET.fromstring(raw).findall(".//{*}properties"):
   d,v=props.findtext("{*}NEW_DATE"),props.findtext("{*}BC_3MONTH")
   if d and v:
    day=dt.date.fromisoformat(d[:10]); rate=float(v)/100
    assert day not in rates
    rates[day]=rate
 return rates,hashes
def main():
 parser=argparse.ArgumentParser(description="Research BTC carry replay. Offline by default: expects public historical ZIPs in archive directory.")
 parser.add_argument("--archive",type=Path,required=True)
 parser.add_argument("--fetch-public-archives",action="store_true")
 args=parser.parse_args()
 data={k:{} for k in SERIES}; hashes={}
 treasury,rf_hashes=load_treasury(args.archive,args.fetch_public_archives)
 with cf.ThreadPoolExecutor(12) as ex:
  for k,month,digest,rows in ex.map(get,[(k,m,args.archive,args.fetch_public_archives) for k in SERIES for m in MONTHS]):
   assert not data[k].keys() & rows.keys()
   data[k].update(rows); hashes[k+"/"+month]=digest
 # Binance monthly mark ZIPs omit these known dates. Use only their official daily counterparts.
 for day in ("2023-02-24","2026-06-29"):
  k,_,digest,rows=get(("m",day,args.archive,args.fetch_public_archives))
  assert len(rows)==24 and not data[k].keys() & rows.keys()
  data[k].update(rows); hashes[k+"/"+day]=digest
 totals=[]
 for begin,end in [("2023-01-01","2024-01-01"),("2024-01-01","2025-01-01"),("2025-01-01","2026-01-01"),("2024-01-01","2026-01-01"),("2026-01-01","2026-11-30")]:
  for bp in (5,10,20):
   reference=treasury_reference(treasury,begin,end,3*data["s"][stamp(begin)][0])
   for mode in ("cash","always","gate"):
    totals.append(dict(begin=begin,end=end,usdReferenceCash=reference,**replay(data,begin,end,bp/10000,mode)))
 print(json.dumps({"rows":totals,"cashReferenceSha256":rf_hashes,"hashes":hashes,"counts":{k:len(v) for k,v in data.items()}},indent=2))
if __name__=="__main__":main()
