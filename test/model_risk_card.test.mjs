// Carte de risque de modèle : hypothèse → cohorte → coûts → décision (lib/model_risk_card.mjs, scripts/model_risk_card.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCard, buildCohort, attachCosts, cohortProfitFactors, closeOf, lineCost, normTime, renderCard, validateHypothesis, DECISIONS, WARNINGS } from "../lib/model_risk_card.mjs";
import { pocketVerdict } from "../lib/paper/verdict.mjs";

const NC = DECISIONS.NON_CONCLUANT, DESC = DECISIONS.DESCRIPTIF;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const H = 3600e3, T0 = Date.UTC(2026, 10, 1), near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
// n trades perp « hl » à coûts journalisés : brut ~ N(grossMu, sd), coût fixe ; pnl = net (convention du simulateur)
function book(seed, n, grossMu, sd, cost, { T = "BTC", id = "T" } = {}) {
  const r = rng(seed), g = () => sd * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  return Array.from({ length: n }, (_, i) => { const gross = grossMu + g(), tOpen = T0 + i * 6 * H;
    return { id: `${id}${i}`, T, venue: "hl", side: "long", entry: 100, exit: 101, pnl: gross - cost, fees: cost * 0.6, exec: cost * 0.4, tOpen, tClose: tOpen + 3 * H }; });
}
const WIN = { from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" };
const hyp = (over = {}) => ({ id: "H-test", statement: "Les longs BTC de novembre gagnent après coûts.", filter: { symbols: ["BTC"], side: "long", ...WIN }, ...over });
const line = (id, pnl, fees, exec, h, extra = {}) => ({ id, T: "BTC", side: "long", pnl, fees, exec, tClose: T0 + h * H, ...extra });
const pmNoCost = (id, day) => ({ id, T: "PM:0xabc|Yes", side: "long", entry: 0.4, exit: 0.6, pnl: 50, tClose: Date.UTC(2026, 10, day) });
const FX = (f) => fileURLToPath(new URL(`./fixtures/model_risk/${f}`, import.meta.url));
const fx = (f) => JSON.parse(readFileSync(FX(f), "utf8"));
const CLI = fileURLToPath(new URL("../scripts/model_risk_card.mjs", import.meta.url));

test("PF brut et PF net : même cohorte, valeurs à la main, trades hors cohorte sans effet", () => {
  const cohortTrades = [line("a", 10, 2, 1, 1), line("b", -8, 2, 1, 2), line("c", -1, 2, 1, 3), line("d", 4, 2, 1, 4)]; // bruts 13, −5, 2, 7
  const noise = [line("avant", 1e6, 0, 0, -1), { ...line("eth", -1e6, 0, 0, 1), T: "ETH" }, { ...line("short", 1e6, 0, 0, 1), side: "short" }, { id: "ouvert", T: "BTC", side: "long", tOpen: T0 }];
  const card = buildCard([...noise, ...cohortTrades], hyp({ minTrades: 1 }));
  assert.equal(card.decision, DESC);
  assert.deepEqual(card.cohort.ids, ["a", "b", "c", "d"]);
  assert.deepEqual(card.cohort.excluded, { nonClos: 1, horsFenetre: 1, autreActif: 1, autreSens: 1 });
  assert.ok(near(card.metrics.pfGross, 22 / 5, 1e-4)); assert.ok(near(card.metrics.pfNet, 14 / 9, 1e-4));
  assert.ok(near(card.metrics.grossUsd - card.metrics.feesUsd - card.metrics.execUsd, card.metrics.netUsd, 1e-3));
  const cohort = buildCohort([...cohortTrades, ...noise], hyp().filter), costs = attachCosts(cohort), pf = cohortProfitFactors(costs.legs);
  assert.deepEqual(pf.refs, cohort.ids);                                   // les deux PF portent sur la même liste
  assert.ok(near(pf.pfGross, 22 / 5)); assert.ok(near(pf.pfNet, 14 / 9));
  for (const l of costs.legs) assert.ok(near(l.gross - l.fees - l.exec, l.net));
  const reversed = buildCard([...cohortTrades].reverse(), hyp({ minTrades: 1 }));
  assert.equal(reversed.cohort.fingerprint, card.cohort.fingerprint); assert.deepEqual(reversed.metrics, card.metrics);
});

test("carte descriptive par défaut : constat, aucune promotion, aucune certification ni projection", () => {
  const strong = buildCard(book(15, 80, 60, 40, 10), hyp({ minNetPF: 1.2 }));
  assert.equal(strong.decision, DESC); assert.equal(strong.diagnostic, null);
  assert.match(strong.reason, /^PF net \d+,\d{3} ≥ seuil 1,20 sur cette cohorte \(description, pas une preuve\) ; aucune promotion$/);
  assert.match(buildCard(book(11, 60, -5, 20, 2), hyp()).observation, /^perd avant coûts sur la cohorte : PF brut 0,\d{3} < 1$/);
  const eaten = buildCard(book(12, 60, 6, 10, 30), hyp());
  assert.equal(eaten.decision, DESC); assert.match(eaten.observation, /^gagne avant coûts, perd après : PF brut \d+,\d{3}, PF net 0,\d{3} < 1$/);
  assert.match(buildCard(book(15, 80, 60, 40, 10), hyp({ minNetPF: 1e6 })).observation, /sous le seuil déclaré 1000000,00$/);
  assert.equal(buildCard(book(13, 12, 60, 25, 10), hyp()).reason, "échantillon insuffisant : 12 / 30 trades");
  assert.match(buildCard(book(16, 10, 60, 20, 10, { T: "ETH" }), hyp()).reason, /^cohorte vide/);
  assert.deepEqual(Object.values(DECISIONS).sort(), ["DESCRIPTIF_SANS_PROMOTION", "NON_CONCLUANT"]);
  for (const c of [strong, eaten, buildCard(fx("trades.json"), fx("hypothesis.json"), { diagnosticSequence: true })]) {
    const md = renderCard(c).split("### Avertissements")[0];             // les avertissements disent justement « ne vaut certification »
    assert.doesNotMatch(md, /validée|VALIDEE|FILTRE_PAPIER|certifi|prouvé|trades de plus|pour trancher|E\(0\)/i);
  }
});

test("diagnostic séquentiel : explicite, exploratoire, sans effet sur la décision", () => {
  const b = book(15, 80, 60, 40, 10), plain = buildCard(b, hyp()), diag = buildCard(b, hyp(), { diagnosticSequence: true });
  assert.equal(diag.decision, plain.decision); assert.equal(diag.reason, plain.reason);
  assert.equal(diag.diagnostic.kind, "séquence de confiance exploratoire"); assert.match(diag.diagnostic.note, /sans garantie nominative/);
  assert.ok(!("tradesToCertify" in diag.diagnostic) && !("status" in diag.diagnostic));
  const v = pocketVerdict(b);                                               // même porte que le verdict existant, inchangé
  assert.equal(diag.diagnostic.lowBp, v.csLowBp); assert.equal(diag.diagnostic.highBp, v.csHighBp);
  assert.match(renderCard(diag), /Diagnostic séquentiel \(exploratoire, diagnostic sans garantie nominative/);
  assert.match(buildCard([pmNoCost("p", 3)], hyp({ filter: null }), { diagnosticSequence: true }).diagnostic.skipped, /non concluante/);
});

test("QA : 100 copies d'un même trade économique + une petite perte → abstention, pas de déduplication", () => {
  const trades = fx("qa/dup_signature.json"), h = fx("qa/hypothesis_qa.json");
  assert.equal(new Set(trades.map((t) => t.id)).size, 101);               // identifiants tous distincts
  const card = buildCard(trades, h, { diagnosticSequence: true });
  assert.equal(card.decision, NC);
  assert.match(card.reason, /^signatures économiques dupliquées : 1 groupe\(s\), 99 ligne\(s\) en surplus .* aucune déduplication silencieuse, aucune métrique$/);
  assert.equal(card.metrics, null); assert.equal(card.cohort.n, 101); assert.equal(card.cohort.duplicateSignatures[0].length, 100);
  assert.ok(card.diagnostic.skipped);
  // la porte existante, appliquée telle quelle, aurait « gagné » : c'est le défaut que la carte doit bloquer
  assert.equal(pocketVerdict(trades).promotable, true);
  // signature = actif, sens, clôture normalisée, prix, quantité, PnL : un seul champ différent suffit à distinguer
  const distinct = trades.map((t, k) => ({ ...t, exit: 101 + k * 1e-4 }));
  assert.equal(buildCohort(distinct, h.filter).duplicateSignatures.length, 0);
});

test("QA : plusieurs trades à la même clôture → signalés, carte descriptive, diagnostic refusé", () => {
  const card = buildCard(fx("qa/shared_close.json"), fx("qa/hypothesis_qa.json"), { diagnosticSequence: true });
  assert.equal(card.decision, DESC); assert.equal(card.cohort.n, 37); assert.equal(card.cohort.distinctCloses, 35);
  assert.equal(card.cohort.sharedCloses.length, 1); assert.deepEqual(card.cohort.sharedCloses[0].refs, ["S000", "SC1", "SC2"]);
  assert.match(card.diagnostic.skipped, /^2 ligne\(s\) partagent une clôture avec une autre : observations non indépendantes/);
  assert.match(renderCard(card), /Clôtures partagées \(observations non indépendantes\) : 2026-11-01T06:00:00\.000Z × 3/);
});

test("QA : clôtures normalisées, contradiction et fuseau implicite refusés", () => {
  assert.deepEqual(normTime("2026-11-10"), { ms: Date.UTC(2026, 10, 10) });            // date civile : minuit UTC
  assert.deepEqual(normTime("2026-11-10T12:00:00+02:00"), { ms: Date.UTC(2026, 10, 10, 10) });
  assert.match(normTime("2026-11-10T12:00:00").error, /^fuseau implicite/);
  assert.match(normTime("2026-11-10 12:00").error, /^fuseau implicite/);
  assert.match(normTime("10/11/2026").error, /^date illisible/); assert.match(normTime(true).error, /^date illisible/);
  assert.deepEqual(closeOf({ tClose: "2026-11-10T12:00:00Z", closedAt: Date.UTC(2026, 10, 10, 12) }), { ms: Date.UTC(2026, 10, 10, 12) });
  assert.match(closeOf({ tClose: "2026-11-10T12:00:00Z", closedAt: "2026-11-10T13:00:00Z" }).error, /^clôtures contradictoires/);

  const h = fx("qa/hypothesis_qa.json");
  const conflict = buildCard(fx("qa/close_conflict.json"), h);
  assert.equal(conflict.decision, NC); assert.match(conflict.reason, /S010 — clôtures contradictoires \(tClose 2026-11-04T14:00:00\.000Z ≠ closedAt 2026-11-04T15:00:00\.000Z\)/);
  const naive = buildCard(fx("qa/implicit_zone.json"), h);
  assert.equal(naive.decision, NC); assert.match(naive.reason, /S010 — tClose : fuseau implicite/);
  // ISO à fuseau explicite (et closedAt cohérent) : même cohorte, mêmes métriques et même diagnostic qu'en ms
  const isoTrades = fx("qa/iso_close.json"), msTrades = isoTrades.map(({ closedAt, ...t }) => ({ ...t, tClose: Date.parse(t.tClose) }));
  const a = buildCard(isoTrades, h, { diagnosticSequence: true }), b = buildCard(msTrades, h, { diagnosticSequence: true });
  assert.equal(a.decision, DESC); assert.deepEqual(a.cohort.ids, b.cohort.ids); assert.deepEqual(a.metrics, b.metrics); assert.deepEqual(a.diagnostic, b.diagnostic);
  assert.ok(Number.isFinite(a.diagnostic.lowBp));                          // la porte a bien reçu des clôtures numériques
  // hypothèse : bornes de fenêtre soumises à la même règle
  assert.ok(validateHypothesis(hyp({ filter: { from: "2026-11-01T00:00:00" } }))[0].startsWith("filter.from : fuseau implicite"));
});

test("QA : filter null normalisé (aucune TypeError), filtre non objet refusé", () => {
  const h = fx("qa/hypothesis_null_filter.json");
  assert.equal(h.filter, null); assert.deepEqual(validateHypothesis(h), []);
  const card = buildCard(book(18, 5, 60, 40, 10), h);
  assert.deepEqual(card.hypothesis.filter, {}); assert.equal(card.cohort.n, 5); assert.equal(card.decision, DESC);
  assert.deepEqual(buildCohort(book(18, 5, 60, 40, 10), null).ids, card.cohort.ids);
  assert.match(renderCard(card), /actifs tous · sens tous · clôture dans \[−∞ ; \+∞\[/);
  for (const filter of ["BTC", 3, ["BTC"]]) assert.ok(validateHypothesis(hyp({ filter })).includes("filter doit être un objet (ou null)"));
});

test("coûts manquants : non concluant, aucun PF, alors que le verdict existant conclurait", () => {
  const perps = book(7, 60, 60, 25, 10), withHole = [...perps, pmNoCost("pm-sans-cout", 20)];
  const card = buildCard(withHole, hyp({ filter: WIN }));
  assert.equal(card.decision, NC); assert.match(card.reason, /^coûts manquants pour 1 trade\(s\) sur 61 \(pm-sans-cout — provenance inconnue/);
  assert.equal(card.metrics, null); assert.ok(near(card.costs.coverage, 60 / 61, 1e-4));
  const legacy = pocketVerdict(withHole);                                   // contraste : 60 trades jugés sur 61
  assert.equal(legacy.n, 60); assert.equal(legacy.trades, 61); assert.equal(legacy.promotable, true);
  assert.equal(buildCard(perps, hyp()).decision, DESC);
  const stripped = withHole.map(({ fees, exec, ...t }) => t);               // la cohorte ne dépend pas des coûts
  assert.equal(buildCard(stripped, hyp({ filter: { ...WIN, symbols: ["BTC", "PM:0xabc|Yes"] } })).cohort.fingerprint, card.cohort.fingerprint);
  assert.equal(buildCard([...perps.slice(0, 40), { ...perps[40], exec: undefined }], hyp()).decision, NC);
});

test("provenance et validité des coûts : perp « hl » seul reconstitué ; négatif ou non fini → non concluant", () => {
  const priced = { id: "p", T: "BTC", side: "long", entry: 100, exit: 110, qty: 2, pnl: 19.853, tClose: T0 + H };
  assert.equal(lineCost({ ...priced, venue: "hl" }).src, "estimé (simulateur hl)");
  assert.equal(lineCost(priced).problem, "manquant"); assert.equal(lineCost({ ...priced, T: "XAU", venue: "cme" }).problem, "manquant");
  assert.equal(lineCost({ id: "q", venue: "hl", pnl: 3, tClose: T0 }).problem, "manquant");
  assert.match(buildCard([{ ...priced, T: "XAU" }], hyp({ filter: WIN, minTrades: 1 })).reason, /provenance inconnue/);
  const base = book(8, 40, 60, 25, 10);
  for (const bad of [{ fees: -1 }, { exec: -0.01 }, { fees: NaN }, { exec: Infinity }, { fees: "3" }]) {
    const card = buildCard([...base.slice(0, 39), { ...base[39], ...bad }], hyp());
    assert.equal(card.decision, NC, JSON.stringify(bad)); assert.match(card.reason, /^coûts invalides pour 1 trade\(s\) sur 40 \(T39 — coût (négatif|non fini ou malformé)\)/);
    assert.equal(card.metrics, null);
  }
});

test("identifiants : manquant refusé (aucun #i), doublons → aucune métrique", () => {
  const b = book(9, 40, 60, 25, 10);
  for (const id of [undefined, null, "", "  ", 1.5, {}]) {
    const card = buildCard([...b.slice(0, 39), { ...b[39], id }], hyp());
    assert.equal(card.decision, NC); assert.match(card.reason, /^identifiant manquant pour 1 ligne\(s\) de la cohorte \(ligne 39\)/);
    assert.equal(card.cohort.fingerprint, null); assert.equal(card.metrics, null);
    assert.ok(!card.cohort.ids.some((x) => /^#/.test(String(x))));
  }
  const dup = buildCard([...b, { ...b[3], tClose: b[3].tClose + 1 }], hyp(), { diagnosticSequence: true });
  assert.equal(dup.decision, NC); assert.match(dup.reason, /^identifiants en double dans la cohorte \(T3\) : aucune métrique$/);
  assert.equal(dup.metrics, null); assert.ok(dup.diagnostic.skipped);
  assert.equal(buildCard([...b.slice(0, 39), { ...b[39], id: 7 }], hyp()).cohort.missingIds.length, 0);
});

test("lignes closes malformées : non concluant, pas une simple exclusion", () => {
  const b = book(10, 40, 60, 25, 10);
  const cases = [[{ pnl: NaN }, /PnL non fini ou malformé/], [{ pnl: "12.5" }, /PnL non fini ou malformé \("12.5"\)/], [{ pnl: null }, /PnL non fini ou malformé \(null\)/],
    [{ pnl: Infinity }, /PnL non fini/], [{ tClose: "pas une date" }, /tClose : date illisible/], [{ tClose: undefined }, /clôture absente/]];
  for (const [patch, why] of cases) {
    const card = buildCard([...b.slice(0, 39), { ...b[39], ...patch }], hyp());
    assert.equal(card.decision, NC, JSON.stringify(patch)); assert.match(card.reason, /^1 ligne\(s\) close\(s\) malformée\(s\) : T39 — /); assert.match(card.reason, why);
    assert.equal(card.metrics, null);
  }
  const open = buildCard([...b, { id: "o", T: "BTC", side: "long", tOpen: T0 }], hyp());
  assert.equal(open.decision, DESC); assert.equal(open.cohort.excluded.nonClos, 1);
  assert.equal(buildCard([...b, { id: "e", T: "ETH", side: "long", pnl: NaN, tClose: T0 }], hyp()).decision, DESC); // hors filtre actif
  assert.equal(buildCard([...b, null], hyp()).decision, NC);
});

test("PF sans perte : non estimable ; PnL brut nul : flat, sans évidence", () => {
  const card = buildCard(book(17, 40, 60, 20, 10), hyp());                // aucun trade perdant
  assert.equal(card.metrics.pfGross, null); assert.equal(card.metrics.pfGrossNote, "non estimable : aucune perte");
  assert.equal(card.metrics.pfNetNote, "non estimable : aucune perte");
  assert.equal(card.decision, DESC); assert.equal(card.reason, "PF brut non estimable : aucune perte ; aucune promotion");
  assert.match(renderCard(card), /\| PF \| non estimable : aucune perte \| non estimable : aucune perte \|/);
  const zero = Array.from({ length: 40 }, (_, i) => line(`z${i}`, -1, 0.6, 0.4, i + 1));     // brut 0 partout
  assert.equal(buildCard(zero, hyp()).observation, "flat, sans évidence : PnL brut cumulé nul sur la cohorte");
  const balanced = Array.from({ length: 40 }, (_, i) => line(`s${i}`, (i % 2 ? 5 : -5) - 1, 0.6, 0.4, i + 1));
  const c1 = buildCard(balanced, hyp());
  assert.match(c1.observation, /^flat, sans évidence/); assert.doesNotMatch(c1.reason, /perd avant coûts/);
});

test("hypothèse : capital et seuils finis, typés ; validation avant tout calcul", () => {
  assert.deepEqual(validateHypothesis(hyp()), []);
  assert.deepEqual(validateHypothesis(null), ["hypothèse absente"]);
  for (const capital of [-1, 0, -0, NaN, Infinity, "10000"]) assert.ok(validateHypothesis(hyp({ capital })).includes("capital doit être un nombre fini > 0"), String(capital));
  for (const minNetPF of [0, -1, NaN, Infinity, "1.1", true]) assert.ok(validateHypothesis(hyp({ minNetPF })).includes("minNetPF doit être un nombre fini > 0"), String(minNetPF));
  for (const minTrades of [0, -3, 2.5, Infinity, NaN, "30"]) assert.ok(validateHypothesis(hyp({ minTrades })).includes("minTrades doit être un entier ≥ 1"), String(minTrades));
  const errs = validateHypothesis({ id: "", filter: { from: "2026-12-01", to: "2026-11-01", side: "both", symbols: [] } });
  for (const e of ["id manquant", "énoncé manquant", "fenêtre vide (from ≥ to)", "filter.side doit valoir long ou short", "filter.symbols doit être une liste non vide de chaînes"]) assert.ok(errs.includes(e), e);
  assert.ok(validateHypothesis(hyp({ filter: { from: "pas une date" } }))[0].startsWith("filter.from : date illisible"));
  assert.throws(() => buildCard([], hyp({ capital: 0 })), /^Error: hypothèse invalide : capital doit être un nombre fini > 0$/);
});

test("rendu : quatre sections dans l'ordre, avertissements, déterministe", () => {
  const md = renderCard(buildCard(book(17, 40, 30, 60, 10), hyp()));
  const idx = ["## 1. Hypothèse", "## 2. Cohorte", "## 3. Coûts", "## 4. Décision", "### Avertissements"].map((h) => md.indexOf(h));
  assert.ok(idx.every((i, k) => i > 0 && (k === 0 || i > idx[k - 1])));
  assert.match(md, /\| PF \| \d+,\d{3} \| \d+,\d{3} \|/);
  for (const w of WARNINGS) assert.ok(md.includes(w));
  for (const k of [/performance live/, /Historique non contrôlé/, /Cohorte répétée/, /Dépendance/, /Faux positifs/]) assert.match(md, k);
  assert.equal(renderCard(buildCard(book(17, 40, 30, 60, 10), hyp())), md);
});

test("CLI : démo reproductible, fixtures QA, JSON, diagnostic explicite, code 2 sur hypothèse invalide", () => {
  const run = (...a) => execFileSync(process.execPath, [CLI, ...a], { encoding: "utf8" });
  const a = run("--demo");
  assert.equal(a, run("--demo"));
  assert.match(a, /^# Carte de risque de modèle — H1-perp-long-novembre\n\n\*\*Décision : DESCRIPTIF_SANS_PROMOTION\*\* — PF net 2,034 ≥ seuil 1,10 sur cette cohorte/);
  assert.match(a, /70 trade\(s\) · 70 clôture\(s\) distincte\(s\) · empreinte `[0-9a-f]{16}`/);
  assert.doesNotMatch(a, /Diagnostic/);
  assert.match(run("--demo", "--diagnostic-sequence"), /Diagnostic séquentiel \(exploratoire/);
  assert.match(run(`--trades=${FX("qa/dup_signature.json")}`, `--hypothesis=${FX("qa/hypothesis_qa.json")}`), /\*\*Décision : NON_CONCLUANT\*\* — signatures économiques dupliquées/);
  assert.match(run(`--trades=${FX("trades.json")}`, `--hypothesis=${FX("qa/hypothesis_null_filter.json")}`), /\*\*Décision : NON_CONCLUANT\*\* — coûts manquants pour 3 trade\(s\) sur 79/);

  const dir = mkdtempSync(join(tmpdir(), "mrc-"));
  try {
    const pm = run(`--trades=${FX("trades.json")}`, `--hypothesis=${FX("hypothesis_pm.json")}`, `--json=${join(dir, "c.json")}`, `--out=${join(dir, "c.md")}`);
    assert.match(pm, /\*\*Décision : NON_CONCLUANT\*\* — coûts manquants pour 3 trade\(s\) sur 3/);
    assert.equal(readFileSync(join(dir, "c.md"), "utf8"), pm);
    const j = JSON.parse(readFileSync(join(dir, "c.json"), "utf8"));
    assert.equal(j.decision, "NON_CONCLUANT"); assert.equal(j.metrics, null); assert.deepEqual(j.costs.missing.map((x) => x.ref), ["PM0", "PM1", "PM2"]);
    for (const [name, h] of [["bad.json", { id: "x", statement: "s", filter: { side: "sideways" } }], ["cap.json", { id: "x", statement: "s", capital: -5 }], ["tz.json", { id: "x", statement: "s", filter: { to: "2026-12-01T00:00" } }]]) {
      writeFileSync(join(dir, name), JSON.stringify(h));
      const bad = spawnSync(process.execPath, [CLI, `--trades=${FX("trades.json")}`, `--hypothesis=${join(dir, name)}`], { encoding: "utf8" });
      assert.equal(bad.status, 2, name); assert.match(bad.stderr, /hypothèse invalide : /); assert.equal(bad.stdout, "");
    }
    assert.equal(spawnSync(process.execPath, [CLI], { encoding: "utf8" }).status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("QA: reject impossible calendar dates and out-of-range UTC timestamps", () => {
  for (const value of ["2026-02-30", "2026-02-30T12:00Z", "2026-11-01T24:00Z", 8.65e15, 123.5]) {
    assert.ok(normTime(value).error, String(value));
    const card = buildCard([{ id: "bad", pnl: 1, tClose: value, closedAt: "2026-11-02" }], hyp({filter: null}));
    assert.equal(card.decision, NC);
    assert.equal(card.metrics, null);
  }
  assert.equal(normTime("2024-02-29T18:00+02:00").ms, Date.UTC(2024, 1, 29, 16));
});

test("QA: cohort grouping retains the real shared close even with bad duplicate IDs", () => {
  const cohort = buildCohort([line("D", 10, 0, 0, 1), line("D", 11, 0, 0, 2), line("X", -1, 0, 0, 2)]);
  assert.deepEqual(cohort.sharedCloses, [{ at: new Date(T0 + 2 * H).toISOString(), refs: ["D", "X"] }]);
  assert.deepEqual(cohort.duplicates, ["D"]);
});
