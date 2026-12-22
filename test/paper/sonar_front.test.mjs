// SONAR v2 côté interface : modèle de présentation (sonar_core.js) sous vm, calque du Cockpit, bloc de Ligues & Labo, fiches Ω.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const rd = (f) => readFileSync(new URL("../../" + f, import.meta.url), "utf8");
const ctx = vm.createContext({}); vm.runInContext(rd("public/sonar_core.js") + "\nglobalThis.C = SonarCore;", ctx);
const SC = ctx.C, J = (x) => JSON.parse(JSON.stringify(x));
const DATA = {
  at: "2026-12-12T00:11:00.000Z", version: 1, model: "SONAR v2",
  ladders: [
    { asset: "BTC", side: "lower", end: "2027-01-01T05:00:00.000Z", days: 20.2, spot: 46000, sigma: 0.99,
      rungs: [{ barrier: 40000, x: 0.1398, mid: 0.34, bid: 0.335, ask: 0.345, spr: 0.01, H: 1.0788, title: "Will Bitcoin dip to $40,000 by December 31, 2026?" },
        { barrier: 35000, x: 0.2733, mid: 0.13, bid: 0.125, ask: 0.135, spr: 0.01 }, { barrier: 30000, x: 0.4274, mid: 0.06, bid: 0.059, ask: 0.061, spr: 0.002 }],
      pairs: [{ innerBarrier: 40000, outerBarrier: 35000, entryCost: 0.96, guaranteedFloorProfit: 0.04 }],
      kou: { lambda: 8.4, eta: 5.2, exactFit: true, admissible: 7 },
      envelope: [{ x: 0.1, lo: 0.4, mid: 0.42, hi: 0.44 }, { x: 0.3, lo: 0.1, mid: 0.11, hi: 0.13 }, { x: 0.5, lo: 0.03, mid: 0.04, hi: 0.05 }],
      audit: { barrier: 30000, bid: 0.059, qKou: 0.05, qKouHi: 0.055, qGbm: 0.03, edge: 0.004, threshold: 0.002, signal: true, reason: null } },
    { asset: "ETH", side: "upper", end: "2026-12-14T05:00:00.000Z", days: 2.2, spot: 1400, sigma: 0.8, rungs: [{ barrier: 1500, x: 0.069, mid: 0.2, spr: 0.01 }], pairs: [] },
  ],
  beta: { BTC: { points: [[1, 2, 0.1, 0, 0, 0]], shifts: [{ t: "2026-12-03T21:45:00.000Z", dir: -1, beta: 1.2, z: -2.3, nis: 14.2, rungs: 5 }, { t: "2026-12-09T10:10:00.000Z", dir: 1, beta: 1.9, z: 1.1, nis: 10.5, rungs: 4 }] } },
  stats: { ladders: 2, rungs: 4, pairs: 1, outerSignals: 1 },
};

test("SonarCore : échelles multi-barrières seulement, H = −ln q, distances au cours, paires et lecture du barreau externe", () => {
  const m = SC.model(DATA);
  assert.equal(m.empty, false); assert.equal(m.ladders.length, 1);                    // l'échelle ETH à un seul barreau est écartée
  const L = m.ladders[0];
  assert.equal(L.assetLabel, "Bitcoin"); assert.match(L.sideLabel, /basses/);
  assert.ok(Math.abs(L.rungs[0].H + Math.log(0.34)) < 1e-12);
  assert.ok(Math.abs(L.rungs[0].dist - (1 - Math.exp(-0.1398))) < 1e-12);           // barrière basse : 1 − e^(−x)
  assert.ok(L.rungs.every((r) => r.Hlo <= r.H && r.H <= r.Hhi));                     // ask → H bas, bid → H haut
  assert.ok(L.env.every((e) => e.Hlo <= e.H && e.H <= e.Hhi));
  assert.match(L.pairs[0].text, /Oui 40\s000 \+ Non 35\s000/); assert.match(L.pairs[0].text, /plancher 0,040/);
  assert.equal(L.audit.tone, "warn"); assert.match(L.audit.text, /surcote/);
  assert.match(L.kou, /λ 8,4 sauts \/ an/);
  assert.ok(Math.abs(SC.dist(Math.log(1.2), "upper") - 0.2) < 1e-12);
  const nc = SC.model({ ...DATA, ladders: [{ ...DATA.ladders[0], audit: { barrier: 30000, reason: "non calibrable", signal: false } }] });
  assert.equal(nc.ladders[0].audit.tone, "muted");
  assert.equal(SC.model(null).empty, true); assert.equal(SC.model({ ladders: "x" }).empty, true);
  assert.deepEqual(J(SC.model(DATA).stats), { ladders: 1, rungs: 3, pairs: 1, outer: 1 });
});

