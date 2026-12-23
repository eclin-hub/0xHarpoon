// Témoin simple d'un compte : ses propres entrées, décalées toutes ensemble dans le temps, avec les mêmes sorties (stop, objectif,
// durée maximale) rejouées sur les prix horaires. Même actif, même sens, mêmes écarts entre trades et mêmes corrélations ; seul le
// choix du moment change. La sortie est rejouée aussi pour le vrai moment : garder les durées réelles, choisies par le chemin des
// prix, donnait jusqu'à 6,4 % de faux positifs pour 4 % annoncés (objectif serré, stop large). Sortie au signal contraire ignorée
// partout : seul le moment d'entrée est jugé. Un résultat que beaucoup de
// décalages égalent ne vient pas du signal. Des entrées tirées une par une casseraient les corrélations et donneraient un témoin
// trop étroit, donc trop de faux positifs. Tous les décalages horaires sont essayés : ni tirage, ni graine.
// Décalages de moins de `guard` heures écartés : juste avant l'entrée se trouve le mouvement qui a déclenché le signal, un
// témoin qui le contient connaît déjà la suite et bat presque toujours le compte.
// Coûts proportionnels à la taille, les mêmes à chaque décalage : ils s'annulent dans la comparaison. Descriptif : ne promeut ni ne relègue rien.

export const WITNESS_CFG = Object.freeze({ minTrades: 30, minHours: 200, guard: 48, usd: 1000 });
const H = 3600e3, hourOf = (t) => Math.floor(t / H);

// prix par heure de h0 à h1, dernier relevé connu à chaque heure ; null si la série commence après h0
function hourly(s, h0, h1) {
  const out = []; let j = 0;
  for (let h = h0; h <= h1; h++) { while (j < (s?.t?.length ?? 0) && hourOf(s.t[j]) <= h) j++; if (!(s?.c?.[j - 1] > 0)) return null; out.push(s.c[j - 1]); }
  return out;
}

// trades clos { T, side, entry, stop, tp, tOpen } ; hold : durée maximale en heures ; series { T → { t, c, kind } } ; période [since, until].
// → { status, n, skipped, hours, shifts, grossUsd (rejoué, hors coûts), median, q95, p } ; p : (1 + décalages au moins aussi bons) / (1 + décalages).
export function timingWitness(trades, series, { since, until, hold, cfg = WITNESS_CFG } = {}) {
  const h0 = hourOf(since), h1 = hourOf(until), N = h1 - h0, cum = new Map(), legs = [];
  const path = (T) => {   // mouvements cumulés : points de cote pour Polymarket, logarithmes pour un perp
    if (!cum.has(T)) { const px = hourly(series?.[T], h0, h1), pm = series?.[T]?.kind === "pm"; cum.set(T, px && { pm, x: px.map((p) => (pm ? p - px[0] : Math.log(p / px[0]))) }); }
    return cum.get(T);
  };
  for (const t of trades) {
    const a = hourOf(t.tOpen) - h0, c = path(t.T), dir = t.side === "short" ? -1 : 1, dist = (px) => dir * (c.pm ? px - t.entry : Math.log(px / t.entry));
    // entrée à moins de `hold` de la fin : sortie pas encore connue, exclue quel que soit son résultat
    if (c && a >= 0 && hold > 0 && a + hold <= N && t.entry > 0 && t.stop > 0) legs.push({ a, dir, entry: t.entry, lo: dist(t.stop), hi: t.tp > 0 ? dist(t.tp) : Infinity, ...c });
  }
  const base = { n: legs.length, skipped: trades.length - legs.length, hours: N, shifts: Math.max(0, N - 2 * cfg.guard + 1) };
  if (legs.length < cfg.minTrades || !(base.shifts >= cfg.minHours)) return { status: "insuffisant", ...base, grossUsd: null, median: null, q95: null, p: null };
  const at = (k) => legs.reduce((sum, { a, dir, entry, lo, hi, pm, x }) => {
    const i = (a + k) % N; let g = 0;
    for (let d = 1; d <= hold; d++) { const j = i + d; g = dir * (j <= N ? x[j] - x[i] : x[N] - x[i] + x[j - N]); if (g <= lo || g >= hi) break; }
    return sum + (pm ? g / entry : dir * Math.expm1(dir * g));
  }, 0) * cfg.usd;
  const real = at(0), all = Array.from({ length: base.shifts }, (_, k) => at(cfg.guard + k)), n = all.length, sorted = [...all].sort((x, y) => x - y), r2 = (x) => Math.round(x * 100) / 100;
  return { status: "mesuré", ...base, grossUsd: r2(real), median: r2(sorted[n >> 1]), q95: r2(sorted[Math.ceil(0.95 * n) - 1]), p: (1 + all.filter((x) => x >= real - 1e-9).length) / (1 + n) };
}

// Début de période : les séries sont élaguées et ne commencent pas toutes ensemble. Parmi leurs débuts, celui qui garde le plus de
// trades (le plus ancien à égalité) ; le choix ne regarde aucun résultat. null si aucun trade n'a de série.
export function witnessStart(trades, series, since) {
  const first = (T) => series?.[T]?.t?.[0], starts = [...new Set(trades.map((t) => first(t.T)).filter(Number.isFinite).map((t) => Math.max(since, t)))].sort((a, b) => a - b);
  const kept = (s) => trades.filter((t) => hourOf(first(t.T)) <= hourOf(s) && t.tOpen >= s).length;
  return starts.reduce((best, s) => (best === null || kept(s) > kept(best) ? s : best), null);
}
