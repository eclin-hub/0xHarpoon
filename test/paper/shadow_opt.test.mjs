// Ligue parallèle Shadow-Opt : grille, plateau robuste, paire pilote, une grille par cycle, isolation de leagues.json,
// statistiques appariées et onglet « Shadow-Opt vs Classique ».
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { paramSpace, valueAt, variant, factorialGrid, findPlateau, optimizeBlueprint, seedPilot, spawnNext, refreshQueue, stepShadow, emptyShadow, diffOf, PILOT, SHADOW_CFG } from "../../lib/paper/shadow_opt.mjs";
import { evaluateGrid } from "../../scripts/research_grid.mjs";
import { generateScenario } from "../../lib/paper/synthetic_market.mjs";
import { validateBlueprint } from "../../lib/paper/blueprint.mjs";

const BP = { name: "Mean reversion des cotes Polymarket BTC/ETH", thesis: "t", universe: ["BTC"], side: "both", horizon_hours: 48,
  blocks: [{ type: "polymarket_edge", weight: 0.7, params: { min_move: 0.05 } }, { type: "momentum", weight: -0.3, params: { lookback: 5 } }, { type: "volatility_regime", weight: 0.2, params: { lookback: 20, max_atr_pct: 0.08 } }],
  entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 48 } };
const parent = (over = {}) => ({ id: PILOT.parentId, name: BP.name, division: "D3", family: "mean_reversion", blueprint: structuredClone(BP), assets: ["BTC"], d2: { since: "2026-11-30T02:10:32.194Z" }, ...over });

test("espace de paramètres : chemins attendus, bornes de la grammaire, entiers pour fenêtres et heures", () => {
  const sp = paramSpace(BP), paths = sp.map((p) => p.path);
  assert.deepEqual(paths, ["blocks.0.params.min_move", "blocks.1.params.lookback", "blocks.2.params.lookback", "blocks.2.params.max_atr_pct", "entry.score_above", "exit.stop_atr", "exit.take_profit_atr", "exit.max_hold_hours"]);
  const lb = sp.find((p) => p.path === "blocks.1.params.lookback"), hold = sp.find((p) => p.path === "exit.max_hold_hours"), mm = sp[0];
  assert.equal(lb.int, true); assert.equal(valueAt(lb, 0.4), 7); assert.equal(valueAt(lb, -0.4), 3); assert.equal(valueAt(hold, -0.4), 29);
  assert.equal(mm.int, false); assert.equal(valueAt(mm, 0.2), 0.06); assert.equal(valueAt({ ...mm, value: 0.45 }, 0.4), 0.5);   // bornée à 0,5
  assert.equal(valueAt({ path: "x", value: 2, lo: 2, hi: 200, int: true }, -0.4), 2);
  assert.equal(factorialGrid(sp.slice(0, 3)).length, 125);
  assert.equal(BP.blocks[1].params.lookback, 5, "variant ne modifie pas l'original");
  assert.equal(variant(BP, { "blocks.1.params.lookback": 9 }).blocks[1].params.lookback, 9);
});

// grille 5 × 5 fictive : r(coord) fourni
const grid2 = (fn) => { const cells = []; for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) cells.push({ coord: [a, b], sets: { x: a, y: b }, r: fn(a, b) }); return cells; };
const ok = (pf, trades = 100) => ({ pass: true, oosPF: pf, oosTrades: trades, labPF: pf });

