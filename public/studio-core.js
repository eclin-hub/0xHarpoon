// Pure calculations shared by the standalone page and Node tests.
globalThis.Harpoon = (() => {
  const num = Number.isFinite;
  function rows(s) {
    if (!Array.isArray(s.entries) || !num(Date.parse(s.updatedAt))) throw Error("Relevé de ligue illisible");
    const seen = new Set();
    return s.entries.filter(e => ["D2","D3"].includes(e.division)).map(e => {
      const b=e.d2?.book;
      if (!e.id || seen.has(e.id) || !num(b?.capital) || b.capital<=0 || !Array.isArray(b.curve) ||
          !Array.isArray(b.trades) || b.trades.some(t=>!num(t.pnl)) ||
          b.curve.some(([t,p])=>!num(t)||!num(p))) throw Error("Livre invalide ou dupliqué : "+e.id);
      seen.add(e.id);
      const ret=b.curve.map(([t,p])=>[t,100*(p/b.capital-1)]);
      const realized=b.trades.reduce((a,t)=>a+t.pnl,0);
      const logged=b.trades.filter(t=>num(t.exec)&&num(t.fees)).length;
      const v=e.verdict;
      const consistent=v && v.trades===b.trades.length && Number.isInteger(v.n) && v.n>=logged && v.n<=v.trades;
      return {e,b,v,ret,perf:ret.at(-1)?.[1]??null,realized,logged,
        residual:num(b.equity)?b.equity-b.capital-realized:null,
        warning:!v?"Verdict absent":!consistent?"Couverture à vérifier":num(b.equity)&&ret.length&&Math.abs(b.curve.at(-1)[1]-b.equity)>.011?"Courbe désynchronisée":""};
    });
  }
  // Three non-overlapping historical windows. Assign each close once and mark the whole book separately.
  function windows(b,at,stress) {
    const day=86400000;
    return [3,2,1].map(i=>{
      const start=at-i*3*day,end=start+3*day;
      const closed=b.trades.filter(t=>num(t.tClose)&&t.tClose>start&&t.tClose<=end);
      const a=closed.filter(t=>num(t.fees)&&num(t.exec));
      const mark=t=>b.curve.filter(([time])=>time<=t&&t-time<=7200000).at(-1)?.[1];
      const first=mark(start),last=mark(end);
      return {start,end,cross:closed.filter(t=>num(t.tOpen)&&t.tOpen<start).length,
        total:num(first)&&num(last)?last-first:null,n:a.length,excluded:closed.length-a.length,
        net:a.length?a.reduce((s,t)=>s+t.pnl,0)-stress*b.capital*a.length/10000:null};
    });
  }
  // Spend the full budget across matched YES/NO ask sizes. Reject partial depth.
  function pair(m,budget,reserve,at) {
    const x=m.latest,y=x?.yes,n=x?.no, fail=why=>({why});
    if(!num(at)||!num(budget)||budget<=0||!num(reserve)||reserve<0)return fail("Paramètres");
    if(!y||!n||![y.bookTs,n.bookTs,Date.parse(x.at)].every(num))return fail("Horloge absente");
    if(Math.abs(y.bookTs-n.bookTs)>1000)return fail("Décalage > 1 s");
    if([y.bookTs,n.bookTs].some(t=>Math.abs(t-Date.parse(x.at))>60000)||Math.abs(at-Date.parse(x.at))>3600000)return fail("Relevé ancien");
    if(Date.parse(m.end)<=at)return fail("Échu");
    if(![y,n].every(z=>num(z.minSize)&&z.minSize>0&&Array.isArray(z.asks)&&z.asks.length&&z.asks.every(([p,q],i)=>num(p)&&p>0&&p<1&&num(q)&&q>0&&(!i||p>=z.asks[i-1][0]))))return fail("Carnet incomplet");
    const a=y.asks.map(r=>r.slice()),b=n.asks.map(r=>r.slice());
    let left=budget,q=0;
    while(a.length&&b.length&&left>1e-8){
      const price=a[0][0]+b[0][0]+reserve/100;
      const take=Math.min(a[0][1],b[0][1],left/price);
      q+=take;left-=price*take;
      for(const z of [a,b])if((z[0][1]-=take)<1e-9)z.shift();
    }
    // le journal garde 10 niveaux par côté : si le carnet en comptait davantage, l'échec vient de la troncature, pas du marché
    if(left>1e-8)return fail([y,n].some(z=>num(z.levels?.ask)&&z.levels.ask>z.asks.length)?"Profondeur tronquée (niveaux non publiés)":"Profondeur insuffisante");
    if(q<Math.max(y.minSize,n.minSize))return fail("Sous le minimum");
    return {q,net:q-budget,unit:budget/q};
  }
  function carry(notional,hours,rate,cost,basis) {
    const funding=notional*hours*rate/10000, drag=notional*(cost+basis)/10000;
    return {funding,drag,net:funding-drag,threshold:(cost+basis)/hours};
  }
  return {rows,windows,pair,carry};
})();
