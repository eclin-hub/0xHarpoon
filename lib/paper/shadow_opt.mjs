// Ligue parallèle Shadow-Opt (04/12/2026) : Champion vs Challenger optimisé, en comparaison appariée.
//
// Pour chaque stratégie en D2 / D3 (paper/leagues.json), une paire de carnets neufs de 10 000 $ démarrés au même t₀ :
//   · base (« jumeau ») : les paramètres gelés du parent ;
//   · opt : les paramètres du centroïde d'un plateau robuste trouvé autour de ceux du parent (sinon le jumeau à l'identique,
//     « clone témoin »).
// Les deux carnets tournent à chaque cycle horaire sur exactement les actifs résolus du parent (y compris les roulements
// d'univers Polymarket), avec la même porte de régime et les mêmes garde-fous (SIM : 15 % / position, 60 % au total, un pari
// par marché…). Le jumeau plutôt que le carnet du parent : celui-ci porte des positions et une équité d'avant t₀. Aucun
// backtest rétroactif dans les courbes live. Isolation : ce module lit leagues.json et ne l'écrit jamais ; tout est dans
// paper/shadow_opt.json (paper/shadow_book.json reste aux paris fantômes des modèles LLM).
//
// Sélection anti-surapprentissage (optimizeBlueprint) :
//   1. paramètres numériques : blocks.*.params.*, entry.score_above, exit.stop_atr / take_profit_atr / max_hold_hours,
//      bornés par la grammaire (blueprint.BLOCKS, validateBlueprint), entiers pour les fenêtres et les heures ;
//   2. criblage un à un à ±40 % jugé sur le seul Labo (5 graines) → les 3 axes les plus sensibles ;
//   3. grille factorielle à 5 niveaux (−40, −20, 0, +20, +40 %) sur ces axes (125 réglages), protocole 35 graines chacun ;
//   4. cellule valide : protocole réussi, ≥ 30 trades hors Labo, PF hors Labo ≥ 1,10 × celui de la base ;
//   5. plateau : composante connexe de cellules valides voisines (un pas sur un seul axe) d'au moins 4 cellules (une cellule
//      et 3 voisines) ; jamais un pic isolé ;
//   6. réglage retenu : centroïde du plus grand plateau (médiane des niveaux par axe), ramené à la cellule du plateau la plus
//      proche s'il n'en fait pas partie. Sans plateau (ou base sous 30 trades hors Labo, ou budget de temps dépassé) : témoin.
import { BLOCKS, validateBlueprint, inferFamily } from "./blueprint.mjs";
import { newBook, stepBook, bookMetrics, returnCorrelation, SIM, LIVE_BARS } from "./blueprint_eval.mjs";
import { entryGate, trendDirAt } from "./regime_agent.mjs";

export const SHADOW_CFG = Object.freeze({ levels: [-0.4, -0.2, 0, 0.2, 0.4], screen: 0.4, axes: 3, minTrades: 30, gain: 1.1, minPlateau: 4, capital: 10_000, budgetMs: 75_000, keepCurve: 2000 });
// paire pilote n° 1 (validée hors ligne par l'utilisateur, 04/12/2026) : hors de la règle du plateau, marquée « manuel »
export const PILOT = Object.freeze({ parentId: "bp-gh:Deegan4/alphapolybot", set: { "blocks.1.params.lookback": 14, "exit.max_hold_hours": 24, horizon_hours: 24 },
  note: "Réglage validé hors ligne par l'utilisateur (non issu de la règle du plateau : lookback +180 %, hors de la bande ±40 %)." });

const INT_KEY = /lookback|period|window|horizon|smooth|hours/;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const iso = (t) => new Date(t).toISOString();
const getPath = (o, p) => p.split(".").reduce((x, k) => (x == null ? x : x[/^\d+$/.test(k) ? +k : k]), o);
export const setPath = (o, p, v) => { const k = p.split("."); let x = o; for (let i = 0; i < k.length - 1; i++) x = x[/^\d+$/.test(k[i]) ? +k[i] : k[i]]; x[k.at(-1)] = v; return o; };

