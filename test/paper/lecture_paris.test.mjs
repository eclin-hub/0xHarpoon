// Lecture des paris à seuil : cas réels relevés dans les fichiers publiés (contre-expertise du 23/12/2026).
import test from "node:test";
import assert from "node:assert/strict";
import { parseThreshold, dateFromTitle, probHL, analyzeMarket, crossVenueCandidates } from "../../lib/paper/cross_venue.mjs";
import { yesKind, candidateDirection } from "../../lib/paper/direction.mjs";
import { marketDirection } from "../../lib/topics.mjs";

const NOW = Date.UTC(2026, 11, 22, 12), D = 86400e3;
const series = (S) => { const t = [], c = []; for (let i = 400; i >= 0; i--) { t.push(NOW - i * 3600e3); c.push(S * (1 + 0.004 * Math.sin(i * 1.7) + 0.006 * Math.sin(i / 9))); } return { t, c, funding: c.map(() => 0) }; };
const day = (x) => new Date(x).toISOString().slice(0, 10);

test("yesKind : hit (LOW) est une barrière basse, hit (HIGH) et hit simple une barrière haute", () => {
  assert.equal(yesKind("Will NVIDIA (NVDA) hit (LOW) $128 in December?"), "touch_down");
  assert.equal(yesKind("Will Gold (XAUUSD) hit (LOW) $3,400 Week of December 14 2026?"), "touch_down");
  assert.equal(yesKind("Will NVIDIA (NVDA) hit (HIGH) $168 in December?"), "touch_up");
  assert.equal(yesKind("Will Bitcoin hit $100k by December 31, 2027?"), "touch_up");
  assert.equal(yesKind("Will Bitcoin dip to $44,000 December 21-27?"), "touch_down");
  assert.equal(yesKind("Will NVIDIA (NVDA) finish week of December 14 above $130?"), "above");
  assert.equal(yesKind("Will Nvidia’s market capitalization be less than $4.00T at the end of 2026?"), "below");
});

test("parseThreshold et yesKind donnent le même sens sur les formes réelles", () => {
  for (const q of ["Will NVIDIA (NVDA) hit (LOW) $132 Week of December 21 2026?", "Will NVIDIA (NVDA) hit (HIGH) $152 Week of December 14 2026?", "Will Bitcoin hit $150k by June 30, 2027?",
    "Will Ethereum dip to $1,400 in December?", "Will the price of Bitcoin be above $46,000 on December 24?", "Will NVIDIA (NVDA) finish week of November 9 above $170?", "Will NVIDIA (NVDA) close above $120 end of December?"])
    assert.equal(parseThreshold(q)?.kind, yesKind(q), q);
});

test("verrous : le Oui d'un hit (LOW) est baissier, le Non haussier", () => {
  const c = { venue: "pm", type: "xvenue", title: "Will NVIDIA (NVDA) hit (LOW) $128 in December?" };
  assert.equal(candidateDirection({ ...c, outcome: "Yes" }), -1);
  assert.equal(candidateDirection({ ...c, outcome: "No" }), 1);
  assert.equal(candidateDirection({ ...c, title: c.title.replace("LOW", "HIGH"), outcome: "Yes" }), 1);
});

test("hit (LOW) sous le prix : probabilité partielle, sens transmis au candidat", () => {
  const mk = { cid: "0x1", q: "Will NVIDIA (NVDA) hit (LOW) $128 in December?", end: "2027-01-01", yes: { price: 0.95, token: "y", pts: [] }, no: { price: 0.05, token: "n" } };
  const a = analyzeMarket(mk, { NVDA: series(136) }, { now: NOW });
  assert.equal(a.kind, "touch_down");
  assert.ok(a.pHL > 0 && a.pHL < 0.95, `pHL = ${a.pHL}`);     // lu à l'envers : seuil déjà « touché », P = 1
  assert.equal(probHL({ kind: "touch_down", S: 127, K: 128, T: 0.02, sigma: 0.5 }), 1);
  const [c] = crossVenueCandidates({ top: [{ ...a, side: "LONG Yes", price: 0.5, confidence: 0.9 }] });
  assert.equal(c.kind, "touch_down"); assert.equal(candidateDirection(c), -1);
});

test("résultats d'entreprise écartés, contrats de prix conservés", () => {
  for (const q of ["Will NVIDIA guide Q1 FY2028 revenue above $152.5B?", "Will NVIDIA (NVDA) earnings per share be above $1.50?", "Will Nvidia's net income exceed $60B?"]) assert.equal(parseThreshold(q), null, q);
  for (const q of ["Will NVIDIA (NVDA) close above $130 on December 21?", "Will Nvidia’s market capitalization be at least $6.50T at the end of 2026?", "Will Hyperliquid hit $100 by March 31, 2027?"]) assert.ok(parseThreshold(q), q);
});

test("semaine passée : jamais reportée d'un an, donc non évaluée ; année explicite respectée", () => {
  const q = "Will NVIDIA (NVDA) finish week of November 9 above $170?";
  assert.ok(dateFromTitle(q, NOW) < NOW);
  assert.equal(analyzeMarket({ cid: "0x2", q, end: null, yes: { price: 0.01, pts: [] } }, { NVDA: series(136) }, { now: NOW }).skip, "échéance trop proche");
  assert.equal(new Date(dateFromTitle("Will NVIDIA (NVDA) hit (LOW) $132 Week of December 28 2026?", Date.UTC(2027, 0, 2))).getUTCFullYear(), 2027);
});

test("semaine à cheval sur deux années, sans année dans le titre", () => {
  const q = "Will NVIDIA (NVDA) finish week of December 28 above $130?";
  assert.ok(Math.abs(dateFromTitle(q, Date.UTC(2027, 0, 1, 12)) - Date.UTC(2027, 0, 1)) < 4 * D);
  assert.ok(dateFromTitle("Will NVIDIA (NVDA) finish week of January 4 above $130?", Date.UTC(2026, 11, 31)) > Date.UTC(2027, 0, 1));
});

test("contrat hebdomadaire sur action : fin le vendredi", () => {
  assert.equal(day(dateFromTitle("Will NVIDIA (NVDA) finish week of November 9 above $170?", NOW)), "2026-11-13");
  assert.equal(day(dateFromTitle("Will NVIDIA (NVDA) hit (LOW) $132 Week of December 21 2026?", NOW)), "2026-12-25");
});

test("troisième lecture du sens (topics.mjs) : hit (LOW) est baissier", () => {
  assert.equal(marketDirection("Will NVIDIA (NVDA) hit (LOW) $128 in December?"), "down");
});

test("clôture du vendredi : heure de New York en été comme en hiver ; hit (HIGH) reste haussier", () => {
  assert.equal(dateFromTitle("Will NVIDIA (NVDA) finish week of July 6 2026 above $130?", NOW), Date.UTC(2026, 6, 10, 20, 0));
  assert.equal(dateFromTitle("Will NVIDIA (NVDA) finish week of December 14 2026 above $130?", NOW), Date.UTC(2026, 11, 18, 21, 0));
  assert.equal(marketDirection("Will NVIDIA (NVDA) hit (HIGH) $168 in December?"), "up");
});
