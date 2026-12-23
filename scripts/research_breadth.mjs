// Combien de paris indépendants offrent les perps liquides Hyperliquid, marché retiré ? Aucun signal testé : dispersion et corrélations seulement.
import { pathToFileURL } from "node:url";
import { fetchJson } from "../lib/util.mjs";
import { P as BASE, minHit } from "./research_consensus_power.mjs";
const D = 864e5, mean = (a) => a.reduce((s, x) => s + x, 0) / a.length, med = (a) => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const sdev = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
export function corr(a, b) { const A = mean(a), B = mean(b); let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { const x = a[i] - A, y = b[i] - B; ab += x * y; aa += x * x; bb += y * y; } return aa && bb ? ab / Math.sqrt(aa * bb) : 0; }
const rank = (a) => { const o = a.map((x, i) => [x, i]).sort((x, y) => x[0] - y[0]), r = []; o.forEach(([, i], k) => (r[i] = k)); return r; };
// Retire à chaque série sa part liée au panier équipondéré des AUTRES actifs (un actif ne s'explique pas lui-même).
export function residuals(R) {
  const n = R.length, T = R[0].length, sum = Array.from({ length: T }, (_, t) => R.reduce((s, r) => s + r[t], 0));
  return R.map((r) => { const m = r.map((x, t) => (sum[t] - x) / (n - 1)), a = mean(r), b = mean(m); let c = 0, v = 0; for (let t = 0; t < T; t++) { c += (r[t] - a) * (m[t] - b); v += (m[t] - b) ** 2; } return r.map((x, t) => x - a - (c / v) * (m[t] - b)); });
}
// Nombre effectif de paris : N² / Σ corrélation², chaque carré corrigé du bruit d'échantillon. N si tout est indépendant, 1 si tout est identique.
export function effectiveBets(X, { ranks = false } = {}) {
  const Y = ranks ? X.map(rank) : X, n = Y.length, T = Y[0].length; let s = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const q = corr(Y[i], Y[j]) ** 2; s += 2 * ((q * (T - 1) - 1) / (T - 2)); }
  return Math.min(n, n ** 2 / (n + Math.max(0, s)));
}
async function load(count, days) {
  const post = (b) => fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b), timeout: 15000 }, 3), end = Math.floor(Date.now() / D) * D, st = end - (days + 1) * D;
  const [m, c] = await post({ type: "metaAndAssetCtxs" }), top = m.universe.map((u, i) => ({ coin: u.name, off: u.isDelisted, vol: +c[i].dayNtlVlm, half: c[i].impactPxs ? ((+c[i].impactPxs[1] / +c[i].impactPxs[0] - 1) * 1e4) / 2 : null })).filter((x) => !x.off && x.half !== null).sort((a, b) => b.vol - a.vol).slice(0, count);
  const out = await Promise.all(top.map(async (x) => { const k = (await post({ type: "candleSnapshot", req: { coin: x.coin, interval: "1d", startTime: st, endTime: end - 1 } })).filter((y) => y.t >= st && y.t < end), r = k.slice(1).map((y, i) => (y.t - k[i].t === D ? Math.log(y.c / k[i].c) * 1e4 : NaN)); return { ...x, r }; }));
  return { end, asked: top.length, rows: out.filter((x) => x.r.length === days && x.r.every(Number.isFinite)) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const days = 180, x = await load(40, days), r = (v, k = 1) => +v.toFixed(k), t = {};
  console.log(`${days} jours clos au ${new Date(x.end - D).toISOString().slice(0, 10)} ; ${x.rows.length} perps à l'historique complet sur les ${x.asked} plus échangés`);
  for (const n of [10, 20, x.rows.length]) {
    const S = x.rows.slice(0, n), raw = S.map((s) => s.r), X = residuals(raw), h = days / 2, bets = effectiveBets(X), residSd = med(X.map(sdev)), half = med(S.map((s) => s.half)), p = { ...BASE, bets, residSd, tradeCostBp: 4.5 + half };
    t[n] = { "volume 24 h minimal M$": r(Math.min(...S.map((s) => s.vol)) / 1e6), "paris, marché compris": r(effectiveBets(raw)), "paris, marché retiré": r(bets), "par rangs": r(effectiveBets(X, { ranks: true })), "1re moitié": r(effectiveBets(residuals(raw.map((a) => a.slice(0, h))))), "2e moitié": r(effectiveBets(residuals(raw.map((a) => a.slice(h))))), "mouvement propre pb": r(residSd, 0), "demi-écart pb": r(half), "visible en 1 an ×1": minHit(365, { p }), "visible en 1 an ×2": minHit(365, { p, costs: 2 }) };
  }
  console.table(t); console.log(x.rows.map((s) => s.coin).join(" "));
}