/* ---------------- espace de paramètres et grille ---------------- */

export function paramSpace(bp) {
  const out = [];
  const add = (path, v, [lo, hi], key) => { if (typeof v === "number" && Number.isFinite(v) && v !== 0) out.push({ path, value: v, lo, hi, int: INT_KEY.test(key) && Number.isInteger(v) }); };
  (bp?.blocks || []).forEach((b, i) => { const spec = BLOCKS[b.type] || {}; for (const [k, v] of Object.entries(b.params || {})) if (Array.isArray(spec[k]) && spec[k].length === 2) add(`blocks.${i}.params.${k}`, v, spec[k], k); });
  add("entry.score_above", bp?.entry?.score_above, [-1, 1], "score_above");
  add("exit.stop_atr", bp?.exit?.stop_atr, [0.5, 5], "stop_atr");
  if (bp?.exit?.take_profit_atr !== undefined) add("exit.take_profit_atr", bp.exit.take_profit_atr, [0.5, 10], "take_profit_atr");
  add("exit.max_hold_hours", bp?.exit?.max_hold_hours, [1, 720], "max_hold_hours");
  return out;
}
export function valueAt(p, f) {
  let v = Math.min(p.hi, Math.max(p.lo, p.value * (1 + f)));
  if (p.int) v = Math.min(p.hi, Math.max(Math.max(1, Math.ceil(p.lo)), Math.round(v)));
  return r4(v);
}
export function variant(bp, sets) {
  const b = structuredClone(bp);
  for (const [path, v] of Object.entries(sets)) setPath(b, path, v);
  return b;
}
// grille factorielle sur les axes retenus : cellules { coord: [indices de niveau], sets: { chemin: valeur } }
export function factorialGrid(axes, levels = SHADOW_CFG.levels) {
  let cells = [{ coord: [], sets: {} }];
  for (const p of axes) cells = cells.flatMap((c) => levels.map((f, li) => ({ coord: [...c.coord, li], sets: { ...c.sets, [p.path]: valueAt(p, f) } })));
  return cells;
}

/* ---------------- plateau ---------------- */

const validCell = (r, baseOos, cfg) => !!r && r.pass === true && (r.oosTrades ?? 0) >= cfg.minTrades && Number.isFinite(r.oosPF) && r.oosPF >= cfg.gain * baseOos;
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
// cells : [{ coord, sets, r }] ; → { cells (composante retenue), centroid (cellule), size } ou null
export function findPlateau(cells, baseOos, cfg = SHADOW_CFG) {
  const ok = cells.filter((c) => validCell(c.r, baseOos, cfg)), key = (c) => c.coord.join(","), byKey = new Map(ok.map((c) => [key(c), c])), seen = new Set(), comps = [];
  for (const c of ok) {
    if (seen.has(key(c))) continue;
    const comp = [], stack = [c]; seen.add(key(c));
    while (stack.length) {
      const x = stack.pop(); comp.push(x);
      for (let a = 0; a < x.coord.length; a++) for (const d of [-1, 1]) {
        const k = x.coord.map((v, j) => (j === a ? v + d : v)).join(",");
        if (byKey.has(k) && !seen.has(k)) { seen.add(k); stack.push(byKey.get(k)); }
      }
    }
    comps.push(comp);
  }
  const big = comps.filter((c) => c.length >= cfg.minPlateau)
    .sort((a, b) => b.length - a.length || median(b.map((c) => c.r.oosPF)) - median(a.map((c) => c.r.oosPF)))[0];
  if (!big) return null;
  const dims = big[0].coord.length, mid = Array.from({ length: dims }, (_, a) => Math.round(median(big.map((c) => c.coord[a]))));
  const dist = (c) => c.coord.reduce((s, v, a) => s + Math.abs(v - mid[a]), 0);
  const centroid = [...big].sort((x, y) => dist(x) - dist(y) || y.r.oosPF - x.r.oosPF)[0];
  return { cells: big, centroid, size: big.length, exact: dist(centroid) === 0 };
}

