// Rejeu d'ablation A1 : node scripts/research_ablation.mjs [--reserve] ; sans --reserve, la dernière tranche n'est ni calculée ni montrée.
import { readFile, writeFile } from "node:fs/promises";
import { load } from "./research_ablation_data.mjs";
import { GROUPS, macroAt, scores, targets, run, stats, witness, blockCI, allWeights, holm, realityCheck, shift, rng } from "../lib/research/ablation.mjs";
const root = new URL("../docs/research/", import.meta.url), S = JSON.parse(await readFile(new URL("ablation_a1.json", root), "utf8")), open = process.argv.includes("--reserve"), r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 1e4) / 1e4;
const sum = (a) => a.reduce((s, x) => s + x, 0), macroRaw = await Promise.all(["DGS2", "VIXCLS"].map(async (id) => [id, await load(id)])), W = allWeights(S.weights), bill = await load("DGS3MO"), out = { id: S.id, end: S.end, variants: W.length, reserveOpened: open, assets: {} };
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
for (const [coin, cost] of Object.entries(S.assets)) {
  if (only && !only.includes(coin)) continue;
  const D = await load(coin), x = { ...D, ...scores(D, macroRaw.map(([id, o]) => macroAt(id, o))) }, n = D.candles.length, C = cost.feeBp + cost.slipBp, rnd = rng(S.placebo.seed);
  const a0 = GROUPS.reduce((m, g) => Math.max(m, x.scores[g].findIndex((v) => v !== null)), 0), m = n - a0, d1 = a0 + Math.floor(m * S.split.dev), v1 = a0 + Math.floor(m * (S.split.dev + S.split.validation)), day = (i) => new Date(D.candles[i][0]).toISOString().slice(0, 10);
  // bon du Trésor à 3 mois sur les mêmes jours calendaires, taux du jour connu, intérêt simple composé chaque bougie
  const rf = (a, b) => { let e = 1; for (let j = a; j < b; j++) { const t = D.candles[j][0], y = bill.findLast(([d]) => d + 2 * 864e5 <= t)[1]; e *= 1 + (y / 100) * (4 / 8760); } return (e - 1) * 100; };
  const go = (w, a, b, k = 1, sc = x.scores) => { const t = targets(sc, w, S); return { t, ...run(x, t, C, a, b, k) }; }, line = (w, a, b) => { const y = go(w, a, b), y2 = go(w, a, b, 2), s = stats(y.net), wi = stats(witness(x, y.net, C, a, b)); return { net: r2(s.net), riskFree: r2(rf(a, b)), net2: r2(stats(y2.net).net), dd: r2(s.dd), vol: r2(s.vol), exposure: r2(y.exposure * 100), decisions: y.t.slice(a, b).filter((v) => v !== null).length, days: r2((b - a) / 6), trades: y.trades, vsWitness: r2(s.net - wi.net), ddVsWitness: r2(s.dd - wi.dd) }; };
  const base = go(S.base, a0, v1), slots = Array.from({ length: v1 - a0 }, (_, i) => a0 + i), T = {}, mask = (i, j) => S.base.map((v, q) => (q === i || q === j ? 0 : v)), diffSum = (p, q) => sum(p.net) - sum(q.net);
  for (const [g, name] of GROUPS.entries()) {
    const y = go(mask(g), a0, v1), d = base.net.map((v, i) => v - y.net[i]), known = slots.filter((i) => base.t[i] !== null && y.t[i] !== null), real = sum(d), ex = stats(base.net), ey = stats(y.net);
    let hit = 0; for (let k = 0; k < S.placebo.shifts; k++) { const h = S.placebo.minShiftBars + Math.floor(rnd() * (v1 - a0 - 2 * S.placebo.minShiftBars)), z = go(S.base, a0, v1, 1, { ...x.scores, [name]: shift(x.scores[name], h, a0, v1) }); if (diffSum(z, y) >= real) hit++; }
    const solo = S.base.map((_, q) => (q === g ? 1 : 0)), ci = blockCI(d, S.bootstrap, rnd);
    T[name] = { n: known.length, signChangedPct: r2((known.filter((i) => Math.sign(base.t[i]) !== Math.sign(y.t[i])).length / known.length) * 100), flips: known.filter((i) => base.t[i] * y.t[i] < 0).length, effectNet: r2(ex.net - ey.net), effectBpDay: r2((real / d.length) * 6e4), ci95BpDay: ci.map((v) => r2((v / 100 / d.length) * 6e4)), effectNet2: r2(stats(go(S.base, a0, v1, 2).net).net - stats(go(mask(g), a0, v1, 2).net).net), effectDD: r2(ex.dd - ey.dd), placeboP: r4((1 + hit) / (1 + S.placebo.shifts)), alone: line(solo, a0, v1) };
  }
  const pairs = []; for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) pairs.push([`${GROUPS[i]} x ${GROUPS[j]}`, r2((sum(base.net) - sum(go(mask(i), a0, v1).net) - sum(go(mask(j), a0, v1).net) + sum(go(mask(i, j), a0, v1).net)) * 100)]);
  const all = W.map((w) => ({ w, dev: stats(go(w, a0, d1).net).net })), best = all.reduce((p, q) => (q.dev > p.dev ? q : p)), nets = W.map((w) => go(w, a0, v1).net), pBest = realityCheck(nets, S.bootstrap, rng(S.placebo.seed + 1));
  // désaccord : bougies suivantes, selon que les scores vont ou non dans le même sens
  const dis = (i) => { const v = GROUPS.map((g) => x.scores[g][i]), q = sum(v.map(Math.abs)); return q ? 1 - Math.abs(sum(v)) / q : 0; }, act = slots.slice(1).filter((j) => base.t[j - 1]), med = [...act].map((j) => dis(j - 1)).sort((p, q) => p - q)[Math.floor(act.length / 2)], bp = (L) => (L.length ? r2((sum(L.map((j) => base.net[j - a0])) / L.length) * 1e4) : null);
  const vol = (j) => x.scores.volatilite[j - 1] < 0;
  out.assets[coin] = { cost, missingFunding: x.missing.slice(a0).filter(Boolean).length, periods: { dev: [day(a0), day(d1 - 1)], validation: [day(d1), day(v1 - 1)], reserve: [day(v1), day(n - 1)] }, bars: { dev: d1 - a0, validation: v1 - d1, reserve: n - v1 }, base: line(S.base, a0, v1), passive: r2(stats(run(x, Array(n).fill(S.size), C, a0, v1).net).net), groups: T, interactions: Object.fromEntries(pairs),
    disagreement: { median: r2(med), agreeBpPerBar: bp(act.filter((j) => dis(j - 1) <= med)), disagreeBpPerBar: bp(act.filter((j) => dis(j - 1) > med)), n: act.length }, regime: { volUpBpPerBar: bp(act.filter(vol)), volDownBpPerBar: bp(act.filter((j) => !vol(j))) },
    selection: { weights: best.w, dev: line(best.w, a0, d1), validation: line(best.w, d1, v1), realityP: r4(pBest), positiveDev: all.filter((q) => q.dev > 0).length },
    ...(open ? { reserve: { base: line(S.base, v1, n), selected: line(best.w, v1, n), passive: r2(stats(run(x, Array(n).fill(S.size), C, v1, n).net).net) } } : {}) };
}
const cells = Object.entries(out.assets).flatMap(([c, a]) => GROUPS.map((g) => a.groups[g])); holm(cells.map((x) => x.placeboP)).forEach((p, i) => (cells[i].holmP = r4(p)));
if (!only) await writeFile(new URL("ablation_a1_result.json", root), JSON.stringify(out, null, 1) + "\n");
for (const [c, a] of Object.entries(out.assets)) { console.log(`\n${c} ${a.periods.dev[0]} → ${a.periods.validation[1]} base`, JSON.stringify(a.base), "passif", a.passive); console.table(Object.fromEntries(GROUPS.map((g) => { const { alone, ci95BpDay, ...z } = a.groups[g]; return [g, { ...z, ci: ci95BpDay.join(" ; "), seul: alone.net }]; }))); console.log(JSON.stringify({ interactions: a.interactions, désaccord: a.disagreement, régime: a.regime, choix: a.selection, réserve: a.reserve })); }
