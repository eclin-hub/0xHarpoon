// Replays synthétiques séparés du match prospectif. Aucun réseau ni écriture.
import { readFile } from "node:fs/promises";
import { initD2Challengers } from "../lib/paper/d2_challengers.mjs";
import { d1Verdict } from "../lib/paper/league_engine.mjs";
import { runSyntheticBenchmark } from "../lib/paper/synthetic_market.mjs";

const state = process.argv[2] ?? "data/paper/leagues.json";
const input = JSON.parse(await readFile(state, "utf8"));
const match = initD2Challengers(input, { now: Date.parse(input.updatedAt) });
if (match.status !== "observing") {
  console.error(JSON.stringify({ status: match.status, available: match.available }));
  process.exitCode = 2;
} else {
  const ranges = [5000, 13000], seedsPerBlock = 10, tests = [];
  for (const a of match.accounts) {
    for (const seedBase of ranges) {
      const m = runSyntheticBenchmark({ ...a.blueprint, family: a.family }, seedsPerBlock, { seedBase });
      const { pass, why } = d1Verdict(m);
      tests.push({ slot: a.slot, strategy: a.name, seedBase, trades: m.trades,
        profitFactor: m.profitFactor, maxDrawdown: m.maxDrawdown, stressSurvivalRate: m.stressSurvivalRate, pass, why });
    }
  }
  console.log(JSON.stringify({ kind: "synthetic-only", sourceUpdatedAt: input.updatedAt, seedsPerBlock, paths: tests.length * seedsPerBlock,
    strictBoth: Object.fromEntries(["A", "B"].map(arm => [arm, match.accounts.filter(a => a.arm === arm && tests.filter(t => t.slot === a.slot).every(t => t.pass)).length])),
    tests }, null, 2));
}
