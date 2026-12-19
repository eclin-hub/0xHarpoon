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
test("funded first payout starts fresh, nets the evaluation fee once, charges for an offset throughout both phases", ()=>{
  const o={paths:4,days:30,volatility:0,drift:.01,commissionBps:0,fee:70,policy:"hypothetical-permits"};
  const r=runPropLab({...o,funded:true}), b=by(r,"directional"), h=by(r,"cash-hedge");
  assert.equal(b.passRate,by(runPropLab(o),"directional").passRate);
  assert.equal(b.fundedPayout.meanUsdPerEvaluation,800);
  assert.equal(b.combinedEconomics.meanNetUsdPerEvaluation,730);
  assert.equal(h.fundedPayout.meanUsdPerEvaluation,800);
  assert.equal(h.combinedEconomics.meanFundedExternalHedgePnl,-1000);
  assert.equal(h.combinedEconomics.meanNetUsdPerEvaluation,800 + h.meanExternalHedgePnl - 1000 - 70);
  const pair=by(r,"paired-evaluations");
  assert.equal(pair.fundedPayout.accountsFunded,4);
  assert.equal(pair.fundedPayout.accountFirstPayouts,4);
  assert.equal(pair.combinedEconomics.meanNetUsdPerEvaluation,660);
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
test("alternating funded stage keeps global parity after an odd-day pass", ()=>{
  const p={paths:2,days:2,volatility:0,drift:.015,initial:10000,fee:10,commissionBps:0,
    policy:"hypothetical-permits",evaluation:{target:.01,buffer:.5},funded:true};
  const r=runPropLab(p), a=by(r,"alternate-timing"), alternating=by(r,"paired-alternating");
  assert.equal(a.fundedPayout.firstPayouts,2);
  assert.equal(alternating.fundedPayout.meanUsdPerEvaluation,a.fundedPayout.meanUsdPerEvaluation);
  assert.equal(alternating.combinedEconomics.meanNetUsdPerEvaluation,a.combinedEconomics.meanNetUsdPerEvaluation-10);
  assert.equal(by(runPropLab({...p,policy:"unknown"}),"paired-alternating").combinedEconomics,null);
});
test("named cap clips exposure before every mark and fee and disables generic combinations and funded stage", ()=>{
  const p={paths:2,days:2,volatility:0,drift:.01,initial:10000,fee:10,commissionBps:5,
    policy:"hypothetical-permits",funded:true,namedProfile:{id:"example",requestedEquivalentUnits:8,maxOpenEquivalentUnits:2}};
  const r=runPropLab(p), b=by(r,"directional");
  assert.equal(b.meanTerminalNetPnl,47.5);
  assert.equal(b.meanAccountCommissions,2.5);
  assert.equal(r.simulation.namedProfile.exposureFactor,.25);
  assert.equal(r.simulation.namedProfile.simulatedOpenEquivalentUnits,2);
  assert.equal(r.simulation.namedProfile.fundedRequestedButNotModelled,true);
  assert.equal(b.fundedPayout,null);
  assert.equal(by(r,"paired-evaluations").blockedReason,"named-profile-combination-not-modelled");
});
test("named cap cannot amplify exposure; zero means cash; unverified cap fails closed", ()=>{
  const p={paths:2,days:3,volatility:0,drift:.01,initial:10000,commissionBps:5,fee:10};
  const namedProfile={id:"example",requestedEquivalentUnits:2,maxOpenEquivalentUnits:8};
  assert.deepEqual(by(runPropLab({...p,namedProfile}),"directional"),by(runPropLab(p),"directional"));
  assert.equal(by(runPropLab({...p,namedProfile:{...namedProfile,maxOpenEquivalentUnits:0}}),"directional").meanAccountCommissions,0);
  assert.throws(()=>runPropLab({...p,namedProfile:{id:"unknown",requestedEquivalentUnits:2}}),RangeError);
});
test("explicit unknown cap and unsupported intraday lock are visible, never inferred", ()=>{
  const profile={id:"example",requestedEquivalentUnits:2,maxOpenEquivalentUnits:null,dailySessionLockFraction:.02};
  const r=runPropLab({paths:2,days:2,namedProfile:profile});
  assert.equal(r.simulation.namedProfile.capStatus,"unverified-not-applied");
  assert.equal(r.simulation.namedProfile.dailySessionLockStatus,"specified-not-modelled-from-sampled-data");
  assert.equal(r.evaluation.dailyLoss,undefined);
});