test("plateau : un pic isolé est refusé ; un plateau donne son centroïde ; trades et gain minimums", () => {
  // pic isolé (PF 3) entouré de cellules médiocres
  assert.equal(findPlateau(grid2((a, b) => (a === 4 && b === 4 ? ok(3) : ok(1.0))), 1.2), null);
  // plateau 3 × 3 en haut à droite + pic isolé plus haut ailleurs : le plateau gagne, centroïde (3, 3)
  const pl = findPlateau(grid2((a, b) => (a >= 2 && b >= 2 ? ok(1.5) : a === 0 && b === 0 ? ok(5) : ok(1.0))), 1.2);
  assert.equal(pl.size, 9); assert.deepEqual(pl.centroid.coord, [3, 3]); assert.equal(pl.exact, true);
  // plateau en anneau : la médiane (2, 2) est le trou central → cellule du plateau la plus proche
  const L = findPlateau(grid2((a, b) => (a >= 1 && a <= 3 && b >= 1 && b <= 3 && !(a === 2 && b === 2) ? ok(1.6) : ok(1))), 1.2);
  assert.equal(L.size, 8); assert.equal(L.exact, false); assert.ok(L.cells.some((c) => c.coord.join() === L.centroid.coord.join()));
  // trop peu de trades, protocole échoué, gain < 10 % : invalides
  assert.equal(findPlateau(grid2(() => ok(1.5, 29)), 1.2), null);
  assert.equal(findPlateau(grid2(() => ({ ...ok(1.5), pass: false })), 1.2), null);
  assert.equal(findPlateau(grid2(() => ok(1.31)), 1.2), null);   // 1,31 < 1,10 × 1,2 = 1,32
  assert.equal(findPlateau(grid2(() => ok(1.33)), 1.2).size, 25);
});

// faux évaluateur : PF hors Labo = fonction des paramètres de la variante
const fakeEval = (pfOf, { trades = 200, lab = (bp) => pfOf(bp) } = {}) => async (bps, { mode }) => ({ timedOut: false,
  results: bps.map((bp) => (mode === "lab" ? { pf: lab(bp), trades } : { pass: pfOf(bp) > 1.2, oosPF: pfOf(bp), oosTrades: trades, labPF: lab(bp), maxDrawdown: 0.05, survival: 1 })) });

test("optimisation : plateau → centroïde ; base sous 30 trades, plateau absent ou budget dépassé → clone témoin", async () => {
  // le PF monte avec le lookback du momentum et la durée max, large plateau
  const pf = (bp) => 1.2 + 0.03 * bp.blocks[1].params.lookback + (bp.exit.max_hold_hours < 40 ? 0.2 : 0);
  const r = await optimizeBlueprint(BP, fakeEval(pf));
  assert.equal(r.status, "plateau"); assert.ok(r.plateau.size >= 4); assert.ok(r.chosen.oosPF >= 1.1 * r.base.oosPF);
  assert.ok(r.axes.includes("blocks.1.params.lookback") && r.axes.includes("exit.max_hold_hours"));
  assert.ok(Object.keys(r.sets).length === r.axes.length);
  const few = await optimizeBlueprint(BP, fakeEval(() => 2, { trades: 12 }));
  assert.equal(few.status, "témoin"); assert.match(few.reason, /sous-échantillonnée/);
  const flat = await optimizeBlueprint(BP, fakeEval(() => 1.3));
  assert.equal(flat.status, "témoin"); assert.match(flat.reason, /aucune cellule valide/);
  const slow = await optimizeBlueprint(BP, async (bps) => ({ timedOut: true, results: bps.map(() => null) }));
  assert.equal(slow.status, "témoin"); assert.match(slow.reason, /budget/);
});

test("paire pilote : réglage manuel imposé, diff lisible, semée une seule fois", () => {
  const leagues = { entries: [parent()] };
  let st = seedPilot(emptyShadow(), leagues, { now: Date.UTC(2026, 11, 4, 23) });
  assert.equal(st.pairs.length, 1);
  const p = st.pairs[0];
  assert.equal(p.source, "manuel"); assert.equal(p.id, `${PILOT.parentId}-opt`); assert.equal(p.t0, "2026-12-04T23:00:00.000Z");
  assert.deepEqual(p.diff, [{ path: "blocks.1.params.lookback", from: 5, to: 14 }, { path: "exit.max_hold_hours", from: 48, to: 24 }, { path: "horizon_hours", from: 48, to: 24 }]);
  assert.equal(p.base.book.equity, 10_000); assert.equal(p.opt.book.equity, 10_000);
  assert.equal(p.base.blueprint.blocks[1].params.lookback, 5); assert.ok(validateBlueprint(p.opt.blueprint).ok);
  st = seedPilot(st, leagues); assert.equal(st.pairs.length, 1);
  assert.equal(seedPilot(emptyShadow(), { entries: [parent({ division: "OUT" })] }).pairs.length, 0);
});

