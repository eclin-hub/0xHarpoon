// Reproducible, offline single-instrument replay. No network, orders or state writes.
const iso = t => new Date(t).toISOString();
const time = x => typeof x === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x) && Number.isFinite(Date.parse(x)) ? Date.parse(x) : NaN;
const hash = x => typeof x === "string" && /^[a-f0-9]{64}$/i.test(x);
const str = x => typeof x === "string" && x.trim().length > 0;
const finite = x => typeof x === "number" && Number.isFinite(x);
const positive = x => finite(x) && x > 0;
const clamp = (x,l,h) => Math.min(h,Math.max(l,x));
export function validateTape(input) {
  if (!input || !Array.isArray(input.bars) || input.bars.length < 3 || input.bars.length > 20000 || !str(input.instrument) || !["synthetic","imported"].includes(input.origin)) throw Error("Tape: instrument, origin, 3–20 000 bars required.");
  if(input.marketKind && input.marketKind!=="linear" || /^(PM:|POLYMARKET:)/i.test(input.instrument)) throw Error("Prediction markets require a separate outcome, spread, fee and settlement model; unsupported here. No fee-free PM replay.");
  if (!["none","known","unknown"].includes(input.funding)) throw Error("Tape: funding must be none, known or unknown.");
  const bars = input.bars.map((b,i) => {
    const o=time(b.openAt), c=time(b.closeAt), seen=time(b.observedAt);
    if (!finite(o)||!finite(c)||!finite(seen)||!(o<c&&c<=seen)||!positive(b.open)||!positive(b.close)) throw Error("Invalid bar "+i);
    if(input.funding==="known"&&(!finite(b.fundingRate)||Math.abs(b.fundingRate)>1)) throw Error("Missing/invalid funding rate at bar "+i);
    return {...b,o,c,seen};
  });
  for(let i=1;i<bars.length;i++) if(bars[i-1].c>bars[i].o || bars[i-1].seen>bars[i].seen) throw Error("Tape overlap, duplicate or out of order at "+i);
  const schedule = input.decisionSchedule == null ? null : Array.isArray(input.decisionSchedule) ? input.decisionSchedule.map(time) : [NaN];
  if(schedule && (!Array.isArray(input.decisionSchedule) || schedule.some((t,i)=>!finite(t)||(i>0&&schedule[i-1]>=t)))) throw Error("Invalid decision schedule");
  return {...input,bars,schedule};
}
function classify(d,bars,maxAgeMs,cap) {
  if(!d||!str(d.id)||!str(d.rationale)||!finite(d.target)||Math.abs(d.target)>cap||!finite(d.confidence)||d.confidence<0||d.confidence>1) return "Invalid decision fields or target cap";
  if(!str(d.model?.id)||!str(d.model?.version)||!hash(d.model?.promptSha256)) return "Missing model/version/prompt SHA-256";
  const observed=time(d.observedAt), decided=time(d.decisionAt), published=time(d.sourcePublishedAt);
  if(![observed,decided,published].every(finite)||published>observed||observed>decided) return "Future or invalid publication/observation/decision timestamps";
  if(decided-observed>maxAgeMs) return "Stale decision observation";
  if(!Array.isArray(d.evidence)||!d.evidence.length||d.evidence.length>100) return "Missing evidence";
  for(const e of d.evidence) {
    const ep=time(e?.publishedAt), eo=time(e?.observedAt);
    if(!str(e?.id)||!hash(e?.sha256)||![ep,eo].every(finite)||ep>eo||eo>observed) return "Invalid or late evidence";
  }
  const last=bars.findLast(b=>b.seen<=observed);
  if(!last||last.seen!==observed) return "No completed tape observation at declared observedAt";
  if(bars.some(b=>b.seen>observed&&b.seen<=decided)) return "Decision omits newer available tape observation";
  return null;
}
export function decisionRecords(input,bars,cfg,schedule=null) {
  if(!Array.isArray(input)||input.length>20000) throw Error("Decisions: array, at most 20 000 rows.");
  const ids=new Map();
  for(const d of input) if(str(d?.id)) ids.set(d.id,(ids.get(d.id)||0)+1);
  const records = input.map((d,i)=>{
    const error=ids.get(d?.id)>1?"Duplicate decision id":schedule&&!schedule.includes(time(d?.decisionAt))?"Decision off frozen schedule":classify(d,bars,cfg.maxAgeMs,cfg.cap);
    return {i,id:d?.id??"row "+i,decision:d,t:time(d?.decisionAt),status:error?"rejected":"unfilled",reason:error??"No subsequent executable bar"};
  });
  const groups=new Map();
  for(const r of records.filter(r=>r.status==="unfilled")) {if(!groups.has(r.t)) groups.set(r.t,[]); groups.get(r.t).push(r);}
  for(const rows of groups.values()) if(rows.length>1) for(const r of rows) {r.status="rejected";r.reason="Multiple decisions at same timestamp";}
  return records;
}
function fills(records,bars,maxAgeMs) {
  const events=new Map(), ready=records.filter(r=>r.status==="unfilled").sort((a,b)=>a.t-b.t);
  let j=0;
  for(let i=0;i<bars.length;i++) {
    const due=[];
    while(j<ready.length&&ready[j].t<bars[i].o) due.push(ready[j++]);
    if(!due.length)continue;
    for(const r of due.slice(0,-1)){r.status="superseded";r.reason="Newer decision before execution";}
    const r=due.at(-1);
    if(bars[i].o-time(r.decision.observedAt)>maxAgeMs) {r.status="rejected";r.reason="Stale by next eligible execution";continue;}
    r.status="scheduled";r.reason="Next strictly later open";r.executionAt=iso(bars[i].o);events.set(i,{target:r.decision.target,record:r});
  }
  return events;
}
function simulate(name,bars,events,cfg,fundingMode) {
  let cash=cfg.capital, units=0, peak=cfg.capital, dd=0, fees=0, funding=0, turnover=0, trades=0, bankrupt=false;
  const equity=[], executions=[];
  for(let i=0;i<bars.length;i++){
    const b=bars[i],ev=events.get(i),before=cash+units*b.open;
    if(before<=0||!finite(before))bankrupt=true;
    if(ev&&!bankrupt){
      // target weight of pre-fee account equity; solve self-financing target after fees.
      const current=units*b.open, w=ev.target, rate=cfg.feeBps/1e4;
      const sign=Math.sign(w*before-current);
      const targetNotional=(w*(before+rate*sign*current))/(1+w*rate*sign);
      const delta=targetNotional-current, cost=Math.abs(delta)*rate;
      if(Math.abs(delta)>1e-10){cash-=delta+cost;units=targetNotional/b.open;fees+=cost;turnover+=Math.abs(delta)/cfg.capital;trades++;}
      if(ev.record){ev.record.status=Math.abs(delta)>1e-10?"executed":"held";ev.record.reason=Math.abs(delta)>1e-10?"Rebalanced":"Target already held";}
      executions.push({at:iso(b.o),id:ev.record?.id??name,target:w,price:b.open,turnoverUsd:Math.abs(delta),fees:cost});
    } else if(ev?.record){ev.record.status="rejected";ev.record.reason="Account insolvent";}
    if(fundingMode==="known"&&!bankrupt){const f=-units*b.close*b.fundingRate;cash+=f;funding+=f;}
    const v=cash+units*b.close; if(v<=0||!finite(v))bankrupt=true;
    peak=Math.max(peak,v);dd=Math.max(dd,1-v/peak);equity.push({at:iso(b.c),value:v,drawdown:1-v/peak,units});
  }
  const end=equity.at(-1).value;
  return {name,equity,executions,end,netReturn:end/cfg.capital-1,maxDrawdown:dd,turnover,fees,funding:fundingMode==="unknown"?null:funding,trades,bankrupt};
}
export function replay(tape,decisions,options={}) {
  const x=validateTape(tape), bars=x.bars,cfg={capital:10000,feeBps:10,cap:1,maxAgeMs:3*3600000,...options};
  if(!positive(cfg.capital)||!finite(cfg.feeBps)||cfg.feeBps<0||cfg.feeBps>100||!finite(cfg.cap)||cfg.cap<=0||cfg.cap>1||!positive(cfg.maxAgeMs)) throw Error("Invalid replay configuration");
  const rec=decisionRecords(decisions,bars,cfg,x.schedule), agent=fills(rec,bars,cfg.maxAgeMs);
  // Same tape, start and costs; deterministic controls use only bars observed strictly before open.
  const passive=new Map(), momentum=new Map();
  const slots=x.schedule ?? bars.map(b=>b.seen);
  let start=false,j=0,q=-1;
  for(let i=0;i<bars.length;i++){
    let slot=null;
    while(j<slots.length&&slots[j]<bars[i].o)slot=slots[j++];
    if(slot===null)continue;
    while(q+1<i&&bars[q+1].seen<=slot)q++;
    if(q<0||bars[i].o-bars[q].seen>cfg.maxAgeMs)continue;
    if(!start){passive.set(i,{target:cfg.cap});start=true;}
    if(q>=1)momentum.set(i,{target:bars[q].close>bars[q-1].close?cfg.cap:0});
  }
  const runs=[simulate("Agent (imported decisions)",bars,agent,cfg,x.funding),simulate("Cash",bars,new Map(),cfg,x.funding),simulate("Passive",bars,passive,cfg,x.funding),simulate("Deterministic momentum",bars,momentum,cfg,x.funding)];
  const counts={executed:0,held:0,rejected:0,superseded:0,unfilled:0};for(const r of rec)counts[r.status]=(counts[r.status]||0)+1;
  return {instrument:x.instrument,origin:x.origin,funding:x.funding,cfg,bars:bars.length,first:iso(bars[0].o),last:iso(bars.at(-1).c),runs,records:rec.map(({i,t,...r})=>r),counts,noDecisionBars:bars.length-agent.size,coverage:agent.size/bars.length,
    comparability:"Contrôles sur le même calendrier de décision et la même bande. Algorithmes des ligues officielles non comparables ici : pas de replay vérifié sur cette même bande/coûts.",limits:["No real orders; next strictly later bar open is a proxy, not a fill.","Single instrument; no margin, borrow, liquidation or book-depth model. Negative NAV flags insolvency and blocks new actions; no simulated liquidation.","Unknown funding is omitted identically, not estimated.","Hashes are declared provenance; verify artifacts independently. Imported decisions are not authenticated model outputs.","No decision means hold existing units; target 0 explicitly flattens."]};
}
