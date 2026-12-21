import datetime as dt, json, subprocess, sys, tempfile, unittest
from pathlib import Path
PROGRAM=Path(__file__).with_name('faber_benchmark.py')
SYMBOLS=['SPY','EFA','IEF','GLD','DBC']
def rows(start, stop):
    d=dt.date.fromisoformat(start);z=dt.date.fromisoformat(stop);out=[]
    while d<z:
        if d.weekday()<5 and (d.day<=3 or d.day>=26):
            t=int(dt.datetime.fromisoformat(d.isoformat()).replace(tzinfo=dt.timezone.utc).timestamp()*1000)
            p=100+len(out)/10
            out.append(dict(date=d.isoformat(),openTime=t+50_000_000,time=t+83_000_000,open=p,close=p+.1,dividend=0))
        d+=dt.timedelta(days=1)
    return {s:[dict(x) for x in out] for s in SYMBOLS}
class PortableCase(unittest.TestCase):
    def invoke(self, mutate=None):
        a,b=rows('2009-01-01','2026-01-01'),rows('2026-01-01','2026-12-01')
        if mutate:mutate(a,b)
        with tempfile.TemporaryDirectory() as t:
            p,q=Path(t)/'a.json',Path(t)/'b.json'
            p.write_text(json.dumps(a));q.write_text(json.dumps(b))
            return subprocess.run([sys.executable,str(PROGRAM),'--archive',str(p),'--evaluation',str(q)],capture_output=True,text=True)
    def test_runs_repeatably_and_labels_all_six_windows(self):
        x,y=self.invoke(),self.invoke()
        self.assertEqual(x.returncode,0,x.stderr)
        self.assertEqual(x.stdout,y.stdout)
        o=json.loads(x.stdout); self.assertEqual(len(o['rows']),6)
        self.assertTrue(all(r['faber']['fills']>0 and r['cash']==0 for r in o['rows']))
    def test_refuses_overlap(self):
        r=self.invoke(lambda a,b:a['SPY'].append(b['SPY'][0]))
        self.assertNotEqual(r.returncode,0);self.assertIn('overlapping calendar',r.stderr)
    def test_refuses_noncausal_open(self):
        r=self.invoke(lambda a,b:b['SPY'][0].update(openTime=b['SPY'][0]['time']))
        self.assertNotEqual(r.returncode,0);self.assertIn('Invalid decision/open clock',r.stderr)
if __name__=='__main__':unittest.main()
