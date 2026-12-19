import test from 'node:test';
import assert from 'node:assert/strict';
import {collectSsrn, normalizeSsrn, ssrnQuery} from '../../lib/paper/ssrn.mjs';
import {runXAlpha} from '../../lib/paper/x_scraper.mjs';
const now=Date.UTC(2026,0,9);
const relevant={DOI:'10.2139/SSRN.123456',title:['&lt;i&gt;Proprietary Trading Firm&lt;/i&gt; Evaluation and Risk'],author:[{given:'Ada',family:'Example'}],published:{'date-parts':[[2018,4,10]]},abstract:'DO NOT COPY'};
const success=()=>({ok:true,json:async()=>({status:'ok',message:{items:[relevant,relevant,{...relevant,DOI:'10.1000/foo'},{...relevant,DOI:'10.2139/ssrn.345678',title:['Philosophy of everyday life']}]}})});
test('bounded rotation covers proprietary firm and archives without scraping SSRN',()=>{
 const q=Array.from({length:12},(_,i)=>ssrnQuery(now+i*4*3600e3));
 assert.equal(new Set(q.map(x=>x.topic)).size,6);
 assert.ok(q.some(x=>x.topic==='prop-evaluation'&&x.archive));
 for(const item of q){
  const u=new URL(item.url);assert.equal(u.origin,'https://api.crossref.org');
  assert.match(u.searchParams.get('filter'),/^prefix:10\.2139,from-pub-date:/);
  assert.equal(u.searchParams.get('rows'),'36');assert.ok(!u.searchParams.get('select').includes('abstract'));
 }
});
test('precise SSRN DOI filter, archive date, no copied abstract and safe failure',async()=>{
 const r=await collectSsrn({now,fetch:async()=>success()});
 assert.equal(r.posts.length,1);assert.equal(r.posts[0].publishedAt,'2018-04-10');
 assert.equal(r.posts[0].url,'https://doi.org/10.2139/ssrn.123456');
 assert.ok(!JSON.stringify(r).includes('DO NOT COPY'));
 assert.equal(r.posts[0].text,'Proprietary Trading Firm Evaluation and Risk');
 assert.deepEqual(normalizeSsrn([{...relevant,DOI:'10.2139/notssrn.123456'}],now),[]);
 const fail=await collectSsrn({now,fetch:async()=>({ok:false,status:429})});
 assert.equal(fail.status,'unavailable');assert.deepEqual(fail.posts,[]);
 assert.equal((await collectSsrn({now,lastSlot:r.slot,fetch:async()=>{throw Error('not called');}})).status,'cached');
});
test('real runXAlpha entry point keeps archived SSRN metadata, respects no-net and never compiles title',async()=>{
 let fetched=0, compiled=0;
 const options={x:false,now,free:{feeds:[],arxiv:false},builders:false,env:{},fetch:async u=>{
  assert.match(String(u),/^https:\/\/api\.crossref\.org\//);fetched++;return success();
 },extract:async()=>{compiled++;throw Error('SSRN title is not a strategy');}};
 const r=await runXAlpha(options);
 assert.equal(compiled,0);assert.equal(fetched,1);assert.equal(r.alpha.ssrn.records.length,1);
 assert.equal(r.alpha.ssrn.records[0].publishedAt,'2018-04-10');
 assert.deepEqual(r.alpha.free,{rss:0,arxiv:0});
 assert.deepEqual(r.alpha.epsilon.tickers,{});
 const again=await runXAlpha({...options,cache:r.cache});
 assert.equal(again.alpha.ssrn.status,'cached');assert.equal(again.alpha.ssrn.records.length,1);assert.equal(fetched,1);
 const off=await runXAlpha({...options,net:false});assert.equal(off.alpha.ssrn,null);
});

test('initial bootstrap covers all six topics with paced requests and global DOI deduplication',async()=>{
 const urls=[],pauses=[];
 const report=await collectSsrn({now,bootstrap:true,pause:async ms=>pauses.push(ms),fetch:async u=>{urls.push(u);return success();}});
 assert.equal(report.topic,'bootstrap');assert.equal(urls.length,6);assert.deepEqual(pauses,[1100,1100,1100,1100,1100]);
 assert.equal(Object.keys(report.topics).length,6);assert.equal(report.posts.length,1);
 assert.ok(new Set(Array.from({length:48},(_,i)=>ssrnQuery(now+i*4*3600e3)).filter(q=>q.topic==='prop-evaluation'&&q.archive).map(q=>new URL(q.url).searchParams.get('filter'))).size>1);
});
test('SSRN keeps equal titles with distinct DOIs without affecting signal stats and survives failure',async()=>{
 const options={x:false,now,free:{feeds:[],arxiv:false},builders:false,env:{},extract:null};
 const original=await runXAlpha({...options,free:{...options.free,ssrn:false}});
 const live=await runXAlpha({...options,fetch:async()=>({ok:true,json:async()=>({status:'ok',message:{items:[relevant,{...relevant,DOI:'10.2139/ssrn.345678'}]}})})});
 assert.deepEqual(live.alpha.stats,original.alpha.stats);
 assert.deepEqual(live.alpha.infinity,original.alpha.infinity);
 assert.deepEqual(live.cache.posts,original.cache.posts);
 assert.equal(live.alpha.ssrn.recordCount,2);
 assert.equal(live.alpha.ssrn.records[0].title,live.alpha.ssrn.records[1].title);
 const failed=await runXAlpha({...options,now:now+60*86400e3,cache:live.cache,fetch:async()=>({ok:false,status:503})});
 assert.equal(failed.alpha.ssrn.status,'unavailable');
 assert.deepEqual(failed.alpha.ssrn.records,live.alpha.ssrn.records);
});
test('dedicated catalog retains 2,000 distinct records and exposes at most 100',async()=>{
 const ssrnRecords=Array.from({length:2005},(_,i)=>({id:'ssrn:10.2139/ssrn.'+(5000+i),title:'Title',discoveredAt:new Date(now+i*1000).toISOString()}));
 const r=await runXAlpha({x:false,now,free:{feeds:[],arxiv:false},builders:false,env:{},extract:null,cache:{ssrnRecords},fetch:async()=>({ok:false,status:503})});
 assert.equal(r.cache.ssrnRecords.length,2000);
 assert.equal(r.alpha.ssrn.recordCount,2000);
 assert.equal(r.alpha.ssrn.records.length,100);
 assert.equal(r.alpha.ssrn.records[0].id,'ssrn:10.2139/ssrn.7004');
});
test('prop catalog classifies cached titles independently of search source and preview limit',async()=>{
 const p={id:'ssrn:10.2139/ssrn.12345',title:'Funded-Trader Challenge Rules',discoveredAt:'2019-01-01'};
 const irrelevant=Array.from({length:105},(_,i)=>({id:'ssrn:10.2139/ssrn.'+(5000+i),title:'Momentum Factor in Asset Pricing',discoveredAt:'2025-01-01'}));
 const r=await runXAlpha({x:false,now,net:false,builders:false,env:{},extract:null,cache:{ssrnRecords:[...irrelevant,p]}});
 assert.equal(r.alpha.ssrn.recordCount,106);
 assert.equal(r.alpha.ssrn.records.length,100);
 assert.ok(!r.alpha.ssrn.records.some(x=>x.id===p.id));
 assert.deepEqual(r.alpha.ssrn.propRecords.map(x=>x.id),[p.id]);
 assert.equal(r.alpha.ssrn.propRecords[0].title,p.title);
});
