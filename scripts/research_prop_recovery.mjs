// Diagnostic synthétique : zone de récupération contre témoins, mêmes signaux et même perte prévue ; ordre réel des journées contre
// tirages IID et par blocs. Aucune donnée de marché, aucune règle de fournisseur reproduite exactement.
//   node scripts/research_prop_recovery.mjs [bandes=40] [graine=1]   → JSON ; erreurs types entre bandes indépendantes
import { LADDERS, LIFE, plannedLossR, runSignal, drawdowns, dayOrder, lifecycle, atLeastOnce } from "../lib/paper/prop_recovery.mjs";

const T = Number(process.argv[2]) || 40, SEED = Number(process.argv[3]) || 1, STEPS = 48, HALF = 24, DAYS = 1500, NEED = 420, STARTS = 25;
const Z = 1.5, K = 1.5, RISK = 600, COST = 0.03, only = process.argv[4];   // unités de prix : 1 = écart-type d'un pas ; COST par lot et par côté
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const WORLDS = { "sans avantage": 0, "régimes persistants, moyenne nulle": 0.12 };

// régime de ±drift dans le sens du signal, 20 jours en moyenne ; volatilité par régimes. Deux signaux par jour, sens tiré au hasard.
function tape(seed, drift) {
  const u = rng(seed), g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()), days = Object.fromEntries(Object.keys(LADDERS).map((k) => [k, []])), sig = Object.fromEntries(Object.keys(LADDERS).map((k) => [k, []]));
  let sign = u() < 0.5 ? 1 : -1, vol = 1;
  for (let d = 0; d < DAYS; d++) {
    if (u() < 0.05) sign = -sign;
    if (u() < 0.05) vol = u() < 0.5 ? 0.7 : 1.4;
    const acc = Object.fromEntries(Object.keys(LADDERS).map((k) => [k, { m: [], base: 0 }]));
    for (let w = 0; w < STEPS / HALF; w++) {
      const dir = u() < 0.5 ? 1 : -1, p = [0]; for (let i = 0; i < HALF; i++) p.push(p[i] + vol * g() + dir * sign * drift);
      for (const [k, ladder] of Object.entries(LADDERS)) {
        const s = runSignal(p, { dir, Z, K, ladder, unit: RISK / (plannedLossR(ladder) * Z), cost: COST }), a = acc[k];
        sig[k].push(s); for (const x of s.mtm.slice(1)) a.m.push(a.base + x); a.base += s.pnl;
      }
    }
    for (const k in acc) days[k].push(acc[k].m);
  }
  return { days, sig };
}
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length, stat = (x, d = 3) => { const m = mean(x), s = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, x.length - 1) / x.length); return [+m.toFixed(d), +s.toFixed(d)]; };
// réussite observée sur 4 essais moins celle qu'on calcule en supposant l'indépendance ; erreur type par jackknife entre bandes
const gap = (a, b) => { const f = (x, y) => mean(y) - atLeastOnce(mean(x), LIFE.attempts), n = a.length, all = f(a, b), j = a.map((_, i) => f(a.filter((_, k) => k !== i), b.filter((_, k) => k !== i))), m = mean(j); return [+all.toFixed(3), +Math.sqrt(((n - 1) / n) * j.reduce((s, x) => s + (x - m) ** 2, 0)).toFixed(3)]; };
const out = { params: { bandes: T, graine: SEED, joursParBande: DAYS, departsParBande: STARTS, Z, K, risquePrevu: RISK, cout: COST, cycle: LIFE }, mondes: {} };
for (const [name, drift] of Object.entries(WORLDS)) {
  if (only && !name.startsWith(only)) continue;
  const S = {}, L = {};
  for (let t = 0; t < T; t++) {
    const { days, sig } = tape(SEED * 1_000_003 + t * 7919, drift), draw = rng(SEED * 77_777 + t);
    for (const k in LADDERS) {
      const x = sig[k], lots = mean(x.map((s) => s.lots)), dds = Array.from({ length: 50 }, (_, i) => drawdowns(x.slice(i * 40, i * 40 + 40), LIFE.initial)), won = x.filter((s) => s.pnl > 0), pnl = mean(x.map((s) => s.pnl));
      const o = (S[k] ??= { gain: [], net: [], brut: [], lots: [], pire: [], latentGagnants: [], ddEquite: [], ddSolde: [] });
      o.gain.push(mean(x.map((s) => (s.pnl > 0 ? 1 : 0)))); o.net.push(pnl); o.brut.push(pnl + lots * COST); o.lots.push(lots); o.pire.push(Math.min(...x.map((s) => s.worst))); o.latentGagnants.push(mean(won.map((s) => s.worst))); o.ddEquite.push(mean(dds.map((d) => d.equity))); o.ddSolde.push(mean(dds.map((d) => d.balance)));
    }
    for (const kind of ["chrono", "iid", 5, 20]) {
      const orders = Array.from({ length: STARTS }, (_, i) => dayOrder(kind, DAYS, NEED, draw, Math.floor((i * (DAYS - NEED)) / STARTS)));
      for (const k in LADDERS) {
        const r = orders.map((o) => lifecycle(days[k], o)), o = ((L[kind] ??= {})[k] ??= { p1: [], p4: [], indep: [], w1: [], w2: [], net: [] });
        o.p1.push(mean(r.map((x) => +x.passes[0]))); o.p4.push(mean(r.map((x) => +x.funded))); o.w1.push(mean(r.map((x) => +(x.payouts.length > 0)))); o.w2.push(mean(r.map((x) => +(x.payouts.length > 1)))); o.net.push(mean(r.map((x) => x.net)));
      }
    }
  }
  out.mondes[name] = {
    signaux: Object.fromEntries(Object.entries(S).map(([k, o]) => [k, Object.fromEntries(Object.entries(o).map(([f, v]) => [f, stat(v, f === "gain" ? 3 : 1)]))])),
    cycles: Object.fromEntries(Object.entries(L).map(([kind, v]) => [kind, Object.fromEntries(Object.entries(v).map(([k, o]) => [k, { p1: stat(o.p1), p4: stat(o.p4), p4siIndependant: +atLeastOnce(mean(o.p1), LIFE.attempts).toFixed(3), ecart: gap(o.p1, o.p4), retrait1: stat(o.w1), retrait2: stat(o.w2), net: stat(o.net, 0) }]))])),
  };
}
console.log(JSON.stringify(out));
