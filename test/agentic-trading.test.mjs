import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { replay, validateTape } from "../public/agentic-engine.js";
const demo=JSON.parse(readFileSync(new URL("../public/agentic-demo.json",import.meta.url),"utf8"));
const cfg={feeBps:7,maxAgeMs:48*3600000};
const run=(t=demo.tape,d=demo.decisions,o=cfg)=>replay(t,d,o);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8, x+" != "+y);
const sh=x=>createHash("sha256").update(x).digest("hex");
test("blind synthetic trace, frozen eight dates, actual messages and declared evidence hashes",()=>{
 const r=run();assert.equal(r.bars,36);assert.deepEqual(r.counts,{executed:7,held:1,rejected:0,superseded:0,unfilled:0});
 assert.equal(demo.decisions.length,8);
 for(const d of demo.decisions){assert.equal(sh(d.prompt),d.model.promptSha256);for(const e of d.evidence)assert.equal(sh(e.digest),e.sha256);}
 assert.ok(r.records.every(x=>Date.parse(x.executionAt)>Date.parse(x.decision.decisionAt)));
 assert.ok(r.runs.every(x=>x.equity.length===36));
 near(r.runs[0].end,9962.029746938311);near(r.runs[1].end,10000);near(r.runs[2].end,10064.654858734639);near(r.runs[3].end,10225.102980430876);
});
test("no signal does not create agent actions; explicit zero flattens",()=>{
 const r=run(demo.tape,[]);assert.equal(r.runs[0].trades,0);assert.equal(r.runs[0].end,10000);
 const a=run().runs[0];assert.equal(a.equity[12].units,0);assert.equal(a.equity[13].units,0);
});
test("all prefix equity exactly invariant to future appended bars/decisions",()=>{
 const full=run();
 for(const n of [9,13,16,22,29,33]) {
  const cutoff=demo.tape.bars[n-1].closeAt, t={...demo.tape,bars:demo.tape.bars.slice(0,n)}, ds=demo.decisions.filter(d=>d.decisionAt<=cutoff);
  const p=run(t,ds);
  for(let i=0;i<4;i++)assert.deepEqual(p.runs[i].equity,full.runs[i].equity.slice(0,n));
 }
});
test("future or stale observation, late evidence, duplicate/conflicting ids and invalid target rejected",()=>{
 const base=demo.decisions[0];
 for(const d of [
 {...base, observedAt:demo.tape.bars[8].observedAt},
 {...base, sourcePublishedAt:"2026-01-01T00:00:00Z"},
 {...base, evidence:[{...base.evidence[0],observedAt:"2020-01-09T00:00:00Z"}]},
 {...base, target:1.01}, {...base,confidence:2}, {...base,model:{...base.model,promptSha256:"bad"}}
 ])assert.equal(run(demo.tape,[d]).counts.rejected,1);
 assert.equal(run(demo.tape,[base,base]).counts.rejected,2);
 assert.equal(run(demo.tape,[base,{...base,id:"conflict",target:-1}]).counts.rejected,2);
 assert.equal(run(demo.tape,[base],{...cfg,maxAgeMs:3600000}).counts.rejected,1);
});
test("strictly next open, not simultaneous; future observation not accepted at bar open",()=>{
 const d=demo.decisions[0], open=demo.tape.bars[8].openAt, same={...d,decisionAt:open};
 const r=run({...demo.tape,decisionSchedule:[open]},[same]);
 assert.equal(Date.parse(r.records[0].executionAt),Date.parse(demo.tape.bars[9].openAt));
 assert.throws(()=>validateTape({...demo.tape,bars:[demo.tape.bars[0],demo.tape.bars[0],demo.tape.bars[2]]}));
});
test("fee arithmetic, funding unknown vs none, same-size passive controls",()=>{
 const r=run(), p=r.runs[2];near(p.fees,10000*0.0007/1.0007);assert.equal(p.funding,0);
 const unknown=run({...demo.tape,funding:"unknown"});assert.equal(unknown.runs[0].funding,null);near(unknown.runs[0].end,r.runs[0].end);
 assert.throws(()=>run({...demo.tape,funding:"known"}));
 const known=run({...demo.tape,funding:"known",bars:demo.tape.bars.map(b=>({...b,fundingRate:0.001}))});
 assert.ok(known.runs[0].funding<0);assert.equal(known.runs[1].funding,0);
});
test("entry point, site copy and module dependencies exist; no order/network calls in engine",()=>{
 const rd=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 assert.match(rd("public/core.js"),/id: "sp-agentic", href: "agentic-trading.html"/);
 for(const f of ["agentic-live.css","agentic-live.js","agentic-status.json","agentic-essais.html"])assert.ok(rd("scripts/snapshot.mjs").includes('"'+f+'"'));
 for(const f of ["agentic-trading.html","agentic-trading.css","agentic-trading.js","agentic-engine.js","agentic-demo.json"]){assert.ok(rd("scripts/snapshot.mjs").includes('"'+f+'"'));assert.ok(rd("public/"+f).length>0);}
 assert.match(rd("public/agentic-essais.html"),/type="module" src="agentic-trading.js"/);assert.match(rd("public/agentic-trading.css"),/@media\(max-width:620px\)/);
 assert.doesNotMatch(rd("public/agentic-engine.js"),/fetch\(|WebSocket|localStorage|writeFile/);
});

test("authentic Claude T3 second trace, eight exact prompt hashes and same-accounting comparison",()=>{
 const c=JSON.parse(readFileSync(new URL("../public/agentic-claude-demo.json",import.meta.url),"utf8"));
 assert.deepEqual(c.tape,demo.tape);assert.equal(c.decisions.length,8);
 assert.deepEqual(c.decisions.map(d=>d.target),[.3,0,.35,.25,.25,.4,.25,0]);
 assert.deepEqual(c.decisions.map(d=>d.confidence),[.56,.55,.57,.53,.54,.60,.53,.57]);
 for(const [i,d] of c.decisions.entries()){assert.equal(sh(d.prompt),d.model.promptSha256);assert.equal(d.evidence[0].sha256,d.model.promptSha256);assert.equal(d.observedAt,demo.decisions[i].observedAt);assert.equal(d.decisionAt,demo.decisions[i].decisionAt);assert.equal(d.rationale,d.responseNormalized.rationale);}
 const r=run(c.tape,c.decisions);assert.deepEqual(r.counts,{executed:8,held:0,rejected:0,superseded:0,unfilled:0});
 near(r.runs[0].end,9867.625526064212);near(r.runs[0].fees,10.99539595776716);near(r.runs[0].maxDrawdown,.018194027780696342);
 assert.equal(r.runs[0].executions.length,8);assert.ok(r.runs[0].executions[4].fees>0); // repeated target is not a free rebalance
 assert.deepEqual(r.runs.slice(1),run().runs.slice(1));
 assert.match(c.decisions[7].rationale,/6 baisses[\s\S]*5 baisses/);assert.match(c.provenanceNotes.join(" "),/descriptive/);
 const page=readFileSync(new URL("../public/agentic-essais.html",import.meta.url),"utf8"),snap=readFileSync(new URL("../scripts/snapshot.mjs",import.meta.url),"utf8");
 assert.match(page,/id="claudeDemo"/);assert.match(page,/id="modelComparison"/);assert.match(snap,/"agentic-claude-demo.json"/);
});
