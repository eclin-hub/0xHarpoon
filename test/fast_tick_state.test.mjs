import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateFastTickState } from "../scripts/validate_fast_tick_state.mjs";

async function stateFixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "harpoon-tick-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "leagues.json"), JSON.stringify({ entries: [{ id: "fixture" }] }));
  await writeFile(join(dir, "league_market.json"), JSON.stringify({ series: {} }));
  return dir;
}

test("retired main book does not require portfolio_state.json", async (t) => {
  const dir = await stateFixture(t);
  await validateFastTickState(dir, { mainBook: false });
});

test("active main book still requires a valid portfolio", async (t) => {
  const dir = await stateFixture(t);
  await assert.rejects(validateFastTickState(dir, { mainBook: true }), /portfolio_state/);
  await writeFile(join(dir, "portfolio_state.json"), JSON.stringify({ positions: [] }));
  await validateFastTickState(dir, { mainBook: true });
});

test("missing leagues and malformed market are rejected despite a legacy portfolio", async (t) => {
  const dir = await stateFixture(t);
  await writeFile(join(dir, "portfolio_state.json"), JSON.stringify({ positions: [] }));
  await writeFile(join(dir, "league_market.json"), "{");
  await assert.rejects(validateFastTickState(dir, { mainBook: false }), /league_market/);
  await rm(join(dir, "leagues.json"));
  await assert.rejects(validateFastTickState(dir, { mainBook: false }), /leagues/);
});
