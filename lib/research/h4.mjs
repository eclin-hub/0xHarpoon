// H4, essai fantôme : proposer, décider d'une position, évaluer plus tard. Chaque étape ignore la suivante. Rien n'est branché tant que agentic_h4.json reste un brouillon.
// Unités : mouvements et coûts en points de base (pb) du notionnel ; sideBp est le coût d'UN côté (frais + glissement) ; tailles en fraction du capital, signées.
import { sha256, canon } from "./sealed_log.mjs";
export const SLOT = 4 * 36e5, SOURCES = ["marche", "humaine", "officielle", "bluesky", "x_manuel"];
const fail = (m) => { throw new Error("proposition invalide : " + m); }, hex = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v), num = (v, a, b) => typeof v === "number" && Number.isFinite(v) && v >= a && v <= b;
// Étape 1, proposition : une probabilité et ses preuves. Toute preuve doit avoir été vue avant le créneau. Aucun champ de position, coût ou résultat n'est gardé.
export function proposal({ slot, at, pUp, evidence, carnet, model }, windowMs = 30 * 6e4) {
  if (!Number.isInteger(slot) || slot <= 0 || slot % SLOT) fail("créneau"); if (!Number.isInteger(at) || at < slot || at > slot + windowMs) fail("horodatage hors fenêtre"); if (!num(pUp, 0, 1)) fail("pUp doit être un nombre de 0 à 1"); if (!hex(carnet)) fail("empreinte du carnet"); if (typeof model !== "string" || !model) fail("modèle");
  if (!Array.isArray(evidence) || evidence.length > 5) fail("preuves"); const E = evidence.map((e) => { if (!e || !SOURCES.includes(e.source)) fail("provenance"); if (!hex(e.hash)) fail("empreinte de preuve"); if (!Number.isInteger(e.seenAt) || e.seenAt > slot) fail("preuve vue après le créneau"); return { source: e.source, hash: e.hash, seenAt: e.seenAt }; }); if (new Set(E.map((e) => e.hash)).size !== E.length) fail("preuve en double");
  const p = { type: "h4_proposition", slot, at, model, pUp, evidence: E, carnet }; return { ...p, hash: sha256(canon(p)) };
}
// Hausse et baisse moyennes par régime, mesurées séparément sur des données antérieures. Trop peu de cas ou coût inconnu : null.
export function regimeTable(moves, sideBp, { minMoves = 30, minEach = 10 } = {}) {
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  return Object.fromEntries(Object.entries(moves).map(([g, L]) => { const a = (L ?? []).filter(Number.isFinite), up = a.filter((x) => x > 0), down = a.filter((x) => x < 0), c = sideBp?.[g]; return [g, a.length >= minMoves && up.length >= minEach && down.length >= minEach && num(c, 1e-9, 1e4) ? { n: a.length, upBp: avg(up), downBp: -avg(down), sideBp: c } : null]; }));
}
export const expectedBp = (p, up, down) => p * up - (1 - p) * down;
// Étape 2, portefeuille : règle fixe. Choisit entre vendre, rien, acheter ou garder, selon espérance − coût du changement − coût de sortie. En cas d'égalité, la plus petite position.
export function portfolio(p, { regime, table, was, size = 0.5 }) {
  const b = table?.[regime], base = { type: "h4_portefeuille", slot: p.slot, proposition: p.hash ?? null, regime: regime ?? null, was: was ?? null }, no = (why) => ({ ...base, target: null, why });
  if (!hex(p.hash) || p.hash !== sha256(canon(Object.fromEntries(Object.entries(p).filter(([k]) => k !== "hash"))))) return no("proposition modifiée ou sans empreinte"); if (!b || ![b.upBp, b.downBp, b.sideBp].every((x) => num(x, 1e-9, 1e6))) return no("coût ou mouvement inconnu dans ce régime"); if (!num(was, -1, 1)) return no("position précédente inconnue");
  const e = expectedBp(p.pUp, b.upBp, b.downBp), net = (t) => t * e - (Math.abs(t - was) + Math.abs(t)) * b.sideBp, best = [0, size, -size, was].sort((x, y) => net(y) - net(x) || Math.abs(x) - Math.abs(y))[0];
  return { ...base, target: best, expectedBp: e, netBp: net(best), turnover: Math.abs(best - was), why: best === was ? "aucun changement ne paie son coût" : best ? "espérance au-dessus des coûts" : "sortir coûte moins que garder" };
}
// Étape 3a, qualité de la probabilité : Brier et log-loss contre la fréquence passée. Une issue ne compte qu'une fois l'échéance atteinte. Absent : exclu et compté, jamais 0,5.
export function forecastScores(rows, { horizonMs = SLOT, clip = 0.01 } = {}) {
  const L = rows.slice().sort((a, b) => a.slot - b.slot), ll = (p, y) => { const q = Math.min(1 - clip, Math.max(clip, p)); return -Math.log(y ? q : 1 - q); }, o = { n: 0, missing: 0, brier: 0, brierPast: 0, logLoss: 0, logLossPast: 0 };
  for (const r of L) { if (!num(r.pUp, 0, 1) || ![0, 1].includes(r.up)) { o.missing++; continue; } const past = L.filter((x) => x.slot + horizonMs <= r.slot && [0, 1].includes(x.up)), f = (1 + past.reduce((s, x) => s + x.up, 0)) / (2 + past.length); o.n++; o.brier += (r.pUp - r.up) ** 2; o.brierPast += (f - r.up) ** 2; o.logLoss += ll(r.pUp, r.up); o.logLossPast += ll(f, r.up); }
  for (const k of ["brier", "brierPast", "logLoss", "logLossPast"]) o[k] = o.n ? o[k] / o.n : null; return o;
}
// Étape 3b, évaluation financière, séparée : rendement réalisé en pb, frais d'un côté par unité échangée. Décision nulle : position gardée.
export function financial(rows, sideBp) { let q = 0, gross = 0, cost = 0, turnover = 0; for (const r of rows) { if (!Number.isFinite(r.moveBp)) throw new Error("mouvement inconnu"); const t = r.target ?? q; turnover += Math.abs(t - q); cost += Math.abs(t - q) * sideBp; q = t; gross += q * r.moveBp; } turnover += Math.abs(q); cost += Math.abs(q) * sideBp; return { grossBp: gross, costBp: cost, netBp: gross - cost, turnover }; }
