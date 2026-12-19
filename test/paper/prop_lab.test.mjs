import test from "node:test";
import assert from "node:assert/strict";
import { runPropLab } from "../../lib/paper/prop_lab.mjs";
const by = (r,id) => r.scenarios.find(s=>s.id===id);
test("deterministic paired paths, independent terminal counts and unknown rules block", ()=>{
  const p={paths:64,days:10,seed:1};
  const r=runPropLab(p);
  assert.deepEqual(r,runPropLab(p));
  assert.notDeepEqual(r,runPropLab({...p,seed:2}));
  for(const s of r.scenarios.filter(s=>s.status==="simulated")) assert.equal(Object.values(s.counts).reduce((a,b)=>a+b),64);
  assert.equal(by(r,"cash-hedge").blockedReason,"permission-unverified");
  assert.equal(by(runPropLab({...p,policy:"prohibits"}),"paired-evaluations").blockedReason,"policy-prohibits");
});
test("hypothetical offset never improves account pass; pairs pay two fees", ()=>{
  const r=runPropLab({paths:64,policy:"hypothetical-permits",fee:70});
  const base=by(r,"directional"), h=by(r,"cash-hedge"), pair=by(r,"paired-evaluations");
  assert.equal(h.passRate,base.passRate);
  assert.equal(h.meanTerminalNetPnl,base.meanTerminalNetPnl);
  assert.equal(pair.meanEvaluationFee,140);
  assert.ok(pair.passRate>=base.passRate);
  for(const s of r.scenarios) { assert.equal(s.fundedPayout,null); assert.equal(s.combinedEconomics,null); }
});
test("flat tape separates simulated account commission from paid fee and offset cost", ()=>{
  const r=runPropLab({paths:2,days:4,volatility:0,fee:10,initial:10000,commissionBps:5,policy:"hypothetical-permits"});
  const b=by(r,"directional"), h=by(r,"cash-hedge"), t=by(r,"alternate-timing");
  assert.equal(b.passRate,0); assert.equal(b.counts.unfinished,2);
  assert.equal(b.meanTerminalNetPnl,-20); assert.equal(t.meanTerminalNetPnl,-10);
  assert.equal(b.meanPreFundingExternalCashFlow,-10);
  assert.equal(h.meanPreFundingExternalCashFlow,-30);
});
test("invalid shape or unsupported policy fails",()=>{
  assert.throws(()=>runPropLab({days:1}),RangeError);
  assert.throws(()=>runPropLab({policy:"actual-provider"}),RangeError);
  assert.throws(()=>runPropLab({paths:2,evaluation:{payout:.8}}),RangeError);
});
test("passing evaluation is distinct from getting a funded withdrawal", ()=>{
  const r=runPropLab({paths:2,days:50,volatility:0,drift:.0015,commissionBps:0,fee:70,funded:true});
  const b=by(r,"directional");
  assert.equal(b.passRate,1);
  assert.equal(b.fundedPayout.firstPayouts,0);
  assert.equal(b.combinedEconomics.meanNetUsdPerEvaluation,-70);
});
test("funded first payout starts fresh, nets the evaluation fee once, leaves offsets unpriced", ()=>{
  const o={paths:4,days:30,volatility:0,drift:.01,commissionBps:0,fee:70,policy:"hypothetical-permits"};
  const r=runPropLab({...o,funded:true}), b=by(r,"directional"), h=by(r,"cash-hedge");
  assert.equal(b.passRate,by(runPropLab(o),"directional").passRate);
  assert.equal(b.fundedPayout.meanUsdPerEvaluation,800);
  assert.equal(b.combinedEconomics.meanNetUsdPerEvaluation,730);
  assert.equal(h.fundedPayout,null); assert.equal(h.combinedEconomics,null);
  assert.equal(by(r,"paired-evaluations").combinedEconomics,null);
});

test("alternating two-account model has no extra active-day costs versus one full schedule on flat tape",()=>{
  const o={paths:4,days:20,volatility:0,fee:70,policy:"hypothetical-permits"};
  const r=runPropLab(o), b=by(r,"directional"), a=by(r,"paired-alternating");
  assert.equal(a.meanAccountCommissions,b.meanAccountCommissions);
  assert.equal(a.meanEvaluationFee,2*b.meanEvaluationFee);
  assert.equal(a.passRate,0);
  assert.equal(by(runPropLab({...o,policy:"unknown"}),"paired-alternating").status,"blocked");
  assert.equal(a.combinedEconomics,null);
});
