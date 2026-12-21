import test from 'node:test';
import assert from 'node:assert/strict';
import {buildUrl,discover,fetchSnapshot,normalizeDoi} from '../scripts/ssrn-discovery-sources.mjs';

const config={venue:'jfe',query:'time series momentum',from:'2012-01-01',to:'2012-12-31',limit:3};
const at='2026-12-15T00:00:00.000Z';
const item={DOI:'10.1016/J.JFINECO.2011.11.003',title:['Time series momentum'],type:'journal-article',
 ISSN:['0304-405X'],issued:{'date-parts':[[2012,5]]},author:[{given:'Tobias',family:'Moskowitz'}],link:[{URL:'https://example.test/no-fetch.pdf'}]};
const fixture={config,retrievedAt:at,sourceUrl:buildUrl(config),payload:{status:'ok','message-type':'work-list',message:{items:[item,{...item,DOI:'https://doi.org/10.1016/j.jfineco.2011.11.003'},{...item,ISSN:['2099-0000']}]}}};
test('offline replay deduplicates DOI and rejects out-of-venue records; preserves partial dates and does not infer accessibility',()=>{
 const r=discover(fixture);
 assert.deepEqual(r,discover(fixture));
 assert.equal(r.records.length,1);
 assert.deepEqual(r.ignored,{invalid:1,duplicate:1});
 assert.deepEqual(r.records[0].dates.issued,[2012,5]);
 assert.equal(r.records[0].evidence,'metadata_only');
 assert.equal(r.records[0].access,'full_text_not_checked');
 assert.doesNotMatch(JSON.stringify(r),/no-fetch\.pdf/);
});
test('operator receipt is distinct from automatic verification; mismatched provenance and bad dates fail closed',()=>{
 const receipt={doi:item.DOI,locator:'§3.2 and §4',summary:'Sign of trailing excess returns; separate volatility sizing.',version:'Published article',sourceUrl:'https://fairmodel.econ.yale.edu/ec439/mosk.pdf',verifiedAt:at};
 const r=discover(fixture,[receipt]);
 assert.equal(r.records[0].evidence,'operator_attested_extract');
 assert.equal(r.records[0].extract.provenance,'operator_supplied_not_verified_by_cli');
 assert.throws(()=>discover(fixture,[receipt,receipt]),/duplicate/);
 assert.throws(()=>discover({...fixture,sourceUrl:'https://example.test'}),/invalid/i);
 assert.throws(()=>buildUrl({...config,from:'2012-02-31'}),/ISO/);
 assert.equal(normalizeDoi('10.1234/../../ <x>'),null);
});
test('one bounded discovery call, no journal article fetch and no hidden retry on throttling',async()=>{
 const calls=[];
 const r=await fetchSnapshot(config,{now:()=>new Date(at),fetcher:async(url,params)=>{
  calls.push(url);assert.equal(params.redirect,'error');
  return new Response(JSON.stringify(fixture.payload));
 }});
 assert.deepEqual(calls,[buildUrl(config)]);
 assert.equal(discover(r).records.length,1);
 let n=0;
 await assert.rejects(()=>fetchSnapshot(config,{fetcher:async()=>{n++;return new Response(null,{status:429});}}),/429/);
 assert.equal(n,1);
});
