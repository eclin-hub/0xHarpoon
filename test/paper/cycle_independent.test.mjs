// Intégration : avec le livre principal retiré (CONFIG.mainBook.enabled === false), le cycle horaire produit quand même
// sonar.json, capacity.json et perp_micro_tape.json, et ne réécrit aucun fichier du livre principal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { CONFIG } from "../../lib/paper/config.mjs";

test("cycle --no-net, livre principal retiré : SONAR, frontière de capacité et journal micro écrits", { timeout: 180_000 }, () => {
  assert.equal(CONFIG.mainBook.enabled, false);
  const dir = mkdtempSync(join(tmpdir(), "cycle-"));
  try {
    execFileSync(process.execPath, ["scripts/paper.mjs", "--no-net", "--no-x", "--no-llm", "--no-shadow-grid", `--data=${dir}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const read = (f) => JSON.parse(readFileSync(join(dir, "paper", f), "utf8"));
    const sonar = read("sonar.json"), cap = read("capacity.json"), tape = read("perp_micro_tape.json");
    assert.equal(sonar.version, 1); assert.ok(Array.isArray(sonar.ladders));
    assert.equal(cap.version, 1); assert.ok(Array.isArray(cap.frontier)); assert.equal(cap.tape.needDays, 7);
    assert.equal(tape.version, 2);
    assert.ok(!readFileSync(join(dir, "paper", "perp_micro_tape.json"), "utf8").includes("\n"), "journal écrit sans indentation"); assert.deepEqual(tape.columns.slice(0, 2), ["hourIndex", "openInterestK"]);
    for (const f of ["trades_history.jsonl", "equity_curve.jsonl", "model_votes.jsonl", "metrics.json", "llm_ranking.json"]) assert.equal(existsSync(join(dir, "paper", f)), false, f);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