/* ---------------- optimisation (évaluateur injecté : evaluateGrid en production, faux évaluateur en test) ---------------- */
// evaluate(bps, { mode: "lab" | "p35", budgetMs }) → { results: [r | null], timedOut }
// r (p35) : { pass, labPF, labTrades, oosPF, oosTrades, maxDrawdown, survival } ; r (lab) : { pf, trades, dd }
export async function optimizeBlueprint(bp, evaluate, { cfg = SHADOW_CFG, now = Date.now() } = {}) {
  const t0 = Date.now(), fam = { family: inferFamily(bp) };
  const space = paramSpace(bp), spent = () => Date.now() - t0, left = () => cfg.budgetMs - spent();
  const temoin = (reason, extra = {}) => ({ status: "témoin", reason, sets: {}, tried: extra.tried ?? 0, ms: spent(), at: iso(now), ...extra });
  if (!space.length) return temoin("aucun paramètre numérique à optimiser");
  // 1. base au protocole 35
  const b0 = await evaluate([{ ...bp, ...fam }], { mode: "p35", budgetMs: left() }), base = b0.results[0];
  if (!base) return temoin("budget de temps dépassé (base)");
  const baseInfo = { oosPF: r3(base.oosPF), oosTrades: base.oosTrades, pass: base.pass, maxDrawdown: r3(base.maxDrawdown) };
  if ((base.oosTrades ?? 0) < cfg.minTrades || !Number.isFinite(base.oosPF)) return temoin(`base sous-échantillonnée : ${base.oosTrades ?? 0} trades hors Labo < ${cfg.minTrades}`, { base: baseInfo, tried: 1 });
  // 2. criblage un à un sur le Labo
  const screen = space.flatMap((p) => [-cfg.screen, cfg.screen].map((f) => ({ p, bp: variant(bp, { [p.path]: valueAt(p, f) }) })))
    .filter((x) => validateBlueprint(x.bp).ok);
  const sLab = await evaluate([{ ...bp, ...fam }, ...screen.map((x) => ({ ...x.bp, ...fam }))], { mode: "lab", budgetMs: left() });
  if (sLab.timedOut) return temoin("budget de temps dépassé (criblage)", { base: baseInfo, tried: 1 + screen.length });
  const labBase = sLab.results[0]?.pf ?? 0, sens = new Map();
  screen.forEach((x, k) => { const pf = sLab.results[k + 1]?.pf; if (Number.isFinite(pf)) sens.set(x.p.path, Math.max(sens.get(x.p.path) ?? 0, Math.abs(pf - labBase))); });
  const axes = space.filter((p) => sens.has(p.path)).sort((a, b) => sens.get(b.path) - sens.get(a.path)).slice(0, cfg.axes);
  if (!axes.length) return temoin("criblage sans effet mesurable", { base: baseInfo, tried: 1 + screen.length });
  // 3. grille factorielle au protocole 35
  const cells = factorialGrid(axes, cfg.levels).map((c) => ({ ...c, bp: variant(bp, c.sets) })).filter((c) => validateBlueprint(c.bp).ok);
  const g = await evaluate(cells.map((c) => ({ ...c.bp, ...fam })), { mode: "p35", budgetMs: left() });
  const tried = 1 + screen.length + cells.length;
  if (g.timedOut) return temoin("budget de temps dépassé (grille)", { base: baseInfo, tried, axes: axes.map((a) => a.path) });
  cells.forEach((c, k) => { c.r = g.results[k]; });
  const valid = cells.filter((c) => validCell(c.r, base.oosPF, cfg)).length;
  const pl = findPlateau(cells, base.oosPF, cfg);
  const common = { base: baseInfo, tried, axes: axes.map((a) => a.path), grid: cells.length, valid };
  if (!pl) return temoin(valid ? `pas de plateau : ${valid} cellule(s) valide(s) isolée(s) ou en groupe < ${cfg.minPlateau}` : `aucune cellule valide (protocole réussi, ≥ ${cfg.minTrades} trades, PF hors Labo ≥ ${cfg.gain} × base)`, common);
  const c = pl.centroid;
  return { status: "plateau", reason: `plateau de ${pl.size} cellules${pl.exact ? "" : " (centroïde ramené à la cellule la plus proche)"}`, sets: c.sets, ms: spent(), at: iso(now), ...common,
    plateau: { size: pl.size, oosPF: { min: r3(Math.min(...pl.cells.map((x) => x.r.oosPF))), median: r3(median(pl.cells.map((x) => x.r.oosPF))) } },
    chosen: { oosPF: r3(c.r.oosPF), oosTrades: c.r.oosTrades, labPF: r3(c.r.labPF), maxDrawdown: r3(c.r.maxDrawdown) } };
}

