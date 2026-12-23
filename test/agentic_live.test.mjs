// Page « Trading agentique » : contrat du résumé public, fraîcheur, maintien, séparation stricte du réel et du fictif, navigation.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { valid, stance, say, freshness, sourceState, ago, LIVE } from "../public/agentic-live.js";
const rd = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8"), S = JSON.parse(rd("public/agentic-status.json")), MIN = 60e3;
test("résumé joint valide, sans adresse, ni titre de dépêche, ni ligne de journal ; aucun gain avant un jour complet", () => {
  assert.ok(valid(S)); assert.doesNotMatch(rd("public/agentic-status.json"), /0x[0-9a-f]{40}|"bids"|"candles"|"prev"|@/i);
  if (S.collector.validDays < 1) assert.ok(S.hypotheses.every((h) => h.books === null));
  assert.ok(!valid({ ...S, kind: "synthetic" })); assert.ok(!valid(null)); assert.ok(!valid({ ...S, collector: {} }));
});
test("maintien : garde la dernière cible ; sans décision, hors marché", () => {
  const d = (target) => ({ target }); assert.deepEqual([stance({ decisions: [d(null), d(-0.5)] }).target, stance({ decisions: [d(null), d(-0.5)] }).hold], [-0.5, true]);
  assert.deepEqual([stance({ decisions: [] }).target, stance({ decisions: [] }).hold], [0, false]); assert.equal(say(null), "Maintien"); assert.equal(say(0), "Hors marché"); assert.match(say(-0.5), /^Vendeur, 50/);
});
test("retard et sources : jamais « reçu » sans heure récente, manquants gardés", () => {
  const t = S.collector.lastTick; assert.equal(freshness(S, t + 20 * MIN).late, false); assert.equal(freshness(S, t + 61 * MIN).late, true); assert.equal(freshness(S, t - 10 * MIN).late, true);
  assert.equal(sourceState({ id: "market", status: "ok", observedAt: 0 }, 3 * 3600e3), "ancien"); assert.equal(sourceState({ id: "market", status: "ok", observedAt: 0 }, MIN), "reçu"); assert.equal(sourceState({ id: "x", status: "manquant", observedAt: null }, 0), "manquant"); assert.equal(ago(null, 0), "jamais reçu");
});
test("la page réelle ne lit aucune trace fictive et les essais se déclarent fictifs ; tous les liens et fichiers existent", () => {
  const live = rd("public/agentic-trading.html") + rd("public/agentic-live.js"), lab = rd("public/agentic-essais.html"), snap = rd("scripts/snapshot.mjs");
  assert.doesNotMatch(live, /demo\.json|agentic-engine|agentic-fusion|innerHTML|method: *"POST"/); assert.match(lab, /Aucun chiffre de cette page ne vient du marché/); assert.match(LIVE, /^https:\/\/raw\.githubusercontent\.com\/eclin-hub\/0xHarpoon\/agentic-public\//);
  for (const m of (live + lab).matchAll(/(?:href|src)="([\w-]+\.(?:html|css|js))/g)) { assert.ok(existsSync(new URL("../public/" + m[1], import.meta.url)), m[1]); if (m[1] !== "index.html") assert.ok(snap.includes(`"${m[1]}"`), "publié : " + m[1]); }
  const ids = [...rd("public/agentic-live.js").matchAll(/\$\("(\w+)"\)/g)].map((m) => m[1]); for (const id of ids) assert.ok(rd("public/agentic-trading.html").includes(`id="${id}"`), id);
});
