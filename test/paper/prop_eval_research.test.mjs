import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePropPath as check, comparePropFloors as compare } from "../../lib/paper/prop_eval_research.mjs";
const day = 864e5;
test("first passage at equality, absorbing; initial capital is baseline", () => {
  const out = check([[0,100],[1,96],[2,105]]);
  assert.equal(out.status,"breached"); assert.equal(out.at,1);
  assert.equal(check([[0,100],[1,105]]).status,"passed");
  assert.equal(check([[0,100]]).status,"unfinished");
});
test("EOD trails on last sample, never on an intraday high", () => {
  const p = [[0,100],[1,104],[2,102],[day,97],[day+1,105]];
  assert.equal(compare(p).fixed.status,"passed");
  assert.equal(compare(p).trailing.floor,98);
  assert.equal(compare(p).trailing.at,day);
  assert.equal(compare(p,{ trailingCap:-.04 }).trailing.status,"passed");
  assert.equal(check([[0,100],[1,104],[2,97]],{floor:"eod-trailing"}).status,"unfinished");
});
test("UTC rollover uses last observed equity, and daily stop wins over later pass", () => {
  const q = check([[0,100],[1,104],[day,102],[day+1,105]],{dailyLoss:.02});
  assert.equal(q.reason,"utc-daily-loss");
  assert.equal(q.at,day);
});
test("consistency requires net gains across sessions and accepts equality", () => {
  const p = [[0,100],[1,102.5],[day,105]];
  assert.equal(check(p,{consistency:.5}).status,"passed");
  assert.equal(check(p,{consistency:.4}).status,"unfinished");
  assert.equal(check([[0,100],[1,105]],{consistency:.5}).effectiveTarget,10);
});
test("invalid inputs and unsupported payout are rejected", () => {
  assert.throws(()=>check([[0,100],[0,105]]),/increasing/);
  assert.throws(()=>check([[0,0]]),/positive/);
  assert.throws(()=>check([[0,100]],{payout:.8}),/Unsupported/);
});
test("same prefix produces same verdict despite future observation; no intrabar claims", () => {
  const prefix = [[0,100],[1,105]];
  assert.deepEqual(check(prefix),check([...prefix,[day,80]]));
  assert.equal(check(prefix).granularity,"observed-net-equity-samples");
});

test("minimum winning days counts only completed UTC days, not intraday marks",()=>{
  const day=86400000;
  const path=[[0,100],[day,103],[day+1000,106],[2*day,108],[3*day,109]];
  assert.equal(check(path.slice(0,4),{minWinningDays:2}).status,"unfinished");
  assert.equal(check(path,{minWinningDays:2}).at,3*day);
  assert.throws(()=>check(path,{minWinningDays:1.5}),RangeError);
});