/* ---------------- état shadow_opt.json ---------------- */

export const emptyShadow = () => ({ version: 1, updatedAt: null, pairs: [], queue: [], log: [] });
const note = (st, now, text) => { st.log = [...(st.log || []), { at: iso(now), text }].slice(-80); };
export function diffOf(base, opt) {
  const paths = [...new Set([...paramSpace(base).map((p) => p.path), "horizon_hours"])];
  return paths.map((p) => ({ path: p, from: getPath(base, p), to: getPath(opt, p) })).filter((d) => d.from !== d.to);
}
// nouvelle paire : deux carnets neufs au même t₀ ; universe et assets du parent relus à chaque cycle
export function newPair(parent, optBp, selection, { now = Date.now(), source = selection?.status ?? "témoin", cfg = SHADOW_CFG } = {}) {
  const base = structuredClone(parent.blueprint);
  return { id: `${parent.id}-opt`, parentId: parent.id, parentName: parent.name, family: parent.family ?? inferFamily(base), divisionAtT0: parent.division, division: parent.division,
    status: "live", source, t0: iso(now), parentSince: parent.d2?.since ?? null, selection, diff: diffOf(base, optBp),
    base: { blueprint: base, book: newBook(cfg.capital), metrics: null }, opt: { blueprint: optBp, book: newBook(cfg.capital), metrics: null }, paired: null };
}
export const parentsOf = (leagues) => (leagues?.entries || []).filter((e) => (e.division === "D2" || e.division === "D3") && e.blueprint);

// file d'attente : parents en D2 / D3 sans paire, dans l'ordre d'entrée (d2.since) ; la paire pilote n'y passe jamais
export function refreshQueue(shadow, leagues) {
  const st = shadow || emptyShadow(), have = new Set(st.pairs.map((p) => p.parentId));
  const want = parentsOf(leagues).filter((e) => !have.has(e.id)).sort((a, b) => String(a.d2?.since ?? "").localeCompare(String(b.d2?.since ?? ""))).map((e) => e.id);
  st.queue = [...(st.queue || []).filter((id) => want.includes(id)), ...want.filter((id) => !(st.queue || []).includes(id))];
  return st;
}
export function seedPilot(shadow, leagues, { now = Date.now(), pilot = PILOT } = {}) {
  const st = shadow || emptyShadow(), parent = parentsOf(leagues).find((e) => e.id === pilot.parentId);
  if (!parent || st.pairs.some((p) => p.parentId === parent.id)) return st;
  const opt = variant(parent.blueprint, pilot.set), v = validateBlueprint(opt);
  if (!v.ok) { note(st, now, `paire pilote refusée : ${v.errors.join(" ; ")}`); return st; }
  st.pairs.push(newPair(parent, v.value, { status: "manuel", reason: pilot.note, sets: pilot.set, at: iso(now) }, { now, source: "manuel" }));
  st.queue = (st.queue || []).filter((id) => id !== parent.id);
  note(st, now, `paire pilote ${parent.name} : ${diffOf(parent.blueprint, v.value).map((d) => `${d.path.split(".").at(-1)} ${d.from} → ${d.to}`).join(", ")}`);
  return st;
}
// une seule grille par cycle (contrainte de durée du job horaire) : premier parent de la file
export async function spawnNext(shadow, leagues, evaluate, { now = Date.now(), cfg = SHADOW_CFG, max = 1 } = {}) {
  const st = refreshQueue(shadow, leagues), done = [];
  for (let k = 0; k < max && st.queue.length; k++) {
    const id = st.queue.shift(), parent = parentsOf(leagues).find((e) => e.id === id);
    if (!parent) continue;
    const sel = await optimizeBlueprint(parent.blueprint, evaluate, { cfg, now });
    const opt = sel.status === "plateau" ? variant(parent.blueprint, sel.sets) : structuredClone(parent.blueprint);
    st.pairs.push(newPair(parent, opt, sel, { now, cfg }));
    note(st, now, `${parent.name} : ${sel.status === "plateau" ? `challenger optimisé (${sel.reason})` : `clone témoin (${sel.reason})`} · ${sel.tried ?? 0} réglage(s), ${((sel.ms ?? 0) / 1000).toFixed(1)} s`);
    done.push(id);
  }
  return { state: st, spawned: done };
}

