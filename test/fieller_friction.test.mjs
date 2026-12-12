import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { computeFiellerCostShare, computeWhalleyWilmottBand, classifyFieller } from "../lib/fieller_friction.mjs";

const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
// statistique de Wald de H0(θ) : E[c − θ g] = 0, calculée directement sur les différences d_i = c_i − θ g_i
function waldT(pairs, theta) {
  const d = pairs.map((p) => p.cost - theta * p.gross), n = d.length, m = d.reduce((a, b) => a + b, 0) / n;
  const v = d.reduce((a, x) => a + (x - m) ** 2, 0) / (n * (n - 1));
  return Math.abs(m) / Math.sqrt(v);
}

test("Fieller : échantillon insuffisant, entrées invalides écartées", () => {
  const r = computeFiellerCostShare([{ gross: 1, cost: 0.2 }, { gross: 2, cost: 0.3 }, { gross: NaN, cost: 0.1 }, { gross: 1, cost: -1 }, null]);
  assert.equal(r.n, 2); assert.equal(r.status, "ECHANTILLON_INSUFFISANT"); assert.equal(r.bounded, false); assert.equal(r.pointShare, null);
  assert.equal(computeFiellerCostShare(undefined).n, 0);
});

test("Fieller : brut significatif -> bornes finies, |t| = z exactement aux bornes, point compris dedans", () => {
  const pairs = [10, 12, 9, 11, 13, 8, 10, 12, 11, 9].map((g, i) => ({ gross: g, cost: 2 + (i % 3) * 0.2 }));
  const r = computeFiellerCostShare(pairs);
  assert.equal(r.status, "BORNES_FIELLER_VALIDES"); assert.equal(r.bounded, true); assert.equal(r.n, 10);
  assert.ok(r.ciLow < r.pointShare && r.pointShare < r.ciHigh);
  assert.ok(near(waldT(pairs, r.ciLow), 1.96, 1e-7)); assert.ok(near(waldT(pairs, r.ciHigh), 1.96, 1e-7));
  assert.ok(waldT(pairs, r.pointShare) < 1e-9);                                                // c̄ − θ̂ ḡ = 0
  assert.ok(waldT(pairs, r.ciHigh + 0.01) > 1.96 && waldT(pairs, r.ciLow - 0.01) > 1.96);
  const g = pairs.reduce((a, p) => a + p.gross, 0) / 10, c = pairs.reduce((a, p) => a + p.cost, 0) / 10;
  assert.ok(near(r.pointShare, c / g)); assert.ok(r.grossTStat > 10);
  const wide = computeFiellerCostShare(pairs, { z: 3 });                                        // z plus grand : intervalle plus large
  assert.ok(wide.ciLow < r.ciLow && wide.ciHigh > r.ciHigh);
});

test("Fieller : brut proche de zéro -> ensemble non borné ; un seul gain déplace fortement le ratio ponctuel", () => {
  const base = [5, -4, 6, -5, 3, -2, 4, -3, 2, -1].map((g) => ({ gross: g, cost: 1 }));
  const r = computeFiellerCostShare(base);
  assert.equal(r.status, "GROSS_NON_SIGNIFICATIF_BORNES_INFINIES"); assert.equal(r.bounded, false); assert.equal(r.ciLow, null);
  assert.ok(Math.abs(r.grossTStat) < 1.96);
  const plus = computeFiellerCostShare([...base, { gross: 8, cost: 1 }]);
  assert.ok(r.pointShare - plus.pointShare > 0.5);                                             // instabilité de Cauchy du ratio brut
  assert.equal(plus.bounded, false);
  assert.equal(computeFiellerCostShare(base.map((p) => ({ gross: -Math.abs(p.gross) - 1, cost: 1 }))).pointShare, null);
});

test("Fieller : brut constant (variance nulle) -> A = ḡ² > 0 et intervalle réduit au point si le coût est constant", () => {
  const r = computeFiellerCostShare(Array.from({ length: 6 }, () => ({ gross: 4, cost: 1 })));
  assert.equal(r.bounded, true); assert.equal(r.grossTStat, Infinity); assert.ok(near(r.ciLow, 0.25) && near(r.ciHigh, 0.25));
});

test("lecture du résultat : insuffisant, non borné, borné, brut négatif significatif", () => {
  assert.equal(classifyFieller(null), "INSUFFISANT"); assert.equal(classifyFieller(computeFiellerCostShare([{ gross: 1, cost: 0 }])), "INSUFFISANT");
  assert.equal(classifyFieller(computeFiellerCostShare([5, -4, 6, -5, 3, -2].map((g) => ({ gross: g, cost: 1 })))), "NON_BORNE");
  assert.equal(classifyFieller(computeFiellerCostShare([10, 12, 9, 11, 13].map((g) => ({ gross: g, cost: 2 })))), "BORNE");
  const neg = computeFiellerCostShare([-10, -12, -9, -11, -13].map((g) => ({ gross: g, cost: 2 })));
  assert.equal(neg.bounded, true); assert.equal(neg.pointShare, null); assert.equal(classifyFieller(neg), "BRUT_NEGATIF");
});

