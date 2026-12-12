// lib/sonar.mjs : identités exactes de SONAR v2 (Kou-Wang, inclusion d'événements, OU-Kalman irrégulier, double confirmation NIS).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBarrierLadder, findDominatedBarrierPairs, pairPayoff, solveKouDecayRoots, kouExponent, kouFirstPassageLaplace, kouFirstPassageProb, kouProbCurve,
  stehfestWeights, martingaleDrift, calibrateKou, kouEnvelope, auditOuterRung, extractHazardProfile, ladderSlope, dimensionlessSlope, ouPredict, updateIrregularOUKalman,
} from "../lib/sonar.mjs";
import { normCdf } from "../lib/barrier_edge.mjs";

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} ≠ ${b} (±${tol})`);
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296; }; };
const gauss = (u) => () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
// premier passage brownien sous −x avant T (dérive ν) : formule fermée
const bm = (x, T, nu, s) => normCdf((-x - nu * T) / (s * Math.sqrt(T))) + Math.exp((-2 * nu * x) / (s * s)) * normCdf((-x + nu * T) / (s * Math.sqrt(T)));

test("Kou-Wang : racines de G(β) = r, β1 < η < β2, poids positifs de somme 1", () => {
  for (const p of [{ nu: 0, sigma: 0.6, lambda: 4, eta: 8, rate: 12 }, { nu: -0.2, sigma: 0.3, lambda: 30, eta: 15, rate: 52 }, { nu: 0.5, sigma: 1.2, lambda: 0.5, eta: 3, rate: 365 },
    { nu: -1, sigma: 0, lambda: 5, eta: 10, rate: 12 }]) {
    const r = solveKouDecayRoots(p);
    assert.ok(r.beta1 > 0 && r.beta1 < p.eta && r.beta2 > p.eta, JSON.stringify(r));
    close(kouExponent(r.beta1, p), p.rate, 1e-7 * p.rate, "G(β1)"); close(kouExponent(r.beta2, p), p.rate, 1e-6 * p.rate, "G(β2)");
    assert.ok(r.w1 > 0 && r.w2 > 0); close(r.w1 + r.w2, 1, 1e-12, "w1 + w2");
    close(kouFirstPassageLaplace(1e-9, p), 1, 2e-6, "q(0+) = 1 quand la diffusion (ou la dérive) rampe jusqu'à la barrière");
  }
});

test("Kou-Wang : limite brownienne λ = 0 et continuité en λ → 0⁺ ; sauts seuls sans reptation : w1 = (η − β1)/η", () => {
  for (const [nu, sigma, r] of [[0, 0.6, 12], [0.3, 0.5, 52], [-0.4, 0.8, 4]]) {
    const z = solveKouDecayRoots({ nu, sigma, lambda: 0, rate: r });
    close(z.beta1, (nu + Math.sqrt(nu * nu + 2 * sigma * sigma * r)) / (sigma * sigma), 1e-12);
    assert.equal(z.w2, 0); close(kouFirstPassageLaplace(0.1, { nu, sigma, lambda: 0, rate: r }), Math.exp(-z.beta1 * 0.1), 1e-12);
    close(kouFirstPassageLaplace(0.1, { nu, sigma, lambda: 1e-7, eta: 8, rate: r }), Math.exp(-z.beta1 * 0.1), 1e-6, "λ → 0⁺");
  }
  const j = solveKouDecayRoots({ nu: 0.2, sigma: 0, lambda: 6, eta: 10, rate: 12 });
  assert.equal(j.beta2, Infinity); close(j.w1, (10 - j.beta1) / 10, 1e-12);
  assert.ok(kouFirstPassageLaplace(1e-9, { nu: 0.2, sigma: 0, lambda: 6, eta: 10, rate: 12 }) < 0.9);   // franchissement par dépassement seulement
});

test("Kou-Wang canadisé contre Monte-Carlo (horizon exponentiel, sauts baissiers, correction de Broadie-Glasserman)", () => {
  const p = { nu: -0.1, sigma: 0.6, lambda: 8, eta: 10, rate: 12 }, x = 0.1, dt = 2e-5, u = rng(11), g = gauss(u);
  const shift = 0.5826 * p.sigma * Math.sqrt(dt);   // la discrétisation manque des franchissements : barrière rapprochée d'autant
  let hit = 0; const M = 3000;
  for (let m = 0; m < M; m++) {
    const horizon = -Math.log(u()) / p.rate; let X = 0, t = 0;
    while (t < horizon) { X += p.nu * dt + p.sigma * Math.sqrt(dt) * g(); if (u() < p.lambda * dt) X += Math.log(u()) / p.eta; t += dt; if (X <= -(x - shift)) { hit++; break; } }
  }
  const mc = hit / M, th = kouFirstPassageLaplace(x, p), se = Math.sqrt(th * (1 - th) / M);
  close(mc, th, 3.5 * se + 0.01, "MC");
});

test("échéance fixe : Gaver-Stehfest = formule fermée sans saut (≤ 10⁻⁵) ; Monte-Carlo avec sauts ; barrière haute miroir", () => {
  assert.equal(stehfestWeights(14).length, 14); close(stehfestWeights(14).reduce((a, b) => a + b, 0), 0, 1e-6, "Σ V_k");
  for (const [x, T, s] of [[0.02, 7 / 365, 0.5], [0.1, 7 / 365, 0.5], [0.2, 30 / 365, 0.6], [0.05, 1 / 365, 0.4], [0.3, 7 / 365, 0.5]]) {
    const nu = -s * s / 2;
    close(kouFirstPassageProb(x, T, { nu, sigma: s, lambda: 0, eta: 8 }), bm(x, T, nu, s), 1e-5, `x=${x} T=${T}`);
    close(kouFirstPassageProb(x, T, { nu, sigma: s, lambda: 0, eta: 8 }, "upper"), bm(x, T, -nu, s), 1e-5, "miroir");
  }
  // sauts : Monte-Carlo à échéance fixe
  const p = { nu: 0, sigma: 0.5, lambda: 20, eta: 12 }, x = 0.08, T = 14 / 365, dt = 2e-5, u = rng(5), g = gauss(u), shift = 0.5826 * p.sigma * Math.sqrt(dt);
  let hit = 0; const M = 3000;
  for (let m = 0; m < M; m++) { let X = 0; for (let t = 0; t < T; t += dt) { X += p.sigma * Math.sqrt(dt) * g(); if (u() < p.lambda * dt) X += Math.log(u()) / p.eta; if (X <= -(x - shift)) { hit++; break; } } }
  const th = kouFirstPassageProb(x, T, p), se = Math.sqrt(th * (1 - th) / M);
  close(hit / M, th, 3.5 * se + 0.01, "MC échéance fixe");
  assert.ok(th > kouFirstPassageProb(x, T, { ...p, lambda: 0 }));   // les sauts baissiers rendent la barrière basse plus probable
});

test("forme de H = −ln q : log-convexe en canadisé (Hölder), log-concave à échéance fixe sans saut (correction de la version de travail)", () => {
  const xs = Array.from({ length: 30 }, (_, i) => 0.01 + i * 0.01), d2 = (f) => xs.slice(1, -1).map((x, i) => f(xs[i + 2]) - 2 * f(xs[i + 1]) + f(xs[i]));
  const can = (x) => Math.log(kouFirstPassageLaplace(x, { nu: 0, sigma: 0.5, lambda: 10, eta: 9, rate: 52 }));
  assert.ok(d2(can).every((v) => v >= -1e-12), "ln q canadisé convexe");
  // formule fermée sur toute la plage ; inversion de Stehfest là où q ≥ 10⁻³ (x ≤ 0,22 ici), sa plage de fiabilité
  assert.ok(d2((x) => Math.log(bm(x, 7 / 365, -0.125, 0.5))).every((v) => v < 0), "ln q brownien à échéance fixe concave");
  const fixed = (x) => Math.log(kouFirstPassageProb(x, 7 / 365, { nu: -0.125, sigma: 0.5, lambda: 0, eta: 8 }));
  assert.ok(d2(fixed).slice(0, 19).every((v) => v < 0), "idem par Stehfest");
  // pente asymptotique du potentiel canadisé = β1
  const r = solveKouDecayRoots({ nu: 0, sigma: 0.5, lambda: 10, eta: 9, rate: 52 });
  close(-(can(1.6) - can(1.5)) / 0.1, r.beta1, 1e-6, "pente → β1");
  assert.ok(-(can(0.02) - can(0.01)) / 0.01 > -(can(1.6) - can(1.5)) / 0.1);   // H concave : pente décroissante vers β1
});

test("niveau 1 : inclusion d'événements, plancher bid_ext − ask_int − 2c dans tous les états, barrières basses et hautes", () => {
  const L = normalizeBarrierLadder(100, [{ barrier: 90, mid: 0.30, spr: 0.02 }, { barrier: 95, mid: 0.25, spr: 0.02 }, { barrier: 80, mid: 0.05, spr: 0.01 }, { barrier: 105, mid: 0.5 }, { barrier: 85, mid: 0.2, spr: 0.08 }]);
  assert.deepEqual(L.map((r) => r.barrier), [95, 90, 85, 80]);                          // 105 du mauvais côté, tri par distance
  const P = findDominatedBarrierPairs(L, { feePerLeg: 0.002, minFloorProfit: 0 });
  assert.equal(P.length, 1);                                                           // 95 (interne, 0,25) < 90 (externe, 0,30)
  const [o] = P, inner = L[0], outer = L[1];
  close(o.guaranteedFloorProfit, outer.bid - inner.ask - 0.004, 1e-4); close(o.entryCost, inner.ask + 1 - outer.bid + 0.004, 1e-4);
  for (const st of [{ innerHit: false, outerHit: false }, { innerHit: true, outerHit: false }, { innerHit: true, outerHit: true }]) assert.ok(pairPayoff(st) - o.entryCost >= o.guaranteedFloorProfit - 1e-9);
  assert.equal(pairPayoff({ innerHit: true, outerHit: false }), 2);
  assert.equal(findDominatedBarrierPairs(L, { feePerLeg: 0.03 }).length, 0);              // frais : plus de plancher positif
  assert.equal(findDominatedBarrierPairs(L, { maxSpread: 0.015 }).length, 0);             // spread au-dessus du plafond
  // chemins avec sauts arbitraires : toucher l'externe implique toujours l'interne, gain ≥ 1
  const u = rng(3);
  for (let m = 0; m < 2000; m++) { let S = 100, mn = 100; for (let k = 0; k < 50; k++) { S *= Math.exp(0.02 * (u() - 0.5) - (u() < 0.05 ? 0.3 * u() : 0)); mn = Math.min(mn, S); }
    const st = { innerHit: mn <= 95, outerHit: mn <= 90 }; assert.ok(!st.outerHit || st.innerHit); assert.ok(pairPayoff(st) >= 1); }
  const U = normalizeBarrierLadder(100, [{ barrier: 110, mid: 0.2, spr: 0.01 }, { barrier: 120, mid: 0.24, spr: 0.01 }], "upper");
  assert.deepEqual(U.map((r) => r.side), ["upper", "upper"]); close(U[1].x, Math.log(1.2), 1e-12);
  assert.equal(findDominatedBarrierPairs(U, { feePerLeg: 0 })[0].outerBarrier, 120);
});

test("calibration et audit du barreau externe : échelle synthétique de Kou retrouvée, aucun signal ; barreau externe surcoté → signal", () => {
  const T = 10 / 365, sigma = 0.55, truth = { sigma, lambda: 8, eta: 9 }; truth.nu = martingaleDrift(truth);
  const S = 100, Ks = [96, 92, 88, 84], q = kouProbCurve(Ks.map((K) => Math.log(S / K)), T, truth);
  const L = normalizeBarrierLadder(S, Ks.map((K, i) => ({ barrier: K, mid: q[i], spr: 0.01 })));
  const cal = calibrateKou(L, { T, sigma });
  assert.ok(cal.exactFit); assert.equal(cal.best.params.lambda, 8); assert.equal(cal.best.params.eta, 9);
  const env = kouEnvelope(cal, L.map((r) => r.x), T);
  env.forEach((e, i) => { assert.ok(e.lo <= e.mid + 1e-12 && e.mid <= e.hi + 1e-12); close(e.mid, q[i], 1e-9); });
  const a = auditOuterRung(L, { T, sigma, feePerLeg: 0 });
  assert.equal(a.inner, 3); assert.equal(a.signal, false); close(a.errKou, 0, 0.01);
  assert.ok(a.qGbm < a.qKou);                                                          // le brownien sous-estime la queue
  const rich = normalizeBarrierLadder(S, Ks.map((K, i) => ({ barrier: K, mid: i === 3 ? q[i] + 0.08 : q[i], spr: 0.01 })));
  const b = auditOuterRung(rich, { T, sigma, feePerLeg: 0 });
  assert.equal(b.signal, true); assert.ok(b.edge > b.threshold); close(b.threshold, 0.01, 1e-12);
  assert.equal(auditOuterRung(L.slice(0, 2), { T, sigma }), null);                      // au moins 2 barreaux internes
});

test("calibration à σ libre : cotes intégrant une vol deux fois plus basse que la vol réalisée (après un krach)", () => {
  const T = 20 / 365, sReal = 0.99, sImp = 0.5, truth = { sigma: sImp, lambda: 3, eta: 8 }; truth.nu = martingaleDrift(truth);
  const S = 46000, Ks = [42000, 38000, 34000], q = kouProbCurve(Ks.map((K) => Math.log(S / K)), T, truth);
  const L = normalizeBarrierLadder(S, Ks.map((K, i) => ({ barrier: K, mid: q[i], spr: 0.01 })));
  const fixed = calibrateKou(L, { T, sigma: sReal, fitSigma: false });
  assert.equal(fixed.exactFit, false);                                                     // à σ réalisée, même sans saut, q est trop haute
  assert.ok(kouProbCurve([L[0].x], T, { sigma: sReal, lambda: 0, eta: 8, nu: martingaleDrift({ sigma: sReal }) })[0] > L[0].ask);
  const free = calibrateKou(L, { T, sigma: sReal });
  assert.equal(free.exactFit, true); assert.ok(free.best.params.sigma < 0.75 && free.best.params.sigma > 0.3, String(free.best.params.sigma));
  const env = kouEnvelope(free, L.map((r) => r.x), T);
  env.forEach((e, i) => assert.ok(e.lo <= L[i].ask + 0.005 && e.hi >= L[i].bid - 0.005));
});

test("profil de pente : h = ΔH/Δx, variance d'observation delta, pente résumée et sans dimension", () => {
  const L = normalizeBarrierLadder(100, [{ barrier: 95, mid: 0.4, spr: 0.02 }, { barrier: 90, mid: 0.2, spr: 0.02 }, { barrier: 85, mid: 0.08, spr: 0.01 }]);
  const seg = extractHazardProfile(L);
  assert.equal(seg.length, 2);
  const dx = Math.log(95 / 90);
  close(seg[0].slope, (Math.log(0.4) - Math.log(0.2)) / dx, 1e-9);
  close(seg[0].obsVar, ((0.01 / 0.4) ** 2 + (0.01 / 0.2) ** 2) / dx ** 2, 1e-9);
  close(seg[0].impliedJumpPct, (1 - Math.exp(-1 / seg[0].slope)) * 100, 1e-9);
  const s = ladderSlope(seg), w = seg.map((x) => 1 / x.obsVar);
  close(s.slope, (seg[0].slope * w[0] + seg[1].slope * w[1]) / (w[0] + w[1]), 1e-9); close(s.obsVar, 1 / (w[0] + w[1]), 1e-12);
  close(dimensionlessSlope(10, 0.5, 4 / 365), 10 * 0.5 * Math.sqrt(4 / 365), 1e-12);
});

test("OU irrégulier : discrétisation exacte (deux pas = un pas), limite κ → 0, moyenne et variance stationnaires", () => {
  const par = { anchorBeta: 4, meanRevPerHour: 0.05, diffVarPerHour: 0.3 }, s0 = { beta: 9, P: 0.2 };
  const a = ouPredict(ouPredict(s0, 1.7, par), 4.6, par), b = ouPredict(s0, 6.3, par);
  close(a.beta, b.beta, 1e-12); close(a.P, b.P, 1e-12);
  close(b.beta, 4 + Math.exp(-0.05 * 6.3) * 5, 1e-12);
  const far = ouPredict(s0, 1e4, par); close(far.beta, 4, 1e-9); close(far.P, 0.3 / (2 * 0.05), 1e-9);
  const rw = ouPredict(s0, 5, { ...par, meanRevPerHour: 0 }); close(rw.beta, 9, 1e-12); close(rw.P, 0.2 + 0.3 * 5, 1e-12);
  // mise à jour : gain = P⁻ / (P⁻ + R), temps irréguliers
  let st = updateIrregularOUKalman(null, { ts: 0, obsSlope: 5, obsVar: 0.5, ...par });
  assert.equal(st.beta, 5); assert.equal(st.P, 0.5);
  const pr = ouPredict(st, 2.5, par); st = updateIrregularOUKalman(st, { ts: 2.5 * 3600e3, obsSlope: 5.4, obsVar: 0.5, ...par });
  close(st.gain, pr.P / (pr.P + 0.5), 1e-12); close(st.beta, pr.beta + st.gain * (5.4 - pr.beta), 1e-12); close(st.P, (1 - st.gain) * pr.P, 1e-12);
  assert.equal(updateIrregularOUKalman(st, { ts: NaN, obsSlope: 1, obsVar: 1 }), st);
});

test("NIS : relevé isolé mis de côté (état seulement propagé), deux relevés concordants → bascule immédiate, sens contraires → rejetés", () => {
  const par = { anchorBeta: 6, meanRevPerHour: 0.02, diffVarPerHour: 0.05, gateNIS: 9 }, hr = 3600e3;
  let s = updateIrregularOUKalman(null, { ts: 0, obsSlope: 6, obsVar: 0.04, ...par });
  for (let k = 1; k <= 5; k++) s = updateIrregularOUKalman(s, { ts: k * hr, obsSlope: 6 + 0.05 * (k % 2 ? 1 : -1), obsVar: 0.04, ...par });
  const before = s, pred = ouPredict(before, 1.5, par);
  s = updateIrregularOUKalman(s, { ts: before.ts + 1.5 * hr, obsSlope: 2, obsVar: 0.04, ...par });   // tick aberrant isolé
  assert.equal(s.outlierGated, true); assert.ok(s.nis > 9); close(s.beta, pred.beta, 1e-12); close(s.P, pred.P, 1e-12); assert.equal(s.confirmedShift, false);
  const back = updateIrregularOUKalman(s, { ts: s.ts + hr, obsSlope: 6.02, obsVar: 0.04, ...par });     // retour à la normale : mise à jour ordinaire
  assert.equal(back.outlierGated, false); assert.equal(back.confirmedShift, false); assert.ok(Math.abs(back.beta - 6) < 0.1);
  const s2 = updateIrregularOUKalman(s, { ts: s.ts + 0.5 * hr, obsSlope: 2.2, obsVar: 0.04, ...par });  // second relevé concordant
  assert.equal(s2.outlierGated, false); assert.equal(s2.confirmedShift, true); assert.equal(s2.shiftDir, -1);
  close(s2.beta, 2.1, 1e-9); close(s2.P, 0.02, 1e-12);                                            // moyenne pondérée des deux relevés
  const s3 = updateIrregularOUKalman(s, { ts: s.ts + 0.5 * hr, obsSlope: 10, obsVar: 0.04, ...par });   // aberrant de sens contraire
  assert.equal(s3.outlierGated, true); assert.equal(s3.confirmedShift, false); assert.ok(s3.pending.innov > 0);
});
