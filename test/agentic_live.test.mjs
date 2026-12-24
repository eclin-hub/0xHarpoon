// Page « Trading agentique » : contrat du résumé public, fraîcheur, maintien, séparation stricte du réel et du fictif, navigation.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { valid, validBench, stance, expired, say, freshness, sourceState, ago, riskFree, verdict, liveRows, benchRows, LIVE } from "../public/agentic-live.js";
import { buildBench, replayParts } from "../scripts/agentic_bench.mjs";
const rd = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8"), S = JSON.parse(rd("public/agentic-status.json")), MIN = 60e3;
test("résumé joint valide, sans adresse, ni titre de dépêche, ni ligne de journal ; aucun gain avant un jour complet", () => {
  assert.ok(valid(S)); assert.doesNotMatch(rd("public/agentic-status.json"), /0x[0-9a-f]{40}|"bids"|"candles"|"prev"|@/i);
  if (S.collector.validDays < 1) assert.ok(S.hypotheses.every((h) => h.books === null));
  assert.ok(!valid({ ...S, kind: "synthetic" })); assert.ok(!valid(null)); assert.ok(!valid({ ...S, collector: {} }));
});
test("maintien : garde la dernière cible ; sans décision, hors marché", () => {
  const d = (target) => ({ target }); assert.deepEqual([stance({ decisions: [d(null), d(-0.5)] }).target, stance({ decisions: [d(null), d(-0.5)] }).hold], [-0.5, true]);
  assert.deepEqual([stance({ decisions: [] }).target, stance({ decisions: [] }).hold], [0, false]); assert.equal(say(null), "Maintien"); assert.equal(say(0), "Hors marché"); assert.match(say(-0.5), /^Vendeur 50/);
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
test("tableau comparatif : même durée que le taux sans risque, ND si l'échantillon ou la référence manque, jamais une couleur seule", () => {
  const D = 864e5; assert.ok(Math.abs(riskFree(3.65, 0, 100 * D) - 1) < 1e-12); assert.equal(riskFree(null, 0, D), null); assert.equal(riskFree(3.65, D, D), null);
  assert.deepEqual([verdict({ excess: 5, days: 27, decisions: 99 }).word, verdict({ excess: 5, days: 99, decisions: 29 }).word, verdict({ excess: null, days: 99, decisions: 99 }).cls], ["ND", "ND", "nd"]);
  assert.deepEqual([verdict({ excess: 1, days: 28, decisions: 30 }).cls, verdict({ excess: -1, days: 28, decisions: 30 }).word], ["up", "Derrière"]);
  const books = [{ name: "a", net: 100 }, { name: "toujours acheteur", net: -50 }], s = { ...S, capital: 10000, riskFree: { pct: 3.65 }, collector: { ...S.collector, startAt: 0, lastTick: 100 * D, validDays: 100 }, hypotheses: [{ ...S.hypotheses[0], startAt: 0, books, decisionsCount: 600 }] }, [r] = liveRows(s);
  assert.deepEqual([r.net, Math.round(r.excess * 1e6) / 1e6, r.passive], [1, 0, 1.5]); assert.equal(liveRows({ ...s, riskFree: null })[0].excess, null); assert.equal(liveRows({ ...s, riskFree: null })[0].word, "ND");
  if (S.collector.validDays < 1) for (const x of liveRows(S)) assert.deepEqual([x.net, x.excess, x.passive, x.word], [null, null, null, "ND"]);
});
test("rejeux publiés : recalculés depuis le moteur, fictif toujours étiqueté, N et période présents", () => {
  const B = JSON.parse(rd("public/agentic-bench.json")); assert.ok(validBench(B)); assert.deepEqual(B, buildBench()); assert.ok(!validBench({ schema: 1, groups: [{ kind: "réel", rows: [] }] }));
  for (const g of B.groups) { assert.ok(g.n > 0 && g.period); if (g.kind === "fictif") assert.ok(benchRows(g).every((r) => r.word === "Fictif" && r.cls === "nd") && /fictive/i.test(g.label)); }
  assert.ok(rd("scripts/snapshot.mjs").includes('"agentic-bench.json"'));
});
test("terminal mobile : menu de pages, raccourcis de section et onglets accessibles", () => {
  const core = rd("public/core.js"), html = rd("public/agentic-trading.html"); assert.match(core, /id: ?"pageMenu"|pageMenu/); assert.match(core, /Tout afficher/);
  for (const t of ["decisions", "sources", "comparatif"]) { assert.match(html, new RegExp(`role="tab" id="t-${t}" aria-controls="p-${t}"`)); assert.match(html, new RegExp(`role="tabpanel" id="p-${t}" aria-labelledby="t-${t}"`)); }
});
test("rejeu d'ablation : réserve séparée, réseaux et actualités ND, fictif renvoyé dans l'onglet, aucune couleur sans échantillon", () => {
  const A = JSON.parse(rd("public/agentic-ablation.json")), R = replayParts(A), g = R.groups[0]; assert.equal(g.kind, "rejeu"); assert.equal(g.rows.length, Object.keys(A.history.assets).length); assert.deepEqual(replayParts(null), { groups: [], tables: [] });
  for (const r of g.rows) { const a = Object.values(A.history.assets).find((x) => x.base.net === r.net); assert.ok(Math.abs(r.excess - (a.base.net - a.base.riskFree)) < 1e-9); }
  const t = R.tables.map((x) => x.note).join(" "); assert.match(t, /ND, aucune archive/); assert.match(t, /pas des essais d'agent/); assert.doesNotMatch(JSON.stringify(A), /"candles"|"funding":\[|cache\//); assert.equal(benchRows({ kind: "rejeu", days: 10, rows: [{ excess: 5, decisions: 99 }] })[0].word, "ND"); assert.equal(benchRows({ kind: "rejeu", days: 10, rows: [{ excess: -5, decisions: 99, days: 600 }] })[0].word, "Derrière");
  assert.match(rd("public/agentic-trading.html"), /id="fictive" hidden/);
});
test("ordre expiré : signalé après une heure sans exécution, jamais avant ni sans position connue", () => {
  const h = (position, target = 0.5) => ({ position, decisions: [{ target, at: 0 }] }); assert.equal(expired(h(0), 61 * MIN), true); assert.equal(expired(h(0), 30 * MIN), false); assert.equal(expired(h(0.47), 300 * MIN), false); assert.equal(expired(h(null), 300 * MIN), false); assert.equal(expired(h(0, 0), 300 * MIN), false); assert.equal(expired({ position: 0, decisions: [] }, 300 * MIN), false); assert.equal(expired(h(0, -0.5), 61 * MIN), true);
});
