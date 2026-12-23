// Hypothèse n° 3 : quatre bras, un seul modèle, seule l'information change. Papier seulement. Blocs, règle, contrôles et mesures.
import { computeAnytimeNetSequence } from "../sequential_gate.mjs";
import { H, DAY, MIN, slotOf, closes, replay, validDays } from "./agentic_lab.mjs";
import { sha256, canon } from "./sealed_log.mjs";
const r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 1e4) / 1e4, mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const mid = (m) => (m?.status === "ok" ? (m.bids[0][0] + m.asks[0][0]) / 2 : null);
/* ---------- blocs scellés ---------- */
export function marketBlock(ticks, now, spec) {
  const past = ticks.filter((t) => t.receivedAt <= now), t = past.at(-1); if (!t || now - t.receivedAt > spec.maxDelayMin * MIN) return { status: "périmé" };
  const out = { status: "ok", observedAt: t.receivedAt, coins: {} };
  for (const c of ["BTC", "ETH"]) {
    const m = t.market[c], by = closes(past, c), h0 = Math.floor(now / H) * H - H, px = (k) => by.get(h0 - k * H), p = mid(m); if (!p || ![0, 1, 4, 24, 168].every((k) => px(k) > 0)) return { status: "incomplet", observedAt: t.receivedAt };
    const ret = (k) => r2((p / px(k) - 1) * 100), vol = (n) => { const a = Array.from({ length: n }, (_, i) => Math.log(px(i) / px(i + 1))).filter(Number.isFinite), q = mean(a); return r2(Math.sqrt(a.reduce((s, x) => s + (x - q) ** 2, 0) / (a.length - 1)) * Math.sqrt(8760) * 100); }, sum = (L) => L.reduce((s, x) => s + x[1], 0), b = sum(m.bids), a = sum(m.asks);
    out.coins[c] = { "variation 1 h %": ret(1), "variation 4 h %": ret(4), "variation 24 h %": ret(24), "variation 7 j %": ret(168), "volatilité annuelle 24 h %": vol(24), "volatilité annuelle 7 j %": vol(168), "financement horaire pb": r4(Number(m.fundingNow) * 1e4), "écart achat vente pb": r4(((m.asks[0][0] - m.bids[0][0]) / p) * 1e4), "part acheteuse du carnet %": r2((b / (a + b)) * 100) };
  }
  return out;
}
export function officialBlock(records, now, spec) {
  const o = spec.official, S = records.filter((r) => r.type === "sources" && r.receivedAt <= now), fresh = o.sources.filter((id) => S.some((r) => r.sources[id]?.status === "ok" && now - r.sources[id].observedAt <= o.maxAgeMin * MIN));
  const items = new Map(); for (const r of S) for (const id of o.sources) for (const x of r.sources[id]?.items ?? []) if (x.firstSeen <= now && x.publishedAt <= now && now - x.publishedAt <= o.lookbackHours * H) items.set(x.id, { src: x.src, publishedAt: x.publishedAt, title: x.title });
  const values = {}; for (const r of records) { if (r.receivedAt > now) continue; for (const v of r.type === "tick" ? r.macro?.fred?.series ?? [] : r.type === "sources" ? ["alfred", "ecb_rate"].map((k) => r.sources[k]?.value).filter(Boolean) : []) if (o.values.includes(v.id)) values[v.id] = { value: v.value, observation: v.observation }; }
  return { status: fresh.length >= o.minSourcesOk ? "ok" : "insuffisant", sourcesOk: fresh, items: [...items.values()].sort((a, b) => b.publishedAt - a.publishedAt).slice(0, o.maxItems), values };
}
export function socialBlock(state, receivedAt, spec) {
  const o = spec.social, at = state?.x?.social?.at, seen = new Set(), items = []; if (!Number.isFinite(at) || at > receivedAt || receivedAt - at > o.sourceMaxAgeMin * MIN) return { status: "périmé", observedAt: at ?? null, items };
  for (const x of [...(state.x.social.items ?? [])].sort((a, b) => b.t - a.t)) { const title = String(x?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 280), k = title.toLowerCase(); if (!title || !Number.isFinite(x.t) || x.t > at || receivedAt - x.t > o.lookbackHours * H || seen.has(k) || !x.assets?.length) continue; seen.add(k); items.push({ src: String(x.src ?? "").slice(0, 40), publishedAt: x.t, title }); }
  return { status: items.length >= o.minItems ? "ok" : "insuffisant", observedAt: at, items: items.slice(0, o.maxItems) };
}
/* ---------- question posée ---------- */
const entries = (o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));   // le journal trie ses clés : la question ne dépend pas de l'ordre en mémoire
const hm = (t, now) => `il y a ${Math.max(0, Math.round((now - t) / H))} h`;
export function question(arm, pack, spec) {
  const need = spec.arms[arm], B = pack.blocks; if (B.marche.status !== "ok") return { unavailable: "chiffres du marché : " + B.marche.status };
  for (const k of need) if (B[k].status !== "ok") return { unavailable: `${k} : ${B[k].status}` };
  const L = [spec.prompt, "", "CHIFFRES DU MARCHÉ", ...entries(B.marche.coins).map(([c, v]) => `${c} : ` + entries(v).map(([k, x]) => `${k} ${x}`).join(" ; "))];
  if (need.includes("officiel")) L.push("", "PUBLICATIONS OFFICIELLES RÉCENTES", ...B.officiel.items.map((x) => `[${x.src}, ${hm(x.publishedAt, pack.receivedAt)}] ${x.title}`), ...entries(B.officiel.values).map(([k, v]) => `${k} ${v.value} (${v.observation})`));
  if (need.includes("reseaux")) L.push("", "MESSAGES PUBLICS RÉCENTS", ...B.reseaux.items.map((x) => `[${x.src}, ${hm(x.publishedAt, pack.receivedAt)}] ${x.title}`));
  return { text: L.join("\n") };
}
export const armTarget = (score, spec) => (score >= spec.band ? spec.size : score <= -spec.band ? -spec.size : 0);
export function armRefusal(d, packs, prior, spec) {
  const p = packs.find((x) => x.hash === d.pack); if (!p || p.slot !== d.slot || p.receivedAt > d.at) return "paquet absent ou postérieur";
  if (!Object.hasOwn(spec.arms, d.arm)) return "bras inconnu"; if (slotOf(d.at, spec) !== d.slot || d.slot < spec.startAt) return "mauvais créneau"; if (d.at - d.slot > spec.maxDelayMin * MIN) return "retard";
  if (prior.some((x) => x.slot === d.slot && x.arm === d.arm)) return "bras déjà décidé";
  const q = question(d.arm, p, spec); if (d.unavailable) return d.pUp === null && d.score === null && d.target === null ? null : "indisponible mais chiffré";
  if (q.unavailable) return "bloc requis absent"; if (d.inputHash !== sha256(q.text)) return "question différente du paquet";
  if (!(typeof d.pUp === "number" && d.pUp >= 0 && d.pUp <= 1 && typeof d.score === "number" && d.score >= -1 && d.score <= 1) || !String(d.rationale ?? "").trim()) return "réponse invalide";
  return d.target === armTarget(d.score, spec) ? null : "cible différente de la règle";
}
/* ---------- mesures ---------- */
export function armSchedule(ticks, records, spec, arm) {
  const said = records.filter((r) => r.type === "arm_decision" && r.hypothesis === spec.id && r.arm === arm), out = [], end = ticks.at(-1)?.receivedAt ?? 0;
  for (let slot = spec.startAt; slot <= end; slot += spec.slotHours * H) {
    const d = said.find((x) => x.slot === slot);
    if (d) out.push({ i: ticks.findLastIndex((t) => t.receivedAt <= d.at), at: d.at, slot, target: d.target, score: d.score, p: d.pUp, why: d.unavailable ? "indisponible, " + d.unavailable : d.rationale, latencyMs: d.latencyMs ?? null });
    else if (end > slot + spec.maxDelayMin * MIN) { const i = ticks.findIndex((t) => t.receivedAt >= slot); if (i >= 0) out.push({ i, at: ticks[i].receivedAt, slot, target: null, score: null, p: null, why: "aucune réponse à temps", latencyMs: null }); }
  }
  return out;
}
// Hausse constatée : premier relevé après la décision contre premier relevé après l'échéance ; un trou de collecte retire le point.
export function outcome(ticks, d, spec) {
  const at = (t) => ticks.find((x) => x.receivedAt > t && mid(x.market[spec.asset])), a = at(d.at), b = at(d.at + spec.horizonHours * H), gap = spec.maxGapMin * MIN;
  if (!a || !b || a.receivedAt - d.at > gap || b.receivedAt - d.at - spec.horizonHours * H > gap) return null; const x = mid(b.market[spec.asset]) - mid(a.market[spec.asset]); return x === 0 ? 0.5 : Number(x > 0);
}
export function evaluateArms(ticks, records, spec) {
  const names = Object.keys(spec.arms), S = Object.fromEntries(names.map((n) => [n, armSchedule(ticks, records, spec, n)])), days = validDays(ticks, spec), w = spec.windowDays, T = ticks.map((r) => r.receivedAt), ix = days.map((d) => [T.findLastIndex((t) => t <= d), T.findLastIndex((t) => t <= d + DAY)]);
  const books = { "liquidités": [], "toujours acheteur": S.chiffres.map((d) => ({ i: d.i, target: spec.size })) }; for (const n of names) { books[n] = S[n]; books[n + ", acheteur aux mêmes heures"] = S[n].map((d) => ({ i: d.i, target: d.target === null ? null : Math.abs(d.target) })); books[n + ", inversé"] = S[n].map((d) => ({ i: d.i, target: d.target === null ? null : -d.target })); }
  const Y = new Map(); for (const n of names) for (const d of S[n]) if (d.p !== null) Y.set(n + d.slot, outcome(ticks, d, spec));
  const out = { hypothesis: spec.id, validDays: days.length, needDays: w * spec.minWindows, arms: {}, costs: {} };
  for (const n of names) {
    const both = S[n].filter((d) => d.p !== null).map((d) => [d, S.chiffres.find((x) => x.slot === d.slot && x.p !== null)]).filter(([, b]) => b), scored = S[n].filter((d) => d.p !== null && Y.get(n + d.slot) !== null), pair = both.filter(([d, b]) => Y.get(n + d.slot) !== null && Y.get("chiffres" + b.slot) !== null), br = (d, k) => (d.p - Y.get(k + d.slot)) ** 2;
    out.arms[n] = { decisions: S[n].filter((d) => d.p !== null).length, holds: S[n].filter((d) => d.p === null).length, active: S[n].filter((d) => d.target).length, changedPct: n === "chiffres" || !both.length ? null : r2((both.filter(([d, b]) => d.target !== b.target).length / both.length) * 100), meanShift: n === "chiffres" || !both.length ? null : r4(mean(both.map(([d, b]) => Math.abs(d.score - b.score)))), scored: scored.length, brier: scored.length ? r4(mean(scored.map((d) => br(d, n)))) : null, brierVsNumbers: n === "chiffres" || !pair.length ? null : r4(mean(pair.map(([d, b]) => br(d, n) - br(b, "chiffres")))), latencyMs: r2(mean(S[n].map((d) => d.latencyMs).filter(Number.isFinite)) ?? 0) };
  }
  for (const c of [1, 2]) {
    const x = Object.fromEntries(Object.entries(books).map(([n, t]) => { const y = replay(ticks, t, spec, { costs: c }); return [n, { ...y, daily: ix.map(([a, b]) => (y.equity[a].e > 0 ? (y.equity[b].e / y.equity[a].e - 1) * 1e4 : 0)) }]; })), seq = (n, m) => computeAnytimeNetSequence(x[n].daily.map((v, i) => v - x[m].daily[i]), { alpha: spec.alpha / spec.comparisons, priorStd: spec.priorStdBp, minVarianceFloor: 25, minTrades: w });
    out.costs[`×${c}`] = { netUsd: Object.fromEntries(Object.entries(x).map(([n, b]) => [n, r2((b.equity.at(-1)?.e ?? spec.capital) - spec.capital)])), qty: Object.fromEntries(names.map((n) => [n, x[n].qty])), books: Object.fromEntries(names.map((n) => [n, { fees: x[n].fees, slippage: x[n].slippage, funding: x[n].funding, fills: x[n].fills }])),
      interactionBp: days.length ? r2(mean(days.map((_, i) => x.ensemble.daily[i] - x.officiel.daily[i] - x.reseaux.daily[i] + x.chiffres.daily[i]))) : null,
      vs: Object.fromEntries(names.filter((n) => n !== "chiffres").map((n) => { const a = seq(n, "chiffres"), b = seq(n, "liquidités"), W = Array.from({ length: Math.floor(days.length / w) }, (_, k) => r2(x[n].daily.slice(k * w, (k + 1) * w).reduce((s, v) => s + v, 0))); return [n, { n: a.n, meanBp: a.meanNet === null ? null : r2(a.meanNet), pass: W.length >= spec.minWindows && W.every((v) => v > 0) && !!a.certifiedPositive && !!b.certifiedPositive }]; })) };
  }
  out.verdict = Object.fromEntries(names.filter((n) => n !== "chiffres").map((n) => [n, days.length < w * spec.minWindows ? "insuffisant" : out.costs["×1"].vs[n].pass && out.costs["×2"].vs[n].pass ? "à répliquer" : out.costs["×1"].vs[n].meanBp <= 0 ? "abandonnée" : "non prouvée"]));
  return { ...out, schedule: S };
}
export const packHash = (blocks) => sha256(canon(blocks));
