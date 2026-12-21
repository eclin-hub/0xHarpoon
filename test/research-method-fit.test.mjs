import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {assess} from '../scripts/research/method-fit.mjs';
const read=n=>JSON.parse(fs.readFileSync(new URL('../docs/research/fixtures/method-fit-'+n+'.json',import.meta.url)));
test('exact only compares complete declarations without mutation',()=>{
 const x=read('exact'),before=structuredClone(x);
 assert.equal(assess(x).status,'exact');assert.deepEqual(x,before);
});
test('daily OHLC and BTC do not substitute for SPY session/quotes',()=>{
 const d=assess(read('daily-blocked'));assert.equal(d.status,'blocked');
 for(const path of ['calendar.barFrequency','calendar.session','execution.quoteModel','fields.schema'])assert.ok(d.issues.some(i=>i.path===path));
 assert.ok(assess(read('btc-blocked')).issues.some(i=>i.path==='instruments.mapping'));
});
test('explicit stress must have allowed documented change',()=>{
 const x=read('cost-adaptation');assert.equal(assess(x).status,'explicit_adaptation');
 delete x.adaptation.reasons['account.cost'];assert.equal(assess(x).status,'blocked');
});
test('missing hard quote requirement and invalid ranges fail',()=>{
 const x=read('cost-adaptation');delete x.adaptation.requirements.execution.quoteModel;
 assert.equal(assess(x).status,'blocked'); const y=read('exact');y.dataset.capabilities.calendar.from='2000-02-31';
 assert.equal(assess(y).status,'blocked');
});
test('matching but invalid account, clock and instrument declarations still block',()=>{
 const x=read('exact');
 for(const v of [x.method.requirements,x.dataset.capabilities]){
  v.account.capital={amount:0,unit:'EUR'};
  v.account.leverage=-1;
  v.timing.observedAt=17;
  v.instruments.mapping={};
 }
 const r=assess(x);assert.equal(r.status,'blocked');
 for(const p of ['account.capital','account.leverage','timing.observedAt','instruments.mapping'])assert.ok(r.issues.some(i=>i.path===p));
});
