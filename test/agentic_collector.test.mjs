// Collecteur Windows et relève d'agent sur le même journal : un seul écrivain, second passage sans effet, aucun modèle appelé.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { append, canon, sha256 } from "../lib/research/sealed_log.mjs";
const SCRIPT = path.resolve(import.meta.dirname, "../scripts/agentic_lab.mjs"), src = readFileSync(SCRIPT, "utf8"), rd = (f) => JSON.parse(readFileSync(new URL("../docs/research/" + f, import.meta.url), "utf8"));
const run = (cmd, dir) => new Promise((ok) => { let out = ""; const c = spawn(process.execPath, [SCRIPT, cmd], { env: { ...process.env, HARPOON_LAB_DIR: dir } }); c.stdout.on("data", (x) => (out += x)); c.on("close", (code) => ok({ code, out: out.trim() })); });
test("passages simultanés après un relevé récent : code 0, « skipped », journal inchangé à l'octet, une ligne d'exécution chacun", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "harpoon-col-")), dir = path.join(root, "agentic"), file = path.join(dir, "journal.jsonl"), now = Date.now();
  try {
    const { mkdirSync } = await import("node:fs"); mkdirSync(dir);
    await append(file, [...["agentic_h1.json", "agentic_h2.json", "agentic_h3.json"].map((f) => ({ type: "registration", at: now, spec: rd(f), specHash: sha256(canon(rd(f))), startAt: now + 9e8 })), { type: "tick", receivedAt: now, market: {}, candles: {}, fundings: {}, macro: {} }]);
    const was = readFileSync(file, "utf8"), R = await Promise.all([run("collect", dir), run("collect", dir), run("collect", dir)]); assert.deepEqual(R.map((r) => r.code), [0, 0, 0]); for (const r of R) assert.match(r.out, /"skipped"/);
    assert.equal(readFileSync(file, "utf8"), was); const L = readFileSync(path.join(root, "collecteur.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); assert.deepEqual(L.map((x) => x.exit), [0, 0, 0]); assert.equal(new Set(L.map((x) => x.pid)).size, 3); assert.ok(!existsSync(file + ".lock"));
    // journal abîmé : aucun ajout, aucune réparation, échec visible
    writeFileSync(file, was.replace('"seq":1', '"seq":7')); const bad = readFileSync(file, "utf8"), b = await run("collect", dir); assert.equal(b.code, 1); assert.match(b.out, /chaîne rompue/); assert.equal(readFileSync(file, "utf8"), bad);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("la collecte n'appelle aucun modèle ; seul le créneau d'agent lance les bras", () => {
  const part = (a, b) => src.slice(src.indexOf(a), src.indexOf(b)), col = part('else if (cmd === "collect")', 'else if (cmd === "arms")'), g = part("async function gather(", "async function creneau("); assert.ok(col.length > 200 && g.length > 200); assert.doesNotMatch(col + g, /\barms\(|ask\(|creneau\(\)|agent_decision/); assert.match(part("async function creneau(", "const publish"), /guard\(arms\)/); assert.doesNotMatch(src, /--force|\+refs\/heads\/agentic-public[^:]|push", "-f/);
});
