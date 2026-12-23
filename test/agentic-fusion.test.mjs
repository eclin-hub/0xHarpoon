import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { portfolioPolicy, fusionExperiment, SOURCES } from "../public/agentic-fusion.js";
import { replay } from "../public/agentic-engine.js";
const rd=x=>readFileSync(new URL("../public/"+x,import.meta.url),"utf8");
const tape=JSON.parse(rd("agentic-demo.json")).tape,f=JSON.parse(rd("agentic-fusion-demo.json"));
const at="2020-01-08T00:05:00Z",obs="2020-01-08T00:00:00Z",hash="a".repeat(64),expiry="2020-01-09T00:00:00Z";
const row=(s,v,x={})=>({...{id:s,source:s,score:v,publishedAt:obs,observedAt:obs,availableAt:obs,expiresAt:expiry,sha256:hash},...(s==="wallet_net"?{spotDelta:100,perpDelta:100*v-100,scale:100}:{}),...x});
const uniform=v=>SOURCES.map(s=>row(s,v));
test("future, expired, missing, contradictory sources fail closed; no stale resurrection",()=>{
 const data=uniform(.8),future={...data[0],id:"new",availableAt:"2020-01-08T00:06:00Z",score:-1};
 const a=portfolioPolicy([...data,future],[at])[0];assert.equal(a.used.find(x=>x.source==="prices").score,.8);assert.equal(a.target,.25);
 const stale={...data[0],id:"new",availableAt:"2020-01-08T00:01:00Z",expiresAt:"2020-01-08T00:02:00Z"};
 assert.ok(portfolioPolicy([...data,stale],[at])[0].missing.includes("prices"));
 const clash={...data[0],id:"clash",score:-.8};assert.deepEqual(portfolioPolicy([...data,clash],[at])[0].conflicts,["prices"]);
 assert.equal(portfolioPolicy(data.slice(0,2),[at])[0].action,"hold");
 const late={...data[0],id:"late",availableAt:"2020-01-08T00:04:00Z",score:-1};
 assert.equal(portfolioPolicy([...data,late],[at],{availabilityCutoffs:[Date.parse(obs)]})[0].used[0].score,.8);
});
test("one portfolio target, wallet hedge nets, contradictory signals hold and target movement bounded",()=>{
 const mixed=[row("prices",1),row("macro",-1),row("wallet_net",0),row("house_algos",1),row("x_sentiment",-1)];
 const a=portfolioPolicy(mixed,[at])[0];assert.equal(a.action,"hold");assert.equal(a.disagreement,1);assert.equal(a.used.find(x=>x.source==="wallet_net").score,0);
 const b=portfolioPolicy(uniform(1),[at,"2020-01-08T00:06:00Z"]);assert.deepEqual(b.map(x=>x.target),[.25,.5]);
 assert.equal(portfolioPolicy(uniform(.1),[at])[0].action,"hold");
});
test("deterministic ablation, separate from actual blind model; exact synthetic score and code hash",()=>{
 const cfg={policyHash:f.policyHash,options:{feeBps:7,maxAgeMs:48*3600000}};
 const a=fusionExperiment(tape,f.snapshots,cfg),b=fusionExperiment(tape,f.snapshots,cfg);
 assert.deepEqual(a,b);assert.equal(a.variants.length,6);assert.equal(a.variants[0].actions,6);
 assert.ok(Math.abs(a.variants[0].result.runs[0].end-9852.798232437732)<1e-8);
 assert.ok(Math.abs(a.variants.find(x=>x.omitted==="x_sentiment").result.runs[0].end-9948.937968323926)<1e-8);
 assert.equal(createHash("sha256").update(rd("agentic-fusion.js").replace(/\r\n/g,"\n")).digest("hex"),f.policyHash);
 assert.ok(a.variants.every(x=>x.result.runs[0].fees>0));
});
test("prediction-market execution cannot silently use a linear, fee-free model",()=>{
 for(const t of [{...tape,marketKind:"polymarket"},{...tape,instrument:"PM:example|Yes"}])assert.throws(()=>replay(t,[],{feeBps:0}),/Prediction markets/);
});
test("source fusion assets ship with static page and separate offline fixture",()=>{
 const site=readFileSync(new URL("../scripts/snapshot.mjs",import.meta.url),"utf8");
 for(const n of ["agentic-fusion.js","agentic-fusion-demo.json"])assert.ok(site.includes('"'+n+'"'));
 assert.match(rd("agentic-trading.html"),/id="fusionRun"/);assert.match(rd("agentic-trading.js"),/fusionExperiment\(/);
});
