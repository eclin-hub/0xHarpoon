import { test } from "node:test";
import assert from "node:assert/strict";
import { rng, run, stats } from "../lib/research/ablation.mjs";
import { account, batches, calendar, cashNet, checkForecast, edgeBp, forecastQuality, outcome, permuted, SIZING } from "../lib/research/backtest.mjs";
const H4 = 4 * 3600e3, near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const world = (f, n = 400) => { const candles = []; let c = 100; for (let i = 0; i < n; i++) { const o = c; c = o * (1 + f(i)); candles.push([i * H4, o, Math.max(o, c), Math.min(o, c), c, 1]); } return { candles, rate: Array(n).fill(0) }; };
const noise = (s) => { const r = rng(s); return () => (r() - 0.5) * 0.01; }, OPT = { side: 5.5, maxVol: 9, stop: 9 }, cal = [Array.from({ length: 10 }, (_, k) => 100 + 6 * k)];
test("calendrier et lots : dans la tranche, blocs séparés, 8 jours entre deux situations d'un même appel, chaque jour une fois", () => {
  const C = calendar(200, 2600, { blocks: 4, daysPerBlock: 24 }), B = batches(C, 1); assert.ok(C[0][0] >= 200 && C[3].at(-1) + 7 < 2600); assert.equal(B.length, 8); assert.ok(B.every((b) => b.length === 12)); assert.equal(new Set(B.flat()).size, 96);
  for (const b of B) for (const x of b) for (const y of b) assert.ok(x === y || Math.abs(x - y) >= 48); assert.throws(() => calendar(0, 100, { blocks: 4, daysPerBlock: 24 }));
});
test("compte : exécution à l'ouverture suivante, frais des deux côtés, financement, bloc fermé sans position", () => {
  const D = world(noise(1)); const x = account(D, cal, () => 0.5, OPT), a = D.candles[101][1], b = D.candles[160][4]; assert.equal(x.trades, 2); assert.ok(Math.abs(x.net / 100 - (0.5 * (b / a - 1) - 2 * 0.5 * 5.5e-4)) < 2e-3); assert.equal(x.daily.length, 10); assert.equal(x.exposure, 100);
  const jump = world((i) => (i === 100 ? 0.2 : 0)); assert.ok(account(jump, cal, () => 0.5, OPT).net < 0, "la bougie de la décision ne rapporte rien"); const next = world((i) => (i === 101 ? 0.2 : 0)); assert.ok(account(next, cal, () => 0.5, OPT).net > 9.8); assert.ok(account(next, cal, () => 0.5, { ...OPT, delay: 1 }).net < 0);
  const paid = { ...world(() => 0), rate: Array(400).fill(1e-4) }; assert.ok(account(paid, cal, () => 0.5, { ...OPT, side: 0 }).net < 0 && account(paid, cal, () => -0.5, { ...OPT, side: 0 }).net > 0); assert.deepEqual([account(D, cal, () => 0, OPT).net, account(D, cal, () => null, OPT).trades], [0, 0]);
});
test("le futur ne change aucune décision passée ; bornes de risque actives", () => {
  const D = world(noise(2)), E = { ...D, candles: D.candles.map((k, i) => (i > 130 ? k.map((v, j) => (j && j < 5 ? v * 2 : v)) : k)) }, rule = (X) => (i) => (X.candles[i][4] > X.candles[i - 6][4] ? 0.5 : -0.5); assert.deepEqual(account(D, cal, rule(D), OPT).pos.slice(0, 6), account(E, cal, rule(E), OPT).pos.slice(0, 6));
  assert.ok(account(D, cal, () => 0.5, { ...OPT, maxVol: 0.01 }).pos.every((p) => p < 0.1)); const fall = world((i) => (i > 100 && i < 130 ? -0.02 : 0)); const y = account(fall, cal, () => 0.5, { ...OPT, stop: 0.1 }); assert.equal(y.reduced, true); assert.equal(y.pos.at(-1), 0.25); let k = 0; assert.equal(account(fall, cal, () => (k++ ? null : 0.5), { ...OPT, stop: 0.1 }).pos.at(-1), 0.25, "réduit même sans nouvel avis, une seule fois");
});
test("taille : p de 0,6 avec +1 contre -10 est un pari perdant ; coûts, financement et position précédente comptent", () => {
  const x = { sd: 1, fund: 0, side: 0.5, max: 0.5, was: 0 }; near(edgeBp({ p: 0.6, up: 1, down: 10 }, x), -3.4); assert.equal(SIZING.seuil({ p: 0.6, up: 1, down: 10 }, x), -0.5); assert.equal(SIZING.seuil({ p: 0.5, up: 0.8, down: 0.8 }, x), 0);
  const d = { sd: 200, fund: 0, side: 5.5, max: 0.5, was: 0 }, f = { p: 0.53, up: 0.8, down: 0.8 }; near(edgeBp(f, d), 9.6, 1e-9); assert.equal(SIZING.seuil(f, d), 0); assert.ok(SIZING.fraction(f, d) > 0 && SIZING.fraction(f, d) < 0.5 + 1e-9); assert.equal(SIZING.fraction({ p: 0.5, up: 0.8, down: 0.8 }, { ...d, was: 0.1 }), null); assert.equal(SIZING.fraction({ p: 0.3, up: 0.8, down: 0.8 }, { ...d, was: 0.3 }), -0.5); assert.ok(edgeBp(f, { ...d, fund: 20 }) < 0); assert.equal(SIZING.bande({ score: 0.29 }, d), 0); assert.equal(SIZING.bande({ score: -0.3 }, d), -0.5);
});
test("prévision refusée si absente, en texte, hors bornes ou incomplète", () => {
  for (const f of [null, {}, { p: "0.6", up: 1, down: 1 }, { p: null, up: 1, down: 1 }, { p: 1.1, up: 1, down: 1 }, { p: 0.5, up: NaN, down: 1 }, { p: 0.5, up: 1, down: -1 }]) assert.equal(checkForecast(f, "distribution"), false); assert.equal(checkForecast({ p: 0.5, up: 1, down: 1 }, "distribution"), true); assert.equal(checkForecast({ p: 0.5 }, "score"), false);
});
test("qualité et permutation : une prévision parfaite bat la fréquence passée et le hasard, une constante non", () => {
  const D = world(noise(3), 900), C = [Array.from({ length: 60 }, (_, k) => 300 + 6 * k)], days = C[0], good = new Map(days.map((i) => [i, { p: outcome(D, i) > 0 ? 0.9 : 0.1, up: 1, down: 1 }])), flat = new Map(days.map((i) => [i, { p: 0.5, up: 0.8, down: 0.8 }])); const q = forecastQuality(D, days, good, 60), z = forecastQuality(D, days, flat, 60); assert.ok(q.brierGain > 0.15 && q.hitPct === 100); near(z.brier, 0.25); near(z.sizeErr, z.sizeErrFlat);
  const play = (F) => account(D, C, (i, was) => SIZING.seuil(F.get(i), { sd: 100, fund: 0, side: 1, max: 0.5, was }), { ...OPT, side: 1 }).net; assert.ok(permuted(days, good, play, play(good), 100, rng(1)) < 0.02); assert.equal(permuted(days, flat, play, play(flat), 20, rng(1)), 1);
  near(cashNet(D, [[300]], [[0, 3.65]]), 0.01, 1e-9); assert.equal(cashNet(D, [[300]], [[1e15, 4]]), null);
});
test("même résultat que le moteur d'A1, écrit séparément, quand les bornes de risque sont levées", () => {
  const D = world(noise(7)); D.rate = D.rate.map((_, i) => ((i % 5) - 2) * 1e-5); const days = cal[0], tg = Array(400).fill(null); days.forEach((i, k) => (tg[i] = [0.5, -0.5, 0, 0.2][k % 4])); const end = days.at(-1) + 7, r = run(D, tg, 5.5, days[0], end), last = tg[days.at(-1)], net = Array.from(r.net); net[net.length - 1] -= Math.abs(last) * 5.5e-4;
  near(account(D, cal, (i) => tg[i], OPT).net, stats(net).net, 1e-9);
});
test("intérêts : même taux pour tous sur la part libre, rien par défaut", () => {
  const D = world(() => 0); D.rf = Array(400).fill(1e-4); const go = (q, interest) => account(D, cal, () => q, { ...OPT, side: 0, interest }); near(go(0, "libre").net, go(0, "tout").net); near(go(0.5, "tout").net, go(0, "tout").net); near(go(0.5, "libre").interest / go(0, "libre").interest, 0.5, 2e-2); near(go(0.5, "libre").interest, go(-0.5, "libre").interest); assert.equal(go(0.5, null).net, 0);
});