/* ---------------- pas horaire des paires ---------------- */

const lastIdx = (live) => (T) => (live.series[T]?.c.length ? live.series[T].c.length - 1 : null);
const lastT = (live) => Math.max(0, ...Object.values(live.series || {}).map((s) => s.t?.at(-1) || 0));
const metricsOf = (b) => { const m = bookMetrics(b); return { trades: m.trades, winRate: r3(m.winRate), profitFactor: r3(m.profitFactor), maxDrawdown: r3(m.maxDrawdown), equity: r3(m.equity), totalReturn: r3(m.totalReturn), psr: r3(m.psr) }; };
const trim = (b, n) => { if (b.curve.length > n) b.curve = b.curve.slice(-n); if (b.returns.length > n) b.returns = b.returns.slice(-n); };
export function pairedStats(pair) {
  const a = pair.base.metrics, b = pair.opt.metrics, d = (x, y) => (x == null || y == null ? null : r3(y - x));
  return { dPF: d(a?.profitFactor, b?.profitFactor), dReturn: d(a?.totalReturn, b?.totalReturn), dMaxDD: d(a?.maxDrawdown, b?.maxDrawdown),
    trades: { base: a?.trades ?? 0, opt: b?.trades ?? 0 }, corr: r3(returnCorrelation(pair.base.book.returns, pair.opt.book.returns)), hours: pair.base.book.returns.length };
}
// leagues : état APRÈS stepLeagues du cycle (assets résolus du parent) ; jamais modifié ici
export function stepShadow(shadow, leagues, live, { now = Date.now(), regime = null, cfg = SHADOW_CFG } = {}) {
  const st = shadow || emptyShadow(), t = lastT(live || { series: {} });
  for (const pair of st.pairs) {
    if (pair.status !== "live") continue;
    const parent = (leagues?.entries || []).find((e) => e.id === pair.parentId);
    if (!parent || (parent.division !== "D2" && parent.division !== "D3")) {
      Object.assign(pair, { status: "gelée", frozenAt: iso(now), frozenReason: parent ? `parent en ${parent.division}${parent.outReason ? ` (${parent.outReason})` : ""}` : "parent introuvable", division: parent?.division ?? null });
      note(st, now, `${pair.parentName} : paire gelée (${pair.frozenReason})`);
      continue;
    }
    pair.division = parent.division;
    const assets = (parent.assets || []).filter((k) => live.series?.[k]?.c?.length), side = parent.blueprint.side;
    const gate = regime?.regime ? (T, dir, s, i) => entryGate(regime.regime, parent.family, dir, trendDirAt(s, i), side) : null;
    for (const arm of [pair.base, pair.opt]) {
      if (t && assets.length && (!arm.book.lastT || t > arm.book.lastT)) stepBook(arm.book, { ...arm.blueprint, universe: assets, family: parent.family }, live.series, lastIdx(live), t, SIM, gate, LIVE_BARS);
      trim(arm.book, cfg.keepCurve);
      arm.metrics = metricsOf(arm.book);
    }
    pair.paired = pairedStats(pair);
  }
  st.updatedAt = iso(now);
  return st;
}
