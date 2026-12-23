// Cotes Polymarket causales : la seule lecture admise d'une série [[t, p]] (pm_history.json, market_history.json).
//
//   exécutable : 0 < p < 1, datée au plus tard de `now` ;
//   frontière  : p = 0 ou 1. Gardée dans l'historique (elle périme les cotes d'avant), jamais un prix d'exécution, et
//                jamais une preuve de règlement : seule une résolution explicite du CLOB règle une position ;
//   ambiguë    : p = null, deux prix différents au même instant. Aucun des deux n'est retenu, quel que soit leur ordre.
//   Hors de [0, 1], non numérique ou daté du futur : pas un relevé, ignoré.
// Le dernier relevé ne se replie jamais sur une cote plus ancienne quand il est à la frontière ou ambigu.
import { pmComplement } from "./risk.mjs";

const H = 3600e3;
export const isExec = (p) => typeof p === "number" && p > 0 && p < 1;
const validP = (p) => p === null || (Number.isFinite(p) && p >= 0 && p <= 1);

// relevés datés au plus tard de now, triés, un par instant ; un conflit déjà enregistré (null) reste un conflit
export function causalPoints(pts, now) {
  const byT = new Map();
  for (const x of Array.isArray(pts) ? pts : []) {
    const [t, p] = Array.isArray(x) ? x : [];
    if (!Number.isFinite(t) || t > now || !validP(p)) continue;
    byT.set(t, byT.has(t) && byT.get(t) !== p ? null : p);
  }
  return [...byT].sort((a, b) => a[0] - b[0]);
}

// → { pts : cotes exécutables ; last : dernier relevé [t, p], frontière (0 / 1) et ambiguïté (null) comprises }
export function causalQuotes(pts, now) {
  const all = causalPoints(pts, now);
  return { pts: all.filter(([, p]) => isExec(p)), last: all.at(-1) ?? null };
}
// série utilisable par un signal : vide si le dernier relevé n'est pas exécutable
export function signalPoints(pts, now) {
  const q = causalQuotes(pts, now);
  return q.last && isExec(q.last[1]) ? q.pts : [];
}

// Un relevé par heure pleine : le plus récent de l'heure, quel que soit l'ordre d'arrivée.
export function hourlyCausal(pts, now) {
  const by = new Map();
  for (const x of causalPoints(pts, now)) by.set(Math.floor(x[0] / H), x);
  return [...by.values()];
}

// État d'une issue (clé PM:cid|issue), lue avec son issue complémentaire (1 − p).
//   { t, p, halted: false } : dernière cote exécutable de moins de maxAge (l'issue elle-même d'abord) ;
//   { t, p, halted: true }  : le relevé le plus récent du marché est une frontière ou une ambiguïté (p = 0, 1 ou null) ;
//   null : rien d'assez récent.
export function quoteState(history, key, now, { maxAge = Infinity } = {}) {
  const read = (k) => causalQuotes(history?.pm?.[String(k || "").replace(/^PM:/i, "")]?.pts, now).last;
  const own = read(key), c = read(pmComplement(key)), comp = c && [c[0], c[1] === null ? null : Math.round((1 - c[1]) * 1e6) / 1e6];
  const both = [own, comp].filter(Boolean), stop = both.filter(([, p]) => !isExec(p)).sort((a, b) => b[0] - a[0])[0] ?? null;
  const live = both.filter(([t, p]) => isExec(p) && (!stop || t > stop[0]));
  if (stop && !live.length) return { t: stop[0], p: stop[1], halted: true };
  const q = live.find(([t]) => now - t <= maxAge);
  return q ? { t: q[0], p: q[1], halted: false } : null;
}

// Issues tenues sans cote exécutable récente : à vérifier auprès du CLOB (cote du moment, résolution explicite).
export const staleHeld = (books, history, now, maxAge = 3 * H) =>
  [...new Set(books.flatMap((b) => Object.keys(b?.positions || {})))].filter((k) => /^PM:0x/i.test(k))
    .filter((k) => { const q = quoteState(history, k, now, { maxAge }); return !q || q.halted; });
// Tour de rôle horaire : les `size` premiers d'une liste changent à chaque heure et tous passent en ⌈n / size⌉ heures d'affilée.
// Une coupe fixe relisait toujours les mêmes : un marché résolu au-delà de la coupe n'était jamais réglé.
export function turn(items, now, size) {
  const x = [...new Set(items)].sort(), at = x.length ? (Math.floor(now / H) * size) % x.length : 0;
  return [...x.slice(at), ...x.slice(0, at)];
}
export const cidOfKey = (k) => String(k).match(/^PM:(0x[0-9a-fA-F]+)\|/i)?.[1] ?? null;

// Paiement d'une issue : seulement si le CLOB dit le marché fermé, avec un seul gagnant, pour ce marché. Sinon null.
export function explicitPayout(res, key) {
  const cid = cidOfKey(key), outcome = String(key).split("|").slice(1).join("|").toLowerCase();
  if (!cid || !res?.closed || !res.resolved || String(res.cid || "").toLowerCase() !== cid.toLowerCase()) return null;
  const won = (res.tokens || []).filter((t) => t.winner), names = (res.tokens || []).map((t) => String(t.outcome).toLowerCase()), win = String(res.winner?.outcome ?? "").toLowerCase();
  // le gagnant annoncé et le jeton marqué gagnant doivent être le même ; une issue en double est illisible
  if (!win || won.length !== 1 || String(won[0].outcome).toLowerCase() !== win || new Set(names).size !== names.length) return null;
  if (res.winner.token != null && won[0].token != null && String(res.winner.token) !== String(won[0].token)) return null;
  if (outcome.startsWith("¬")) return names.includes(outcome.slice(1)) ? (win === outcome.slice(1) ? 0 : 1) : null;
  return names.includes(outcome) ? (win === outcome ? 1 : 0) : null;
}

// Dernière valeur connue d'une issue, même ancienne, pour la seule valorisation d'une position : jamais un déclencheur.
// Frontière plus récente : la plus basse des deux (une cote de 0 n'est plus valorisée au prix d'avant ; une cote de 1 n'est
// pas un gain tant que le marché n'est pas réglé).
export function lastValue(history, key, now) {
  const read = (k) => causalQuotes(history?.pm?.[String(k || "").replace(/^PM:/i, "")]?.pts, now).pts.at(-1);
  const own = read(key), c = read(pmComplement(key)), v = own ? own[1] : c ? Math.round((1 - c[1]) * 1e6) / 1e6 : null;
  const q = quoteState(history, key, now);
  return q?.halted && q.p !== null ? Math.min(v ?? q.p, q.p) : v;
}
