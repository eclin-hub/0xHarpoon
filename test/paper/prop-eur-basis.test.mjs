import test from "node:test";
import assert from "node:assert/strict";
import { replayEurBasis, runEurBasis } from "../../lib/paper/prop_eur_basis.mjs";
test("EUR prices trade on next mark, account for four one-sided legs, and cost increase reduces net",()=>{
 const z=replayEurBasis([0,24,18,4,0],{sideCostBps:4});
 assert.equal(z.trades,1);assert.equal(z.gross,9);assert.equal(z.fees,8);assert.equal(z.net,1);
 const fees=runEurBasis(40).costCases;
 assert.ok(fees[0].meanNet>fees[1].meanNet&&fees[1].meanNet>fees[2].meanNet);
});
test("EUR spread too small does not trade and simulated paths are deterministic",()=>{
 assert.equal(replayEurBasis([0,0,0]).trades,0);assert.deepEqual(runEurBasis(30),runEurBasis(30));
});
