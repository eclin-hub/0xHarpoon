// Project Dionysos · Sélection immunitaire Gen-4 : au lieu d'une mutation paramétrique aveugle, on autopsie les pertes.
// Quand une stratégie est éliminée de D2, ses 5 pires trades perdants (gardés au moment de la relégation : e.autopsy) sont
// replacés dans leur contexte physique d'ouverture, recalculé sur les séries réelles (league_market.json) :
//   exposant de Hurst (128 rendements avant l'ouverture), température d'information (6 h / 168 h), tendance 7 jours.
// Diagnostic : le régime commun à au moins 3 des 5 pertes (sinon 2, sinon le plus fréquent) donne l'antigène :
//   BALLISTIC_AGAINST_MR    H > 0,58 sur une stratégie de retour à la moyenne  → hurst_gate { 0, 0,55 }
//   CRYSTAL_AGAINST_TREND   H < 0,45 sur une stratégie de tendance / cassure      → hurst_gate { 0,5, 1 }
//   COLD_MARKET             température < 0,85 (marché qui ne produit pas d'info) → entropy_gate { 0,85, 10 }
//   SURGE                   température > 1,8 (transition de phase)              → entropy_gate { 0, 1,8 }
//   NOISE                   0,45 ≤ H ≤ 0,55 (pile ou face)                        → hurst_gate hors bruit selon la famille
// Le descendant Gen-4 est le Blueprint parent (paramètres inchangés) augmenté de cette porte logique, soumis au protocole
// 35 graines (protocol: "35") avant toute qualification. Un parent n'est vacciné qu'une fois (vaccinatedAt).
import { hurstRS, THERMO_CFG } from "./thermodynamics.mjs";
import { validateBlueprint, inferFamily } from "./blueprint.mjs";

const H = 3600e3;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
export const IMMUNE_CFG = Object.freeze({ worst: 5, win: 128 });

// contexte physique d'un trade à son ouverture
export function physicsAt(s, t, cfg = IMMUNE_CFG) {
  if (!s?.c?.length) return null;
  let i = s.t.length - 1; while (i > 0 && s.t[i] > t) i--;
  if (s.t[i] > t || i < 50) return null;
  const pm = s.kind === "pm", r = [];
  for (let k = Math.max(1, i - cfg.win + 1); k <= i; k++) r.push(pm ? s.c[k] - s.c[k - 1] : Math.log(s.c[k] / s.c[k - 1]));
  const Hh = r.length >= 64 ? hurstRS(r) : null;
  const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)); };
  const s168 = sd(r.slice(-168)) || 1e-9, bits = r.map((x) => Math.log(1 + (x / s168) ** 2) / Math.LN2);
  const base = bits.reduce((a, b) => a + b, 0) / bits.length, rec = bits.slice(-6).reduce((a, b) => a + b, 0) / Math.min(6, bits.length);
  let j = i; while (j > 0 && s.t[j] > s.t[i] - 168 * H) j--;
  return { hurst: r4(Hh), temp: r4(base > 0 ? rec / base : null), trend7d: r4(pm ? s.c[i] - s.c[j] : Math.log(s.c[i] / s.c[j])) };
}

const MR = new Set(["mean_reversion"]), TREND = new Set(["trend_breakout", "volatility_squeeze"]);
export function antigenOf(ph, family, cfg = THERMO_CFG) {
  const out = [];
  if (!ph) return out;
  if (ph.hurst != null && ph.hurst > cfg.hurst.noise && MR.has(family)) out.push("BALLISTIC_AGAINST_MR");
  if (ph.hurst != null && ph.hurst < 0.45 && TREND.has(family)) out.push("CRYSTAL_AGAINST_TREND");
  if (ph.temp != null && ph.temp < cfg.temp.cold) out.push("COLD_MARKET");
  if (ph.temp != null && ph.temp > cfg.temp.critical) out.push("SURGE");
  if (ph.hurst != null && ph.hurst >= 0.45 && ph.hurst <= 0.55) out.push("NOISE");
  return out;
}
const GATE = {
  BALLISTIC_AGAINST_MR: () => ({ type: "hurst_gate", weight: 0.1, params: { min: 0, max: 0.55 } }),
  CRYSTAL_AGAINST_TREND: () => ({ type: "hurst_gate", weight: 0.1, params: { min: 0.5, max: 1 } }),
  COLD_MARKET: () => ({ type: "entropy_gate", weight: 0.1, params: { min_temp: 0.85, max_temp: 10 } }),
  SURGE: () => ({ type: "entropy_gate", weight: 0.1, params: { min_temp: 0, max_temp: 1.8 } }),
  NOISE: (family) => ({ type: "hurst_gate", weight: 0.1, params: MR.has(family) ? { min: 0, max: 0.45 } : { min: 0.55, max: 1 } }),
};