test("Whalley-Wilmott : demi-largeur ∛(3 ε Γ² / 2γ), seuil 2ε + ½ γ σ² h, entrées bornées", () => {
  const b = computeWhalleyWilmottBand({ halfCostRate: 0.001, variancePerUnitTime: 0.0004, riskAversion: 2, gammaExposure: 1 });
  assert.ok(near(b.halfWidth, Math.cbrt(0.00075))); assert.ok(near(b.minExpectedMoveToRebalance, 0.002 + 0.5 * 2 * 0.0004 * Math.cbrt(0.00075)));
  assert.ok(computeWhalleyWilmottBand({ halfCostRate: 0.008 }).halfWidth > b.halfWidth * 1.99);   // ∝ ε^(1/3) : 8 × ε -> 2 × h
  assert.ok(near(computeWhalleyWilmottBand({ halfCostRate: 0.008 }).halfWidth, 2 * computeWhalleyWilmottBand({ halfCostRate: 0.001 }).halfWidth));
  const z = computeWhalleyWilmottBand({ halfCostRate: -1, variancePerUnitTime: -1, riskAversion: 0 });
  assert.equal(z.halfWidth, 0); assert.equal(z.minExpectedMoveToRebalance, 0);
  assert.ok(Number.isFinite(computeWhalleyWilmottBand({ halfCostRate: 0.001, riskAversion: 0 }).halfWidth));
});

test("miroir navigateur public/fieller_core.js et AllocCore.fieller : mêmes résultats que le module", () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync("public/fieller_core.js", "utf8") + "\n" + readFileSync("public/kelly_core.js", "utf8") + "\n" + readFileSync("public/alloc_core.js", "utf8") + "\nglobalThis.F = FiellerCore; globalThis.A = AllocCore;", ctx);
  let seed = 11; const u = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 30; k++) {
    const n = 3 + (k % 12), drift = (u() - 0.3) * 4, pairs = Array.from({ length: n }, () => ({ gross: drift + (u() - 0.5) * 8, cost: 1.5 + u() }));
    assert.deepEqual({ ...ctx.F.costShare(pairs) }, computeFiellerCostShare(pairs));
  }
  assert.deepEqual({ ...ctx.F.band({ halfCostRate: 0.0007, variancePerUnitTime: 0.0001 }) }, computeWhalleyWilmottBand({ halfCostRate: 0.0007, variancePerUnitTime: 0.0001 }));
  // AllocCore.fieller : brut = pnl + frais + exécution, coût = frais + exécution, sur les trades couverts uniquement
  const trades = [10, 12, 9, 11, 13, 8].map((g, i) => ({ T: "BTC", side: "long", entry: 100, exit: 101, pnl: g - 2, fees: 1.2, exec: 0.8, ret: 0.001, tClose: i }));
  trades.push({ T: "PM:x|Yes", side: "long", entry: 0.5, exit: 0.6, pnl: 50 });                // non couvert : écarté
  const P = [{ id: "a", name: "A", entry: { d2: { book: { trades, returns: [] } } } }];
  const R = ctx.A.fieller(P);
  assert.deepEqual({ ...R.rows[0].fieller }, computeFiellerCostShare(trades.slice(0, 6).map((t) => ({ gross: t.pnl + 2, cost: 2 }))));
  assert.equal(R.rows[0].reading, "BORNE"); assert.equal(ctx.F.classify(computeFiellerCostShare([])), "INSUFFISANT");
  assert.equal(ctx.A.fieller(P, null), null);
  const view = readFileSync("public/alloc.js", "utf8"), idx = readFileSync("public/index.html", "utf8"), snap = readFileSync("scripts/snapshot.mjs", "utf8");
  assert.match(view, /AllocCore\.fieller\(P\)/); assert.match(view, /IC non borné/); assert.match(view, /Greek\.omega\("fieller_friction"\)/);
  assert.ok(idx.indexOf("fieller_core.js") < idx.indexOf("alloc_core.js")); assert.match(snap, /"fieller_core\.js", "sequential_core\.js", "kelly_core\.js", "alloc_core\.js"/);
  const g = vm.createContext({}); vm.runInContext(readFileSync("public/greek_text.js", "utf8") + "\nglobalThis.G = GreekText;", g);
  const o = g.G.omega.fieller_friction;
  for (const part of ["mech", "read", "trap"]) assert.ok(o[part]?.length > 300, part);
  assert.match(o.mech, /A = ḡ² − 1,96² × Var\(brut\)\/n/); assert.match(o.read, /IC non borné/); assert.match(o.trap, /66,8 %/);
});
