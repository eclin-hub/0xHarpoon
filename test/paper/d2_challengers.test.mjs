import test from 'node:test';
import assert from 'node:assert/strict';
import { initD2Challengers, stepD2Challengers, d2ChallengersView, d2ChallengerAssets } from '../../lib/paper/d2_challengers.mjs';
const now=Date.UTC(2026,0,1), hour=3600000;
const bp=(i)=>({name:'Rule '+i,thesis:'test-only private details',universe:['BTC'],side:i%3===0?'short':'long',horizon_hours:24,
 blocks:[{type:'momentum',weight:1,params:{lookback:5+i}}],
 entry:{score_above:.3},exit:{stop_atr:2,max_hold_hours:24}});
const fixture=()=>({entries:Array.from({length:12},(_,i)=>({id:'s'+i,division:i<6?'D2':'D1Q',blueprint:bp(i),
 ...(i<6?{d2:{book:{equity:999999,trades:[{}]}}}:{d1:{at:new Date(now-hour).toISOString(),profitFactor:1.9,trades:20,maxDrawdown:.1,stressSurvivalRate:.8}})}))});
const tape=t=>{
 const c=Array.from({length:50},(_,i)=>100*Math.exp(.012*i));
 return {series:{BTC:{t:c.map((_,i)=>t-(c.length-1-i)*hour),c,h:c.map(x=>x*1.005),l:c.map(x=>x*.995)}}};
};
test('six A mirrors and six independent D1-qualified B: fresh cash, frozen rules, no historical books, no private rules in public output',()=>{
 const league=fixture(),original=structuredClone(league),cohort=initD2Challengers(league,{now});
 assert.equal(cohort.status,'observing');
 assert.deepEqual(cohort.available,{a:6,b:6,ssrn:0});
 assert.deepEqual(league,original);
 assert.equal(cohort.accounts.length,12);
 assert.ok(cohort.accounts.every(x=>x.book.equity===10000&&x.book.trades.length===0));
 const sanitized=JSON.stringify(d2ChallengersView(cohort));
 for(const forbidden of ['blueprint','originalId','private details','999999','positions":{'])assert.ok(!sanitized.includes(forbidden));
 league.entries[0].blueprint.blocks[0].weight=-1;
 assert.equal(cohort.accounts[0].blueprint.blocks[0].weight,1);
});
test('rejects behavior duplicates, old/non-qualifying D1 and mirror promotion shortcuts',()=>{
 const league=fixture();
 league.entries[11].blueprint={...bp(0),name:'Renamed clone'};
 assert.equal(initD2Challengers(league,{now}).status,'waiting-roster');
 league.entries[11].blueprint=bp(11);league.entries[11].d1.profitFactor=1.1;
 assert.equal(initD2Challengers(league,{now}).available.b,5);
 league.entries[11].d1.profitFactor=2;league.entries[11].d2={};
 assert.equal(initD2Challengers(league,{now}).available.b,5);
});
test('uses fresh common market only, same frame is idempotent and input remains untouched',()=>{
 const c=initD2Challengers(fixture(),{now});
 const past=tape(now),later=tape(now+hour),copy=structuredClone(later);
 assert.deepEqual(d2ChallengerAssets(c),['BTC']);
 assert.equal(stepD2Challengers(c,past,{now}).lastT,null);
 assert.equal(stepD2Challengers(c,later,{now}).lastT,null);
 const next=stepD2Challengers(c,later,{now:now+hour});
 assert.equal(next.lastT,now+hour);
 assert.ok(next.accounts.every(x=>x.fresh===1));
 assert.ok(next.accounts.some(x=>Object.keys(x.book.positions).length));
 assert.deepEqual(later,copy);
 assert.ok(c.accounts.every(x=>x.book.lastT===null));
 assert.deepEqual(stepD2Challengers(next,later,{now:now+hour}),next);
});

test('cold common tape contributes waiting frames, not positions or numeric performance evidence',()=>{
 const c=initD2Challengers(fixture(),{now}),m=tape(now+hour);
 for(const k of Object.keys(m.series.BTC))m.series.BTC[k]=m.series.BTC[k].slice(-2);
 const next=stepD2Challengers(c,m,{now:now+hour});
 assert.ok(next.accounts.every(a=>a.waiting===1&&a.fresh===0&&a.book.equity===10000));
 assert.ok(d2ChallengersView(next).accounts.every(a=>a.trades===0&&a.positions===0));
});
