// Hypothèse n° 2 : un agent note des dépêches scellées ; la position en découle par une règle fixe. Papier seulement.
import { computeAnytimeNetSequence } from "../sequential_gate.mjs";
import { H, DAY, MIN, slotOf, replay, schedule, validDays } from "./agentic_lab.mjs";
const r2 = (x) => Math.round(x * 100) / 100;
// Paquet lu par l'agent : dépêches datées des dernières heures, jamais postérieures à la collecte. Un doublon de titre compte une fois.
export function packOf(state, receivedAt, spec) {
  const at = state?.x?.social?.at, seen = new Set(), items = [];
  if (!Number.isFinite(at) || at > receivedAt || receivedAt - at > spec.sourceMaxAgeMin * MIN) return { status: "périmé", observedAt: at ?? null, items };
  for (const x of [...(state.x.social.items ?? []), ...(state.x.wire?.items ?? (Array.isArray(state.x.wire) ? state.x.wire : []))].sort((a, b) => b.t - a.t)) {
    const title = String(x?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 280), k = title.toLowerCase();
    if (!title || !Number.isFinite(x.t) || x.t > Math.min(at, receivedAt) || receivedAt - x.t > spec.lookbackHours * H || seen.has(k) || !x.assets?.length) continue;
    seen.add(k); items.push({ title, publishedAt: x.t, src: String(x.src ?? "").slice(0, 40) });
  }
  return { status: items.length >= spec.minItems ? "ok" : "insuffisant", observedAt: at, items: items.slice(0, spec.maxItems), fearGreed: state.x?.fng?.value ?? null };
}
export function lexicon(items, spec) {
  let up = 0, down = 0; for (const { title } of items) { const t = title.toLowerCase() + " "; up += spec.lexicon.up.some((w) => t.includes(w)); down += spec.lexicon.down.some((w) => t.includes(w)); }
  return up + down ? r2((up - down) / (up + down)) : 0;
}
export const targetOf = (score, spec) => (score >= spec.band ? spec.size : score <= -spec.band ? -spec.size : 0);
// Motif de refus d'une décision, ou null. slot, délai, paquet, unicité et bornes sont contrôlés ici et au rejeu.
export function refusal(d, packs, prior, spec) {
  const p = packs.find((x) => x.hash === d.pack), n = (v, a, b) => typeof v === "number" && v >= a && v <= b;
  if (!p || p.slot !== d.slot || p.receivedAt > d.at) return "paquet absent ou postérieur";
  if (p.pack.status !== "ok") return "paquet " + p.pack.status;
  if (slotOf(d.at, spec) !== d.slot || d.slot < spec.startAt) return "mauvais créneau";
  if (d.at - d.slot > spec.maxDelayMin * MIN) return "retard";
  if (prior.some((x) => x.slot === d.slot)) return "créneau déjà décidé";
  if (!n(d.score, -1, 1) || !n(d.confidence, 0, 1) || !String(d.rationale ?? "").trim()) return "score, confiance ou raison invalide";
  return null;
}
// Un enregistrement par créneau ouvert : décision de l'agent ou maintien, avec son motif.
export function agentSchedule(ticks, records, spec) {
  if (!ticks.length) return [];
  const packs = records.filter((r) => r.type === "pack" && r.hypothesis === spec.id), said = records.filter((r) => r.type === "agent_decision" && r.hypothesis === spec.id), out = [], end = ticks.at(-1).receivedAt;
  for (let slot = spec.startAt; slot <= end; slot += spec.slotHours * H) {
    const d = said.find((x) => x.slot === slot), p = packs.find((x) => x.slot === slot), deadline = slot + spec.maxDelayMin * MIN;
    if (d) { const i = ticks.findLastIndex((t) => t.receivedAt <= d.at); out.push({ i, at: d.at, slot, target: targetOf(d.score, spec), lexicon: targetOf(lexicon(p.pack.items, spec), spec), score: d.score, confidence: d.confidence, why: d.rationale }); }
    else if (end > deadline) { const i = ticks.findIndex((t) => t.receivedAt >= slot); if (i >= 0) out.push({ i, at: ticks[i].receivedAt, slot, target: null, lexicon: null, score: null, confidence: null, why: !p ? "aucun relevé à temps" : p.pack.status !== "ok" ? "dépêches " + (p.pack.status === "périmé" ? "périmées" : "insuffisantes") : "aucune décision de l'agent à temps" }); }
  }
  return out;
}
export function evaluateAgent(ticks, records, spec, trend) {
  const S = agentSchedule(ticks, records, spec), days = validDays(ticks, spec), w = spec.windowDays, map = (f) => S.map((d) => ({ i: d.i, target: d.target === null ? null : f(d) }));
  const books = { "agent sentiment": map((d) => d.target), "liquidités": [], "toujours acheteur": S.map((d) => ({ i: d.i, target: spec.size })), "acheteur aux mêmes heures": map((d) => Math.abs(d.target)), "signal inversé": map((d) => -d.target),
    "tendance 24 h (hypothèse n° 1)": schedule(ticks, { ...trend, startAt: spec.startAt }), "sans agent : lexique fixe": map((d) => d.lexicon) };
  const T = ticks.map((r) => r.receivedAt), ix = days.map((d) => [T.findLastIndex((t) => t <= d), T.findLastIndex((t) => t <= d + DAY)]), daily = (eq) => ix.map(([a, b]) => (eq[a].e > 0 ? (eq[b].e / eq[a].e - 1) * 1e4 : 0));
  const out = { hypothesis: spec.id, decisions: S.filter((d) => d.target !== null).length, holds: S.filter((d) => d.target === null).length, validDays: days.length, needDays: w * spec.minWindows, costs: {} };
  for (const c of [1, 2]) {
    const x = Object.fromEntries(Object.entries(books).map(([n, t]) => { const y = replay(ticks, t, spec, { costs: c }); return [n, { ...y, daily: daily(y.equity) }]; })), me = x["agent sentiment"], a = me.daily;
    const seq = (n) => computeAnytimeNetSequence(a.map((v, i) => v - x[n].daily[i]), { alpha: spec.alpha, priorStd: spec.priorStdBp, minVarianceFloor: 25, minTrades: w });
    const windows = Array.from({ length: Math.floor(a.length / w) }, (_, k) => r2(a.slice(k * w, (k + 1) * w).reduce((s, v) => s + v, 0))), known = S.map((d) => d.target), g = Math.ceil(24 / spec.slotHours), sum = (e) => daily(e).reduce((s, v) => s + v, 0), real = sum(me.equity);
    const ks = days.length >= w ? Array.from({ length: Math.max(0, known.length - 2 * g + 1) }, (_, k) => g + k) : [], beat = ks.filter((k) => sum(replay(ticks, S.map((d, i) => ({ i: d.i, target: known[(i + k) % known.length] })), spec, { costs: c }).equity) >= real - 1e-9).length, p = ks.length ? (1 + beat) / (1 + ks.length) : null;
    const vs = Object.fromEntries(["liquidités", "acheteur aux mêmes heures", "signal inversé", "sans agent : lexique fixe"].map((n) => { const s = seq(n); return [n, { n: s.n, meanBp: s.meanNet === null ? null : r2(s.meanNet), ok: !!s.certifiedPositive }]; }));
    out.costs[`×${c}`] = { netUsd: Object.fromEntries(Object.entries(x).map(([n, b]) => [n, r2((b.equity.at(-1)?.e ?? spec.capital) - spec.capital)])), book: { fees: me.fees, slippage: me.slippage, funding: me.funding, fills: me.fills, expired: me.expired, qty: me.qty }, windowsBp: windows, shiftP: p, vs,
      pass: windows.length >= spec.minWindows && windows.every((v) => v > 0) && Object.values(vs).every((v) => v.ok) && p !== null && p <= spec.alpha };
  }
  const e = out.costs["×1"].vs;
  out.verdict = days.length < w * spec.minWindows ? "insuffisant" : out.costs["×1"].pass && out.costs["×2"].pass ? "à répliquer" : e["acheteur aux mêmes heures"].meanBp <= 0 || e["sans agent : lexique fixe"].meanBp <= 0 ? "abandonnée" : "non prouvée";
  return { ...out, schedule: S };
}
