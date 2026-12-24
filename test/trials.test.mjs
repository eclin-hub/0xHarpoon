import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parseTrials, auditTrials } from "../lib/research/trials.mjs";
const dir = new URL("../docs/research/", import.meta.url), rows = parseTrials(readFileSync(new URL("essais.jsonl", dir), "utf8")), files = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".json") && !f.endsWith("_result.json")).map((f) => [f, JSON.parse(readFileSync(new URL(f, dir), "utf8"))]).filter(([, j]) => j.id));
test("journal des essais : chaque hypothèse enregistrée y figure, inchangée ; aucune réserve ouverte", () => {
  const a = auditTrials(rows, files); assert.deepEqual(a.bad, []); assert.ok(Object.keys(files).length >= 7 && a.configurations >= 1232); assert.equal(a["réservesOuvertes"], 0); assert.equal(a.inconnues, 3);
});
test("oubli, retouche après enregistrement et ligne incomplète sont vus", () => {
  const f = { "z.json": { id: "Z" } }; assert.match(auditTrials(rows, f).bad[0], /absent/); const h1 = files["agentic_h1.json"]; assert.match(auditTrials(rows, { a: { ...h1, size: 0.6 } }).bad[0], /différent/); const r = rows.find((x) => x.id === h1.id);
  assert.match(auditTrials([...rows, { ...r, empreinte: "autre" }], {}).bad[0], /nouvel identifiant/); assert.match(auditTrials([{ id: "a" }], {}).bad[0], /manque/); assert.ok(auditTrials([{ ...r, configurations: -1 }], {}).bad.length);
});
