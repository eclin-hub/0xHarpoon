import test from "node:test";
import assert from "node:assert/strict";
import {replay} from "../scripts/studio-research.mjs";
const H=3600000;
function sample(drop=-1){
 const pts=[.55,.55,.55,.5,.48,.48,.48,.48,.48,.48,.51].map((p,i)=>[i*H,p]);
 const spr=pts.map(([t])=>[t,.02]).filter(([t])=>t!==drop*H);
 return replay({updatedAt:new Date(12*H).toISOString(),pm:{a:{cid:"a",outcome:"Yes",pts,spr}}});
}
test("Entrée différée, deux demi-spreads, aucun signal dupliqué",()=>{
 const r=sample();assert.equal(r.signals,1);assert.ok(Math.abs(r.all.net-1)<1e-8);
});
test("Aucun prix imputé au bilan observé",()=>{
 assert.equal(sample(4).noEntry,1);
 const r=sample(10);assert.equal(r.noExit,1);assert.equal(r.all.net,null);assert.equal(r.all.worst,-49);
});
