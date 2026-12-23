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

export const WITNESS_CFG = Object.freeze({ minTrades: 30, minHours: 200, minCover: 0.95, guard: 48, usd: 1000 });
const H = 3600e3, hourOf = (t) => Math.floor(t / H);

// Prix par heure de h0 à h1 : relevé de l'heure, à défaut de l'heure d'avant (un cycle manqué) ; plus vieux : inconnu (NaN), jamais
// prolongé. null si la série commence après h0 ou si plus de 1 − minCover des heures sont inconnues : actif écarté, trades comptés
// dans skipped. Ni ce tri ni celui des décalages ne regardent un résultat.
// Rien de postérieur à `until` : le dernier relevé de l'heure en cours peut être dans le futur de la décision.
function hourly(s, h0, h1, minCover, until) {
  const out = [], end = (s?.t ?? []).findIndex((t) => t > until), len = end < 0 ? s?.t?.length ?? 0 : end; let j = 0;
  for (let h = h0; h <= h1; h++) {
    while (j < len && hourOf(s.t[j]) <= h) j++;
    if (!j) return null;
    out.push(s.c[j - 1] > 0 && h - hourOf(s.t[j - 1]) <= 1 ? s.c[j - 1] : NaN);
  }
  return out.filter(Number.isFinite).length >= minCover * out.length ? out : null;
}

// trades clos { T, side, entry, stop, tp, tOpen } ; hold : durée maximale en heures ; series { T → { t, c, kind } } ; période [since, until].
// → { status, n, skipped, hours, shifts (décalages évalués), stale (écartés faute de relevés), grossUsd (rejoué, hors coûts), median, q95, p } ; p : (1 + décalages au moins aussi bons) / (1 + décalages).
export function timingWitness(trades, series, { since, until, hold, cfg = WITNESS_CFG } = {}) {
  const h0 = hourOf(since), h1 = hourOf(until), N = h1 - h0, cum = new Map(), legs = [];
  const path = (T) => {   // mouvements cumulés : points de cote pour Polymarket, logarithmes pour un perp
    if (!cum.has(T)) {
      const px = hourly(series?.[T], h0, h1, cfg.minCover, until), pm = series?.[T]?.kind === "pm", ref = px?.find(Number.isFinite), bad = [0];   // bad : inconnus cumulés
      px?.forEach((p, i) => bad.push(bad[i] + !Number.isFinite(p)));
      cum.set(T, px && { pm, x: px.map((p) => (pm ? p - ref : Math.log(p / ref))), bad });
    }
    return cum.get(T);
  };
  // toute la durée maximale doit être connue, même si un stop aurait coupé avant : sinon la validité dépendrait du résultat
  const known = ({ bad }, i) => { const j = i + hold; return bad[Math.min(j, N) + 1] === bad[i] && (j <= N || bad[j - N + 1] === 0); };
  for (const t of trades) {
    const a = hourOf(t.tOpen) - h0, c = path(t.T), dir = t.side === "short" ? -1 : 1, dist = (px) => dir * (c.pm ? px - t.entry : Math.log(px / t.entry));
    // entrée à moins de `hold` de la fin : sortie pas encore connue, exclue quel que soit son résultat
    if (c && a >= 0 && hold > 0 && a + hold <= N && known(c, a) && t.entry > 0 && t.stop > 0) legs.push({ a, dir, entry: t.entry, lo: dist(t.stop), hi: t.tp > 0 ? dist(t.tp) : Infinity, ...c });
  }
  // un décalage ne compte que si tous les trades y ont des prix connus : on ne compare jamais deux paniers différents
  const ks = Array.from({ length: Math.max(0, N - 2 * cfg.guard + 1) }, (_, k) => cfg.guard + k).filter((k) => legs.every((l) => known(l, (l.a + k) % N)));
  const base = { n: legs.length, skipped: trades.length - legs.length, hours: N, shifts: ks.length, stale: Math.max(0, N - 2 * cfg.guard + 1) - ks.length };
  if (legs.length < cfg.minTrades || !(base.shifts >= cfg.minHours)) return { status: "insuffisant", ...base, grossUsd: null, median: null, q95: null, p: null };
  const at = (k) => legs.reduce((sum, { a, dir, entry, lo, hi, pm, x }) => {
    const i = (a + k) % N; let g = 0;
    for (let d = 1; d <= hold; d++) { const j = i + d; g = dir * (j <= N ? x[j] - x[i] : x[N] - x[i] + x[j - N] - x[0]); if (g <= lo || g >= hi) break; }
    return sum + (pm ? g / entry : dir * Math.expm1(dir * g));
  }, 0) * cfg.usd;
  const real = at(0), all = ks.map(at), n = all.length, sorted = [...all].sort((x, y) => x - y), r2 = (x) => Math.round(x * 100) / 100;
  return { status: "mesuré", ...base, grossUsd: r2(real), median: r2(sorted[n >> 1]), q95: r2(sorted[Math.ceil(0.95 * n) - 1]), p: (1 + all.filter((x) => x >= real - 1e-9).length) / (1 + n) };
}

// Heures sans relevé comblées par l'ouverture de la bougie publique de la même heure. Nos relevés restent partout où ils existent,
// donc à chaque entrée réelle. Tout remplacer par des clôtures de bougies décalait l'entrée rejouée d'une heure au plus et donnait
// jusqu'à 7,5 % de faux positifs pour 5 % annoncés. Bougies closes seulement : celle de l'heure en cours change encore. L'ouverture d'une heure sans relevé ne précède aucune entrée.
export function fillSeries(tape, candles, now) {
  const have = new Set((tape?.t || []).map(hourOf)), add = (candles || []).filter((x) => x.t + H <= now && x.o > 0 && !have.has(hourOf(x.t))).map((x) => [x.t, x.o]);
  const all = [...(tape?.t || []).map((t, i) => [t, tape.c[i]]), ...add].sort((x, y) => x[0] - y[0]);
  return { t: all.map((x) => x[0]), c: all.map((x) => x[1]), filled: add.length };
}

// Début de période : les séries sont élaguées et ne commencent pas toutes ensemble. Parmi leurs débuts, celui qui garde le plus de
// trades (le plus ancien à égalité) ; le choix ne regarde aucun résultat. null si aucun trade n'a de série.
export function witnessStart(trades, series, since) {
  const first = (T) => series?.[T]?.t?.[0], starts = [...new Set(trades.map((t) => first(t.T)).filter(Number.isFinite).map((t) => Math.max(since, t)))].sort((a, b) => a - b);
  const kept = (s) => trades.filter((t) => hourOf(first(t.T)) <= hourOf(s) && t.tOpen >= s).length;
  return starts.reduce((best, s) => (best === null || kept(s) > kept(best) ? s : best), null);
}
