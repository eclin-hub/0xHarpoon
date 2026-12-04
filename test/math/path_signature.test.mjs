// Signature de chemin d'ordre 2 (aire de Lévy) : vérifications analytiques et propriétés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { levyArea, levyAreaIncrements, cumulative, increments, standardize, leadLagScore, leadLagMatrix, logReturns } from "../../lib/math/path_signature.mjs";
import { rng } from "../../lib/paper/synthetic_market.mjs";

const noise = (seed, n) => { const R = rng(seed); return Array.from({ length: n }, () => R.n()); };
// Y = X retardé de `lag` pas (Y_t = X_{t−lag}), chemins partant de 0
const lagged = (e, lag) => [...new Array(lag).fill(0), ...e.slice(0, e.length - lag)];

test("aire de Lévy : cas analytiques élémentaires", () => {
  // X bouge d'abord (+1), puis Y (+1) : A = ½ (1·1 − 0·0) = ½ > 0
  assert.equal(levyArea([0, 1, 1], [0, 0, 1]), 0.5);
  // ordre inverse : Y d'abord, puis X → A = −½
  assert.equal(levyArea([0, 0, 1], [0, 1, 1]), -0.5);
  // chemin aligné (droite) : aire nulle
  assert.equal(levyArea([0, 1, 2, 3], [0, 2, 4, 6]), 0);
  // carré parcouru dans le sens trigonométrique : aire = 1 (aire géométrique enclose)
  assert.equal(levyArea([0, 1, 1, 0, 0], [0, 0, 1, 1, 0]), 1);
  assert.equal(levyArea([0], [0]), 0);
});

test("aire de Lévy : forme points et forme incréments coïncident", () => {
  const dx = noise(11, 40), dy = noise(12, 40);
  assert.ok(Math.abs(levyArea(cumulative(dx), cumulative(dy)) - levyAreaIncrements(dx, dy)) < 1e-9);
  assert.deepEqual(increments(cumulative([1, -2, 3])), [1, -2, 3]);
});

test("aire de Lévy : antisymétrie exacte A(X,Y) = −A(Y,X) et A(X,X) = 0", () => {
  for (const s of [1, 2, 3, 4, 5]) {
    const X = cumulative(noise(s, 50)), Y = cumulative(noise(s + 100, 50));
    assert.ok(Math.abs(levyArea(X, Y) + levyArea(Y, X)) < 1e-12);
    assert.equal(levyArea(X, X), 0);
  }
});

test("aire de Lévy : invariance par translation des chemins", () => {
  const X = cumulative(noise(7, 30)), Y = cumulative(noise(8, 30));
  assert.ok(Math.abs(levyArea(X.map((v) => v + 42), Y.map((v) => v - 3)) - levyArea(X, Y)) < 1e-9);
});

test("X précède Y d'un pas → A(X,Y) > 0 ; Y précède X → A(X,Y) < 0", () => {
  for (const s of [21, 22, 23, 24, 25]) {
    const e = noise(s, 200), X = cumulative(e), Y = cumulative(lagged(e, 1));
    assert.ok(levyArea(X, Y) > 0, `graine ${s} : A(X,Y) = ${levyArea(X, Y)}`);
    assert.ok(levyArea(Y, X) < 0);
    // l'aire croît comme ½ Σ e_t² ≈ n/2 (termes de niveau compensés par l'antisymétrie)
    assert.ok(levyArea(X, Y) > 0.25 * e.length, `aire ${levyArea(X, Y)}`);
  }
});

test("score lead-lag fenêtré : ≈ ρ pour un retard d'un pas, ≈ 0 sans lien, signe inversé si on permute", () => {
  const e = noise(31, 600), y = lagged(e, 1);
  const r = leadLagScore(e, y, { window: 6 });
  assert.ok(r.score > 0.8, `score ${r.score}`);
  assert.ok(Math.abs(leadLagScore(y, e, { window: 6 }).score + r.score) < 1e-9);
  // lien partiel : y_t = 0,4 e_{t−1} + bruit → score proche de la corrélation retardée
  // (moyenne sur 10 graines : l'estimateur fenêtré reste bruité sur un seul échantillon)
  const avg = (f) => { let s = 0; for (let k = 0; k < 10; k++) s += f(100 + 7 * k); return s / 10; };
  const p = avg((g) => { const ee = noise(g, 600), n2 = noise(g + 1, 600), part = lagged(ee, 1).map((v, i) => 0.4 * v + Math.sqrt(1 - 0.16) * n2[i]); return leadLagScore(ee, part, { window: 6 }).score; });
  assert.ok(p > 0.3 && p < 0.5, `score partiel moyen ${p}`);
  // indépendants : proche de 0 en moyenne, et jamais un faux meneur fort
  const ind = avg((g) => leadLagScore(noise(g + 2, 600), noise(g + 3, 600), { window: 6 }).score);
  assert.ok(Math.abs(ind) < 0.1, `indépendants ${ind}`);
  // historique insuffisant
  assert.equal(leadLagScore([1, 2, 3], [1, 2, 3], { window: 6 }).score, null);
});

test("matrice lead-lag : antisymétrique, meneur identifié", () => {
  const e = noise(41, 400), n = noise(42, 400), m = noise(43, 400);
  const incr = { BTC: e, ETH: lagged(e, 1).map((v, i) => 0.8 * v + 0.6 * n[i]), SOL: m };
  const L = leadLagMatrix(incr, { window: 6 });
  assert.deepEqual(L.keys, ["BTC", "ETH", "SOL"]);
  for (let i = 0; i < 3; i++) { assert.equal(L.matrix[i][i], 0); for (let j = 0; j < 3; j++) assert.ok(Math.abs(L.matrix[i][j] + L.matrix[j][i]) < 1e-12); }
  assert.equal(L.pairs[0].leader, "BTC"); assert.equal(L.pairs[0].follower, "ETH");
  assert.ok(L.pairs[0].score > 0.5);
  assert.ok(L.leadership.BTC > L.leadership.ETH);
});

test("utilitaires : réduction et rendements", () => {
  const z = standardize([1, 2, 3, 4, 5]);
  assert.ok(Math.abs(z.reduce((a, b) => a + b, 0)) < 1e-12);
  assert.deepEqual(standardize([2, 2, 2]), [0, 0, 0]);
  assert.deepEqual(standardize([1, NaN, 3]).length, 3);
  const r = logReturns([100, 110, 0, 50]);
  assert.ok(Math.abs(r[0] - Math.log(1.1)) < 1e-12); assert.equal(r[1], 0); assert.equal(r[2], 0);
});
