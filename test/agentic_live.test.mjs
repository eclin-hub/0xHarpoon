// Page « Trading agentique » : contrat du résumé public, fraîcheur, maintien, séparation stricte du réel et du fictif, navigation.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { valid, validBench, stance, expired, say, freshness, sourceState, ago, riskFree, accrued, lapsed, sourceFacts, verdict, liveRows, benchRows, LIVE } from "../public/agentic-live.js";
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
  assert.equal(sourceState({ id: "market", status: "ok", observedAt: 0 }, 3 * 3600e3), "ancien"); assert.equal(sourceState({ id: "market", status: "ok", observedAt: 0 }, MIN), "flux lu"); assert.equal(sourceState({ id: "x", status: "manquant", observedAt: null }, 0), "manquant"); assert.equal(ago(null, 0), "jamais reçu");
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
  const books = [{ name: "a", net: 100 }, { name: "toujours acheteur", net: -50 }], s = { ...S, capital: 10000, riskFree: { ledger: [{ from: 0, pct: 3.65 }], seenAt: 100 * D }, collector: { ...S.collector, startAt: 0, lastTick: 100 * D, validDays: 100 }, hypotheses: [{ ...S.hypotheses[0], startAt: 0, reference: { at: 0, net: 0 }, books, decisionsCount: 600 }] }, [r] = liveRows(s);
  assert.deepEqual([r.net, Math.round(r.excess * 1e6) / 1e6, r.passive], [1, 0, 1.5]); assert.equal(liveRows({ ...s, riskFree: null })[0].excess, null); assert.equal(liveRows({ ...s, riskFree: null })[0].word, "ND");
  if (S.collector.validDays < 1) for (const x of liveRows(S)) assert.deepEqual([x.net, x.excess, x.passive, x.word], [null, null, null, "ND"]);
});
test("rejeux publiés : recalculés depuis le moteur, fictif toujours étiqueté, N et période présents", () => {
  const B = JSON.parse(rd("public/agentic-bench.json")); assert.ok(validBench(B)); assert.deepEqual(B, buildBench()); assert.ok(!validBench({ schema: 1, groups: [{ kind: "réel", rows: [] }] }));
  for (const g of B.groups) { assert.ok(g.n > 0 && g.period); if (g.kind === "fictif") assert.ok(benchRows(g).every((r) => r.word === "Fictif" && r.cls === "nd") && /fictive/i.test(g.label)); }
  assert.ok(rd("scripts/snapshot.mjs").includes('"agentic-bench.json"'));
});
test("terminal mobile : menu de pages, raccourcis de section et onglets accessibles", () => {
  const nav = rd("public/nav.js"), html = rd("public/agentic-trading.html"); assert.match(nav, /id: "pageMenu"/); assert.match(html, /data-shell="agentic-trading.html"/); assert.match(rd("public/core.js"), /Tout afficher/);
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
test("taux sans risque daté : le dernier taux ne réécrit jamais le passé ; non couvert ou périmé, ND", () => {
  const D = 864e5, mk = (ledger, o = {}) => liveRows({ ...S, capital: 10000, riskFree: ledger && { ledger, seenAt: 28 * D }, collector: { ...S.collector, startAt: 0, lastTick: 28 * D, validDays: 28 }, hypotheses: [{ ...S.hypotheses[0], startAt: 0, reference: { at: 0, net: 0 }, books: [{ name: "a", net: 35 }], decisionsCount: 30, ...o }] })[0];
  // cas signalé : +0,350 % sur 28 jours ; un taux connu au départ décide seul du mot, un taux reçu à la fin ne le renverse pas
  const four = mk([{ from: 0, pct: 4 }]), five = mk([{ from: 0, pct: 5 }]), late = mk([{ from: 0, pct: 4 }, { from: 28 * D - 1, pct: 5 }]); assert.deepEqual([four.word, five.word, late.word], ["Devant", "Derrière", "Devant"]); assert.ok(Math.abs(four.excess - 0.04315) < 1e-5 && Math.abs(five.excess + 0.03356) < 1e-5 && Math.abs(late.excess - four.excess) < 1e-6);
  assert.ok(Math.abs(accrued({ ledger: [{ from: 0, pct: 4 }, { from: 14 * D, pct: 5 }], seenAt: 28 * D }, 0, 28 * D) - (4.5 * 28) / 365) < 1e-12);
  for (const r of [mk(null), mk([]), mk([{ from: D, pct: 4 }]), mk([{ from: 0, pct: NaN }]), mk([{ from: 0, pct: 4 }, { from: 0, pct: 5 }]), mk([{ from: 0, pct: 4 }], { reference: null })]) assert.deepEqual([r.excess, r.word, r.cls], [null, "ND", "nd"]);
  assert.equal(accrued({ ledger: [{ from: 0, pct: 4 }], seenAt: 0 }, 0, 28 * D), null); assert.equal(liveRows({ ...S, riskFree: { pct: 4 } })[0].word, "ND");
  // gain et taux partent du même relevé : ce qui précède ne compte dans aucun des deux
  assert.ok(Math.abs(mk([{ from: 0, pct: 0 }], { reference: { at: D, net: 35 } }).excess) < 1e-12);
});
test("source : heure absente ou future, jamais lue ; flux, événement et usage distincts", () => {
  const now = 1e12, st = (o) => sourceState({ id: "fed", status: "ok", ...o }, now); assert.deepEqual([st({}), st({ observedAt: null }), st({ observedAt: NaN }), st({ observedAt: "hier" }), st({ observedAt: now + 6 * MIN }), st({ observedAt: now }), sourceState({}, now)], ["sans heure", "sans heure", "sans heure", "sans heure", "heure future", "flux lu", "manquant"]);
  assert.deepEqual(sourceFacts({ lastEventAt: now - 50 * 3600e3, eligible: 0, used: 0, usedSlot: now }, now), ["dernier événement il y a 2 jours", "0 éligible au dernier créneau", "aucun remis à un décideur"]);
  assert.deepEqual(sourceFacts({ used: 0, usedSlot: null }, now), ["jamais utilisé pour décider"]); assert.match(sourceFacts({ lastEventAt: now + 3600e3 }, now)[0], /future/); assert.deepEqual(sourceFacts({ eligible: 3, used: 2 }, now), ["3 éligibles au dernier créneau", "2 remis à un décideur"]);
});
test("historique : un ordre expiré reste marqué après une nouvelle décision", () => {
  const old = { target: 0.5, at: 0, fate: "expiré" }, h = { position: 0, decisions: [{ target: 0, at: 1, fate: "inchangé" }, old, { target: null, at: 0, fate: "maintien" }] }; assert.deepEqual(h.decisions.map((d) => lapsed(h, d, 300 * MIN)), [false, true, false]);
  const bare = { target: 0.5, at: 0 }; assert.equal(lapsed({ position: 0, decisions: [bare] }, bare, 61 * MIN), true);
});
