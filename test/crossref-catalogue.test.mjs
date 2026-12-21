import test from 'node:test';
import assert from 'node:assert/strict';
import {csvCell} from '../scripts/crossref-catalogue.mjs';

test('title or first author beginning with a spreadsheet formula remains literal',()=>{
 for(const value of ['=1+1','+1+1','-1+1','@SUM(1,2)','\t =1+1','\uFEFF@SUM(1)'])
  assert.equal(csvCell(value),'"\''+value+'"');
 assert.equal(csvCell('A "quoted", title'),'"A ""quoted"", title"');
 assert.equal(csvCell('Alice; Bob'),'"Alice; Bob"');
 assert.equal(csvCell('Cote d’Ivoire'),'"Cote d’Ivoire"');
 assert.match(csvCell(['=HYPERLINK("https://example.test")','A. Writer'].join('; ')),/^"'=/);
});
test('date bounds cross 2026 into 2027 without inventing precision',async()=>{
 const {isDateInRange}=await import('../scripts/crossref-catalogue.mjs');
 const from='2020-01-01',until='2027-01-12';
 assert.equal(isDateInRange([2026,12,31],from,until),true);
 assert.equal(isDateInRange([2027,1,12],from,until),true);
 assert.equal(isDateInRange([2027,1,13],from,until),false);
 assert.equal(isDateInRange([2027,1],from,until),true);
 assert.equal(isDateInRange([2027,2],from,until),false);
 assert.equal(isDateInRange([2027,2,30],from,'2027-12-31'),false);
});
