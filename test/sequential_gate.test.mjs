import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeAnytimeNetSequence, estimateAdditionalTradesToCertify, halfWidthAt } from "../lib/sequential_gate.mjs";

// générateur déterministe (mulberry32) et loi normale par Box-Muller
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r, sd) => { const u = 1 - r(), v = r(); return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

test("porte séquentielle : module pur, aucune dépendance réseau, interface ni public/", () => {
  const src = readFileSync(new URL("../lib/sequential_gate.mjs", import.meta.url), "utf8");
  assert.equal(/^\s*import\s/m.test(src), false);
  assert.equal(/fetch\(|require\(|public\//.test(src.replace(/\/\/.*$/gm, "")), false);
});

test("porte séquentielle : E_n(0) = 1/α exactement quand la moyenne nette égale la demi-largeur", () => {
  const r = rng(7), base = Array.from({ length: 60 }, () => gauss(r, 80));
  for (const alpha of [0.05, 0.01, 0.1]) {
    const h = computeAnytimeNetSequence(base, { alpha, priorStd: 50 }).halfWidth; // h ne dépend que de n et de SS : invariant par translation
    assert.ok(Number.isFinite(h) && h > 0);
    const m0 = base.reduce((a, b) => a + b, 0) / base.length, shifted = base.map((x) => x - m0 + h);
    const s = computeAnytimeNetSequence(shifted, { alpha, priorStd: 50 });
    assert.ok(Math.abs(s.meanNet - s.halfWidth) < 1e-9 * h);
    assert.ok(Math.abs(s.eValueZero * alpha - 1) < 1e-9, `α ${alpha} : E·α = ${s.eValueZero * alpha}`);
    assert.ok(Math.abs(s.halfWidth - h) < 1e-9 * h);
    assert.ok(Math.abs(s.csLow) < 1e-9 * h);
  }
});

test("porte séquentielle : statuts, intervalle symétrique et cas limites", () => {
  assert.equal(computeAnytimeNetSequence([1, 2, 3]).status, "ECHANTILLON_INSUFFISANT");
  assert.equal(computeAnytimeNetSequence([1, 2, 3], { alpha: 0 }).status, "PARAMETRES_INVALIDES");
  const e = computeAnytimeNetSequence([]); assert.equal(e.n, 0); assert.equal(e.meanNet, null); assert.equal(e.halfWidth, Infinity); assert.equal(e.eValueZero, 1);
  // valeurs non finies ignorées
  assert.equal(computeAnytimeNetSequence([1, NaN, 2, Infinity, null, 3]).n, 3);
  // trop peu de trades : aucun μ rejeté, même avec un brut net très positif
  const few = computeAnytimeNetSequence([40, 60, 50, 55, 45], { priorStd: 100 });
  assert.equal(few.halfWidth, Infinity); assert.equal(few.status, "INDETERMINE");
  const r = rng(11), pos = Array.from({ length: 200 }, () => 30 + gauss(r, 60)), neg = pos.map((x) => -x);
  const P = computeAnytimeNetSequence(pos, { priorStd: 50 }), N = computeAnytimeNetSequence(neg, { priorStd: 50 });
  assert.equal(P.status, "CERTIFIE_POSITIF"); assert.ok(P.csLow > 0 && P.eValueZero >= 20);
  assert.equal(N.status, "CERTIFIE_NEGATIF"); assert.ok(N.csHigh < 0);
  assert.ok(Math.abs(P.halfWidth - N.halfWidth) < 1e-9 && Math.abs(P.csLow + N.csHigh) < 1e-9);
  assert.ok(Math.abs(P.csHigh - P.meanNet - (P.meanNet - P.csLow)) < 1e-9);
  // n trades tous du même signe à t énorme : rejet de 0 exigé par E lui-même (garde-fou hors intervalle principal)
  const flat = computeAnytimeNetSequence([50, 50.001, 49.999, 50, 50.0005, 49.9995, 50], { priorStd: 1 });
  assert.equal(flat.certifiedPositive, flat.eValueZero >= 20 && flat.csLow > 0);
});

test("porte séquentielle : 1 000 trajectoires nulles suivies de t = 5 à 120, faux positifs ≤ α contre un |t| > 1,96 répété", () => {
  const run = (sd, priorStd, seed) => {
    const r = rng(seed); let seq = 0, naive = 0;
    for (let p = 0; p < 1000; p++) {
      const xs = []; let hitS = false, hitN = false, sum = 0, sum2 = 0;
      for (let t = 1; t <= 120; t++) {
        const x = gauss(r, sd); xs.push(x); sum += x; sum2 += x * x;
        if (t < 5) continue;
        if (!hitS) { const c = computeAnytimeNetSequence(xs, { priorStd }); hitS = c.certifiedPositive || c.certifiedNegative; }
        if (!hitN) { const m = sum / t, s = Math.sqrt((sum2 - t * m * m) / (t - 1)); hitN = Math.abs(m / (s / Math.sqrt(t))) > 1.96; }
      }
      seq += hitS; naive += hitN;
    }
    return { seq: seq / 1000, naive: naive / 1000 };
  };
  for (const [sd, prior] of [[50, 50], [200, 50]]) { // dispersion conforme puis quatre fois l'a priori
    const { seq, naive } = run(sd, prior, 12345);
    assert.ok(seq <= 0.05, `σ ${sd} : séquentiel ${seq}`);
    assert.ok(naive > 0.2 && seq < naive, `σ ${sd} : naïf ${naive}`);
  }
});

test("porte séquentielle : trades restants à certifier, bornes, monotonie et cohérence avec la demi-largeur", () => {
  const opt = { priorStd: 100 };
  let prev = Infinity;
  for (let n = 2; n <= 5000; n++) { const h = halfWidthAt(n, 100, opt); assert.ok(h <= prev, `h non décroissante en ${n}`); prev = h; }
  for (const [n0, m, s] of [[50, 10, 100], [0, 25, 80], [120, -15, 150], [10, 60, 40]]) {
    const k = estimateAdditionalTradesToCertify({ currentN: n0, meanNet: m, perTradeStd: s, ...opt });
    assert.equal(k.reachable, true); assert.equal(k.direction, m > 0 ? "POSITIF" : "NEGATIF");
    const hw = (n) => halfWidthAt(n, s, opt);
    assert.ok(hw(n0 + k.nRemaining) < Math.abs(m));
    if (k.nRemaining > 0) assert.ok(Math.abs(m) <= hw(n0 + k.nRemaining - 1));
  }
  // moyenne plus forte ou dispersion plus faible : moins de trades
  const K = (m, s) => estimateAdditionalTradesToCertify({ currentN: 30, meanNet: m, perTradeStd: s, ...opt }).nRemaining;
  assert.ok(K(20, 100) < K(10, 100)); assert.ok(K(10, 60) < K(10, 100));
  assert.equal(estimateAdditionalTradesToCertify({ currentN: 500, meanNet: 50, perTradeStd: 100, ...opt }).nRemaining, 0);
  assert.deepEqual(estimateAdditionalTradesToCertify({ currentN: 10, meanNet: 0.01, perTradeStd: 100, ...opt, maxTotalTrades: 20000 }),
    { nRemaining: null, totalTrades: null, reachable: false, direction: "POSITIF", reason: "AU_DELA_DU_PLAFOND" });
  assert.equal(estimateAdditionalTradesToCertify({ currentN: 10, meanNet: 0, perTradeStd: 100 }).reason, "MOYENNE_OU_DISPERSION_INVALIDE");
  assert.equal(estimateAdditionalTradesToCertify({ currentN: 10, meanNet: 5, perTradeStd: NaN }).reachable, false);
});

