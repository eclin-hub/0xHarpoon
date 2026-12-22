// Le juge : une suite de gains, un nombre d'essais, des frais → un verdict et ses raisons.
// Fonctions pures. Mêmes formules que le moteur Python du Fonds Alpha (Sharpe déflaté, alpha de Newey-West).
const Juge = (() => {
  const som = a => a.reduce((s, v) => s + v, 0), moy = a => som(a) / a.length;
  const ecart = a => { const m = moy(a); return Math.sqrt(som(a.map(v => (v - m) ** 2)) / (a.length - 1)); };
  const cdf = x => { const t = 1 / (1 + .2316419 * Math.abs(x)), d = .3989422804 * Math.exp(-x * x / 2);
    const p = d * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x > 0 ? 1 - p : p; };
  const inv = p => { let a = -9, b = 9; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; cdf(m) < p ? a = m : b = m; } return (a + b) / 2; };
  // niveau que la meilleure de n stratégies sans aucun talent atteint en moyenne
  const chance = n => n <= 1 ? 0 : .4227843351 * inv(1 - 1 / n) + .5772156649 * inv(1 - 1 / (n * Math.E));
  const formes = a => { const n = a.length, m = moy(a), m2 = moy(a.map(v => (v - m) ** 2)), g = moy(a.map(v => (v - m) ** 3)) / m2 ** 1.5, k = moy(a.map(v => (v - m) ** 4)) / m2 ** 2 - 3;
    return [g * Math.sqrt(n * (n - 1)) / (n - 2), (n - 1) / ((n - 2) * (n - 3)) * ((n + 1) * k + 6)]; };
  // régression sur une constante (et la référence), t de Newey-West
  function regression(y, x, L) {
    const n = y.length, sx = x ? som(x) : 0, sxx = x ? som(x.map(v => v * v)) : 1, sy = som(y), sxy = x ? som(x.map((v, i) => v * y[i])) : 0;
    const D = x ? n * sxx - sx * sx : n, I = x ? [sxx / D, -sx / D, n / D] : [1 / n, 0, 0];
    const a = I[0] * sy + I[1] * sxy, b = I[1] * sy + I[2] * sxy;
    const w = y.map((v, i) => { const e = v - a - (x ? b * x[i] : 0); return e * (I[0] + (x ? I[1] * x[i] : 0)); });
    let S = som(w.map(v => v * v));
    for (let l = 1; l <= L && l < n; l++) { let g = 0; for (let i = l; i < n; i++) g += w[i] * w[i - l]; S += 2 * (1 - l / (L + 1)) * g; }
    return { a, b, t: S > 0 ? a / Math.sqrt(S) : 0 };
  }
  // gains : au-dessus du placement sans risque. an : observations par an. ref : gains du marché, mêmes dates.
  function juger(gains, { essais = 1, frais = 0, fraisConnus = 0, an = 12, ref = null, annees = gains.length / an } = {}) {
    const n = gains.length; if (n < 8) return null;
    const x = gains.map(v => v - frais / an), s = ecart(x) > 1e-12 ? moy(x) / ecart(x) : 0, [g, k] = formes(x);
    const v = Math.max(1 - g * s + (k + 2) / 4 * s * s, 1e-9), z = chance(essais);
    const force = s * Math.sqrt(n - 1) / Math.sqrt(v), barre = z * Math.sqrt((n - 1) / n) / Math.sqrt(v);
    const deflate = cdf(force - barre), nw = Math.min(regression(x, null, 5).t, s * Math.sqrt(n)), m = ref ? regression(x, ref, 5) : null;
    const stress = x.map(q => q - (fraisConnus + frais) / an), sd = moy(stress) / ecart(stress), tri = [...x].sort((a, b) => b - a);
    const R = { n, annees, gain: moy(x) * an, vol: ecart(x) * Math.sqrt(an), sharpe: s * Math.sqrt(an), force, barre, exige: barre + 1.645, deflate, t: nw,
      alpha: m && m.a * an, beta: m && m.b, tAlpha: m && m.t, sharpeStress: sd * Math.sqrt(an), sansMeilleurs: (som(x) - som(tri.slice(0, Math.ceil(n * .05)))) / n * an,
      attendre: s > 0 ? Math.max(0, ((z + 1.645) / (s * Math.sqrt(an))) ** 2 - annees) : null };
    R.portes = [
      { id: "gain", ok: nw >= 2 }, { id: "chance", ok: deflate >= .95 }, { id: "marche", ok: m ? m.t >= 2 : null },
      { id: "frais", ok: fraisConnus + frais > 0 ? sd > 0 && sd >= .5 * s : null }, { id: "recul", ok: annees >= 3 }];
    R.verdict = annees < 1 && force > -1.96 ? "tot" : R.gain <= 0 || (m && m.a * an < .005) ? "ecarter"
      : R.portes.every(p => p.ok) ? "tient" : R.portes.every(p => p.ok !== false) ? "confirmer" : "indecis";
    // encore vivante ? cinq dernières années (ou seconde moitié si l'historique est plus court). Alerte seulement : le verdict et sa calibration ne changent pas
    const q = Math.floor(Math.min(5, annees / 2) * n / annees), y = x.slice(-q);
    if (annees >= 4 && q >= 12 && ecart(y) > 1e-12) { const t = Math.min(regression(y, null, 5).t, moy(y) / ecart(y) * Math.sqrt(q)); R.recent = { annees: q * annees / n, gain: moy(y) * an, t, eteinte: R.gain > 0 && t < 1 }; }
    return R;
  }
  return { juger, chance, cdf, inv, moy, ecart };
})();
if (typeof module !== "undefined") module.exports = Juge;