test("SonarCore : bascules confirmées de β̂ par actif et par fenêtre, sens et libellés", () => {
  const all = SC.shifts(DATA, "BTC");
  assert.deepEqual(all.map((s) => s.dir), [-1, 1]); assert.equal(all[0].tone, "down"); assert.match(all[0].label, /tension de queue en hausse/);
  assert.equal(SC.shifts(DATA, "BTC", Date.parse("2026-12-05T00:00:00Z")).length, 1);
  assert.deepEqual(J(SC.shifts(DATA, "ETH")), []); assert.deepEqual(J(SC.shifts(null, "BTC")), []);
  assert.equal(SC.tracks(DATA, "BTC"), true); assert.equal(SC.tracks(DATA, "GOLD"), false);
});

test("Cockpit : calque « Tension de queue SONAR » désactivé par défaut, réservé aux actifs suivis, avec sa fiche Ω", () => {
  const ck = rd("public/cockpit.js");
  assert.match(ck, /ui\.cockpit = \{ asset: "BTC", days: 7, sonar: false,/);
  assert.match(ck, /get\("sonar\.json"\)/);
  assert.match(ck, /SonarCore\.tracks\(D\.sonar, asset\(\)\[0\]\)/); assert.match(ck, /disabled: ok \? null : true/);
  assert.match(ck, /if \(sonarOn\(\)\) for \(const s of SonarCore\.shifts\(D\.sonar, key, t0, t1\)\)/);
  assert.match(ck, /Greek\.omega\("sonar_kalman"\)/);
  for (const l of ["Actualités", "Grands comptes & flux", "Macro & CFTC"]) assert.ok(ck.includes(l));   // les trois calques de catalyseurs restent
});

test("Ligues & Labo : bloc d'audit d'échelles intégré sous les ligues (pas de nouvel onglet), fichier publié, scripts chargés", () => {
  const main = rd("public/main.js"), core = rd("public/core.js"), idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs"), store = rd("lib/paper/store.mjs"), view = rd("public/sonar.js");
  assert.match(main, /fold\("ligues", "sonar", \["Audit d'échelles · SONAR v2", Greek\.row\(\["Inclusion", "sonar_pairs"\], \["Kou-Wang", "sonar_kou"\], \["OU-Kalman · NIS", "sonar_kalman"\]\)\]/);
  assert.doesNotMatch(core, /id: "sonar"/);                                                // aucune route ni aucun espace ajouté
  assert.ok(idx.indexOf("sonar_core.js") < idx.indexOf("sonar.js\"") && idx.indexOf("sonar.js\"") < idx.indexOf("main.js"));
  assert.match(snap, /"live_feed\.js", "sonar_core\.js", "sonar\.js"/);
  assert.match(store, /sonar: "sonar\.json"/); assert.match(store, /"shadow_opt\.json", "sonar\.json"/);
  assert.match(view, /spread ≤ 0,04/); assert.doesNotMatch(view, /localStorage/);
  assert.match(view, /replaceChildren\(\.\.\.\[[\s\S]*\]\.filter\(Boolean\)\)/);                        // sans fichier : pas de texte « null »
  assert.match(rd("scripts/paper.mjs"), /try \{ sonar = sonarScan\(\{ pmHistory: pmHist, pmMarkets: pmi\.cache, series: live\.series, now \}\); \} catch/);
});

test("fiches Ω SONAR : trois blocs (mécanisme, lecture et seuils chiffrés, piège) ; tiroirs sans persistance", () => {
  const c = vm.createContext({}); vm.runInContext(rd("public/greek_text.js") + "\nglobalThis.G = GreekText;", c);
  const O = c.G.omega;
  for (const [k, title] of [["sonar_pairs", "Arbitrage d'inclusion sur barrières"], ["sonar_kou", "Modèle de premier passage de Kou-Wang"], ["sonar_kalman", "Filtre OU-Kalman & test NIS"]]) {
    assert.equal(O[k].title, title);
    for (const part of ["mech", "read", "trap"]) assert.ok(O[k][part]?.length > 150, `${k}.${part}`);
    assert.match(O[k].read, /\d/);                                                          // seuils chiffrés
  }
  assert.match(O.sonar_kalman.read, /au-delà de 9/); assert.match(O.sonar_pairs.read, /2 × frais/); assert.match(O.sonar_kou.trap, /log-concave/);
  assert.doesNotMatch(rd("public/greek.js"), /localStorage|sessionStorage/);
});