test("une seule grille par cycle : file d'attente par date d'entrée, les suivants aux cycles suivants", async () => {
  const mk = (id, since) => ({ ...parent({ id, d2: { since } }), division: "D2", name: id });
  const leagues = { entries: [mk("c", "2026-12-03T00:00:00Z"), mk("a", "2026-12-01T00:00:00Z"), mk("b", "2026-12-02T00:00:00Z"), { ...mk("z", "2026-12-01T00:00:00Z"), division: "OUT" }] };
  let calls = 0;
  const ev = async (bps, o) => { calls++; return fakeEval(() => 1.3)(bps, o); };
  const r1 = await spawnNext(emptyShadow(), leagues, ev, { max: 1 });
  assert.deepEqual(r1.spawned, ["a"]); assert.deepEqual(r1.state.queue, ["b", "c"]); assert.equal(r1.state.pairs[0].source, "témoin");
  const r2 = await spawnNext(r1.state, leagues, ev, { max: 1 });
  assert.deepEqual(r2.spawned, ["b"]); assert.deepEqual(r2.state.queue, ["c"]);
  assert.ok(calls > 0);
  assert.deepEqual(refreshQueue(r2.state, { entries: [] }).queue, []);
  const src = readFileSync(new URL("../../scripts/paper.mjs", import.meta.url), "utf8");
  assert.match(src, /spawnNext\(shadowOpt, leagues, [^\n]*max: 1 \}\)/);
  assert.match(src, /writeJson\(FILES\.shadowOpt, shadowOpt\)/);
  assert.doesNotMatch(readFileSync(new URL("../../lib/paper/shadow_opt.mjs", import.meta.url), "utf8"), /writeJson|FILES\.leagues/);
});

test("pas horaire : mêmes actifs que le parent, leagues.json intact, carnets neufs, stats appariées, gel si le parent sort", () => {
  const sc = generateScenario(3, { bars: 400, assets: ["BTC"] }), full = sc.series.BTC, T0 = Date.UTC(2026, 11, 1);
  const leagues = { entries: [{ ...parent({ division: "D2" }), blueprint: { ...BP, blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }], entry: { score_above: 0.2 } } }] };
  let st = seedPilot(emptyShadow(), { entries: [{ ...leagues.entries[0], blueprint: BP }] }, { now: T0 });
  st.pairs[0].base.blueprint = leagues.entries[0].blueprint;
  st.pairs[0].opt.blueprint = { ...leagues.entries[0].blueprint, blocks: [{ type: "momentum", weight: 1, params: { lookback: 24 } }] };
  const before = JSON.stringify(leagues);
  for (let i = 120; i < 400; i++) {
    const s = Object.fromEntries(Object.entries(full).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.slice(0, i + 1)]));
    s.t = s.c.map((_, k) => T0 + k * 3600e3);
    st = stepShadow(st, leagues, { series: { BTC: s } }, { now: T0 + i * 3600e3 });
  }
  assert.equal(JSON.stringify(leagues), before, "leagues.json n'est jamais modifié");
  const p = st.pairs[0];
  assert.equal(p.status, "live"); assert.ok(p.base.metrics.trades > 0 && p.opt.metrics.trades > 0, JSON.stringify([p.base.metrics, p.opt.metrics]));
  assert.equal(p.base.book.returns.length, 280);
  assert.ok(p.paired.corr != null && p.paired.corr > -1 && p.paired.corr <= 1);
  assert.equal(p.paired.dPF, Math.round((p.opt.metrics.profitFactor - p.base.metrics.profitFactor) * 1e3) / 1e3);
  // parent éliminé → paire gelée, plus de pas
  const n = p.opt.book.returns.length;
  st = stepShadow(st, { entries: [{ ...leagues.entries[0], division: "OUT", outReason: "PF < 1" }] }, { series: { BTC: full } }, { now: T0 + 500 * 3600e3 });
  assert.equal(st.pairs[0].status, "gelée"); assert.match(st.pairs[0].frozenReason, /OUT/); assert.equal(st.pairs[0].opt.book.returns.length, n);
});

