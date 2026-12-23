// Sorties au niveau exact (stop, objectif) confrontées aux bougies fines publiques. Lecture seule, descriptif.
// Le moteur officiel voit le franchissement à l'heure du cycle, mais inscrit le niveau de l'ordre :
//   sans ordre déposé sur la bourse, le premier prix négociable est l'ouverture de la bougie qui suit la détection ;
//   avec un ordre déposé, le niveau doit avoir été touché entre l'ouverture de la position et la détection.
const MIN = 60e3;
// gapBp > 0 : le prix inscrit est meilleur que le premier prix négociable. Bougie absente ou trop tardive : inconnu, jamais zéro.
export function auditExit(trade, candles, stepMs, { slippage, fee }) {
  const dir = trade.side === "long" ? 1 : -1, level = trade.exit / (1 - dir * slippage);
  const next = candles.find((k) => k.t >= trade.tClose);
  if (!next || next.t - trade.tClose > stepMs || !(level > 0)) return null;
  const held = candles.filter((k) => k.t + stepMs > trade.tOpen && k.t <= trade.tClose);
  const down = (trade.reason === "stop") === (dir > 0), hit = held.find((k) => (down ? k.l <= level : k.h >= level));
  // couverture complète de la détention exigée pour conclure « jamais touché »
  const whole = held.length > 0 && held[0].t <= trade.tOpen && held.every((k, i) => !i || k.t - held[i - 1].t === stepMs) && held.at(-1).t + stepMs > trade.tClose;
  // quantité retrouvée depuis le PnL net : pnl = q · (dir · (sortie − entrée) − frais · (entrée + sortie))
  const qty = trade.pnl / (dir * (trade.exit - trade.entry) - fee * (trade.exit + trade.entry)), usd = qty > 0 ? qty * dir * (level - next.o) : null;
  return { usd, gapBp: (dir * (level - next.o) / level) * 1e4, delayMin: hit ? Math.max(0, (trade.tClose - hit.t) / MIN) : null, touched: hit ? true : whole ? false : null };
}
// Même sortie, relevée à d'autres minutes de l'heure. Premier relevé où le prix a franchi le niveau, exécuté à ce prix.
// minutes : [10, 35, 45, 55] par exemple ; null : ordre déposé sur la bourse, exécuté au niveau ou à l'ouverture si elle l'a sauté.
// → { bp, usd } au-delà du niveau (toujours ≥ 0 : perte en plus pour un stop, gain en plus pour un objectif), delayMin depuis le
// premier contact. Pas franchi dans les `horizonH` heures suivant le premier contact, ou bougie manquante : null.
export function replayExit(trade, candles, stepMs, { slippage, fee }, minutes, horizonH = 24) {
  const dir = trade.side === "long" ? 1 : -1, level = trade.exit / (1 - dir * slippage), sgn = (trade.reason === "stop" ? 1 : -1) * dir;   // sgn · (niveau − prix) ≥ 0 : franchi
  // première bougie entièrement postérieure à l'entrée : le plus bas de la bougie d'entrée peut précéder la position
  const i0 = candles.findIndex((k) => k.t >= trade.tOpen), over = (p) => sgn * (level - p) >= 0;
  const h = i0 < 0 ? -1 : candles.findIndex((k, i) => i >= i0 && over(sgn > 0 ? k.l : k.h)); if (h < 0 || candles[h].t > trade.tClose + stepMs) return null;
  const qty = trade.pnl / (dir * (trade.exit - trade.entry) - fee * (trade.exit + trade.entry));
  const out = (k, px) => ({ bp: (sgn * (level - px) / level) * 1e4, usd: qty > 0 ? qty * sgn * (level - px) : null, delayMin: (k.t - candles[h].t) / MIN });
  if (!minutes) return out(candles[h], over(candles[h].o) ? candles[h].o : level);
  for (let i = h; i < candles.length && candles[i].t <= candles[h].t + horizonH * 60 * MIN; i++) {
    if (i > h && candles[i].t - candles[i - 1].t !== stepMs) return null;
    if (minutes.includes(new Date(candles[i].t).getUTCMinutes()) && over(candles[i].o)) return out(candles[i], candles[i].o);
  }
  return null;
}
// Comparaison appariée : seulement les événements exécutés sous toutes les cadences. Intervalle de l'écart à la référence, par jours entiers.
export function compareCadences(rows, names, ref, { draws = 2000, rng = Math.random } = {}) {
  const by = new Map(rows.map((r) => [`${r.T}|${r.side}|${r.tClose}`, r])), all = [...by.values()], u = all.filter((r) => names.every((n) => r.cad[n])), days = Object.values(Object.groupBy(u, (r) => Math.floor(r.tClose / 864e5)));
  if (!u.length) return null;
  const picks = Array.from({ length: draws }, () => days.flatMap(() => days[Math.floor(rng() * days.length)]));
  return { events: u.length, excluded: all.length - u.length, days: days.length, cadences: Object.fromEntries(names.map((n) => {
    const d = (r) => r.cad[n].bp - r.cad[ref].bp, b = n === ref || days.length < 2 ? null : picks.map((p) => mean(p.map(d))), us = u.map((r) => r.cad[n].usd).filter((x) => x != null);
    return [n, { meanBp: mean(u.map((r) => r.cad[n].bp)), medianDelayMin: q(u.map((r) => r.cad[n].delayMin), 0.5), usd: us.reduce((s, x) => s + x, 0), vsRefBp: mean(u.map(d)), ciBp: b && [q(b, 0.025), q(b, 0.975)] }];
  })) };
}
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
// Même actif, même sens, même cycle : un seul événement de marché. Intervalle par rééchantillonnage de jours entiers.
export function summarize(rows, { draws = 5000, rng = Math.random } = {}) {
  if (!rows.length) return null;
  const by = new Map(rows.map((r) => [`${r.T}|${r.side}|${r.tClose}`, r])), u = [...by.values()], days = Object.values(Object.groupBy(u, (r) => Math.floor(r.tClose / 864e5)));
  const boot = Array.from({ length: draws }, () => { let s = 0, n = 0; for (let i = 0; i < days.length; i++) for (const r of days[Math.floor(rng() * days.length)]) { s += r.gapBp; n++; } return s / n; });
  const g = u.map((r) => r.gapBp), d = u.map((r) => r.delayMin).filter((x) => x != null);
  const known = rows.filter((r) => r.usd != null);
  return { trades: rows.length, gapUsd: known.reduce((s, r) => s + r.usd, 0), pnlUsd: known.reduce((s, r) => s + r.pnl, 0), events: u.length, days: days.length, meanBp: mean(g), ciBp: days.length > 1 ? [q(boot, 0.025), q(boot, 0.975)] : null, medianBp: q(g, 0.5), p90Bp: q(g, 0.9), worstBp: Math.max(...g),
    optimistic: g.filter((x) => x > 0).length / g.length, touched: u.filter((r) => r.touched === true).length, neverTouched: u.filter((r) => r.touched === false).length, unknown: u.filter((r) => r.touched === null).length, medianDelayMin: d.length ? q(d, 0.5) : null };
}