// trades : [{ T, side, pnl, tOpen }] ; series : league_market.json (series) → { worst, antigen, votes, physics }
export function autopsy(trades, series, family, cfg = IMMUNE_CFG) {
  const worst = [...(trades || [])].filter((x) => x.pnl < 0).sort((a, b) => a.pnl - b.pnl).slice(0, cfg.worst);
  const rows = worst.map((x) => { const ph = physicsAt(series?.[x.T], x.tOpen, cfg); return { T: x.T, side: x.side, pnl: r4(x.pnl), tOpen: x.tOpen, ...ph, antigens: antigenOf(ph, family) }; });
  const votes = {};
  for (const r of rows) for (const a of r.antigens) votes[a] = (votes[a] || 0) + 1;
  const ranked = Object.entries(votes).sort((a, b) => b[1] - a[1] || Object.keys(GATE).indexOf(a[0]) - Object.keys(GATE).indexOf(b[0]));
  const antigen = ranked[0]?.[0] ?? null;
  return { worst: rows, votes, antigen, support: ranked[0]?.[1] ?? 0, analysed: rows.filter((r) => r.hurst != null || r.temp != null).length };
}

// Descendant Gen-4 vacciné (ou null). entry : stratégie éliminée (blueprint, family, autopsy.trades ou d2.book.trades).
export function vaccinate(entry, series, now = Date.now()) {
  const family = entry.family ?? inferFamily(entry.blueprint);
  const trades = entry.autopsy?.trades ?? entry.d2?.book?.trades ?? [];
  const a = autopsy(trades, series, family);
  if (!a.antigen) return { child: null, autopsy: a, reason: a.worst.length ? "aucun régime physique commun aux pertes" : "aucun trade perdant à autopsier" };
  const gate = GATE[a.antigen](family), bp = structuredClone(entry.blueprint);
  bp.blocks = bp.blocks.filter((b) => b.type !== gate.type);
  if (bp.blocks.length >= 6) bp.blocks.splice(bp.blocks.reduce((k, b, i, arr) => (Math.abs(b.weight) < Math.abs(arr[k].weight) ? i : k), 0), 1);
  bp.blocks.push(gate);
  bp.name = `${entry.name} · Gen-4 vacciné`.slice(0, 80);
  bp.thesis = `${entry.blueprint.thesis}`.slice(0, 260) + ` Vaccin ${a.antigen} (${a.support}/${a.worst.length} pertes).`.slice(0, 140);
  const v = validateBlueprint(bp);
  if (!v.ok) return { child: null, autopsy: a, reason: `Blueprint vacciné invalide : ${v.errors.join(" ; ")}` };
  return { autopsy: a, child: { id: `gen4-${entry.id}`.slice(0, 120), name: bp.name, gen: "Gen-4", parents: [entry.id], protocol: "35", family: inferFamily(v.value), interest: 99, createdAt: new Date(now).toISOString(),
    source: { src: "immune", badge: `Immunité · ${a.antigen}`, author: "0xHarpoon", url: null, excerpt: `Autopsie des ${a.worst.length} pires trades de « ${entry.name} » : ${a.antigen} (${a.support}/${a.worst.length}).` }, blueprint: v.value } };
}

// Bibliothèque du cycle : stratégies éliminées de D2 avec autopsie, pas encore vaccinées. Marque les parents (vaccinatedAt).
export function immuneLibrary(state, series, now = Date.now()) {
  const items = [], notes = [];
  for (const e of state?.entries || []) {
    if (e.division !== "OUT" || !e.autopsy || e.vaccinatedAt || !/^D2/.test(e.outReason || "")) continue;
    const r = vaccinate(e, series, now);
    e.vaccinatedAt = new Date(now).toISOString(); e.vaccine = { antigen: r.autopsy.antigen, support: r.autopsy.support, child: r.child?.id ?? null, reason: r.reason ?? null };
    if (r.child) items.push(r.child); else notes.push(`${e.name} : pas de vaccin (${r.reason})`);
  }
  return { items, notes };
}