test("evaluateGrid : protocole 35 en parallèle, budget nul → rien d'évalué", async () => {
  const bp = { ...BP, universe: ["BTC", "ETH"], blocks: [{ type: "momentum", weight: 1, params: { lookback: 24 } }] };
  const r = await evaluateGrid([bp, { ...bp, entry: { score_above: 0.5 } }], { workers: 2, mode: "p35" });
  assert.equal(r.timedOut, false); assert.equal(r.results.length, 2);
  for (const x of r.results) { assert.equal(typeof x.pass, "boolean"); assert.ok(x.oosTrades >= 0 && Number.isFinite(x.maxDrawdown)); }
  const z = await evaluateGrid([bp, bp, bp], { workers: 1, mode: "lab", budgetMs: -1 });
  assert.equal(z.timedOut, true); assert.ok(z.results.every((x) => x === null));
});

test("onglet Shadow-Opt vs Classique : diff lisible, deltas, verdict, courbes, enregistrement", () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(new URL("../../public/shadow_core.js", import.meta.url), "utf8") + "\nglobalThis.ShadowCore = ShadowCore;", ctx);
  const { pairsModel } = ctx.ShadowCore;
  const pair = seedPilot(emptyShadow(), { entries: [parent()] }, { now: Date.UTC(2026, 11, 4, 23) }).pairs[0];
  pair.base.metrics = { trades: 8, profitFactor: 1.2, totalReturn: 0.01, maxDrawdown: 0.03, winRate: 0.5 };
  pair.opt.metrics = { trades: 9, profitFactor: 1.5, totalReturn: 0.025, maxDrawdown: 0.02, winRate: 0.6 };
  pair.paired = { dPF: 0.3, dReturn: 0.015, dMaxDD: -0.01, corr: 0.42 };
  pair.base.book.curve = Array.from({ length: 300 }, (_, k) => [k * 3600e3, 10_000 + k]);
  const m = pairsModel({ pairs: [pair, { ...pair, id: "x", status: "gelée", source: "témoin", diff: [] }], queue: ["q1"], updatedAt: "2026-12-05T00:00:00Z" }, { now: Date.UTC(2026, 11, 5, 5) });
  const r = m.rows[0];
  assert.deepEqual(JSON.parse(JSON.stringify(r.diff.map((d) => d.text))), ["lookback : 5 → 14", "max_hold : 48 h → 24 h", "horizon : 48 h → 24 h"]);
  assert.equal(r.delta.pf, "+0,30"); assert.equal(r.delta.ret, "+1,50 pt"); assert.equal(r.delta.dd, "−1,0 pt"); assert.equal(r.delta.ddTone, "up"); assert.equal(r.delta.corr, "0,42");
  assert.equal(r.verdict.text, "challenger devant"); assert.equal(r.source, "manuel (pilote)"); assert.equal(r.hours, 6);
  assert.equal(r.curves.base.length, 120);
  assert.equal(m.rows[1].live, false); assert.equal(m.stats.pairs, 1); assert.deepEqual(JSON.parse(JSON.stringify(m.queue)), ["q1"]);
  assert.match(ctx.ShadowCore.verdict({}, { trades: 2 }, { trades: 9 }).text, /trop tôt/);
  assert.equal(pairsModel(null).empty, true);
  const core = readFileSync(new URL("../../public/core.js", import.meta.url), "utf8"), html = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8"), snap = readFileSync(new URL("../../scripts/snapshot.mjs", import.meta.url), "utf8");
  assert.match(core, /id: "shadowopt", t: "Shadow-Opt", s: "Shadow-Opt", sp: "recherche"/); assert.match(html, /shadow_core\.js[\s\S]*shadow_opt\.js/); assert.match(snap, /"shadow_core\.js", "shadow_opt\.js"/);
  assert.match(readFileSync(new URL("../../lib/paper/store.mjs", import.meta.url), "utf8"), /"shadow_opt\.json"/);
  assert.deepEqual(diffOf(BP, BP), []);
  assert.equal(SHADOW_CFG.minTrades, 30); assert.equal(SHADOW_CFG.gain, 1.1);
});
