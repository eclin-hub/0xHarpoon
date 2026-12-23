// Avant d'écrire l'hypothèse n° 2 : un avantage tiré du financement serait-il visible en un an, et battrait-il un placement sans risque ?
// Données publiques Hyperliquid et FRED, lecture seule. Le passé sert à dimensionner le test, jamais de preuve.
import { pathToFileURL } from "node:url";
import { halfWidthAt } from "../lib/sequential_gate.mjs";
import { fetchJson, fetchText } from "../lib/util.mjs";
export const P = Object.freeze({ alpha: 0.05 / 6, perpFeeBp: 4.5, spotFeeBp: 7, spreadBp: { BTC: 0.2, ETH: 1.3 }, days: 365, basisDays: 200 });
const D = 864e5, H = 3600e3, Z80 = 0.8416;
export const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export const sdev = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
// Coût d'une entrée ou d'une sortie des deux jambes, pb du notionnel (moitié des deux écarts comprise).
export const sideCost = (coin, costs = 1, p = P) => (p.perpFeeBp + p.spotFeeBp + p.spreadBp[coin]) * costs;
// Meilleur gain possible de toute règle « dans / dehors » qui connaîtrait l'avenir : borne supérieure, coûts compris.
export function bestTiming(gains, cost) {
  let out = 0, inn = -Infinity; for (const g of gains) [out, inn] = [Math.max(out, inn - cost), Math.max(inn, out - cost) + g];
  return Math.max(out, inn - cost);
}
// Plus petit gain quotidien visible en n jours avec 80 % de chances ; écart-type de référence du mélange = dispersion attendue.
export const minMean = (sd, n, p = P) => halfWidthAt(n, sd, { alpha: p.alpha, priorStd: Math.max(5, sd), minVarianceFloor: 25 }) + (Z80 * sd) / Math.sqrt(n);
// notional : part du capital réellement placée, le reste sert de marge. → pb du capital par jour
export function carry({ funding, basis, bill, coin, notional = 1, costs = 1 }, p = P) {
  const c = 2 * sideCost(coin, costs, p), n = funding.length, net = (notional * (funding.reduce((s, x) => s + x, 0) - c)) / n;
  const sd = notional * Math.hypot(sdev(basis), sdev(funding)), best = (notional * bestTiming(funding.map((f) => f - bill / notional), c / 2)) / n;
  return { netBp: net, excessBp: net - bill, sdBp: sd, needBp: minMean(sd, p.days, p), bestTimingExcessBp: best };
}
async function load() {
  const post = (b) => fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b), timeout: 15000 }, 3);
  const end = Math.floor(Date.now() / D) * D, st = end - P.days * D, meta = (await post({ type: "spotMeta" })), tok = (n) => meta.tokens.find((t) => t.name === n).index;
  const bill = (await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS3MO&cosd=${new Date(st).toISOString().slice(0, 10)}`, {}, 2)).trim().split(/\r?\n/).slice(1).map((l) => +l.split(",")[1]).filter((x) => x > 0);
  const out = { bill: (mean(bill) * 100) / 365, billPct: mean(bill), end, coins: {} };
  await Promise.all(["BTC", "ETH"].map(async (coin) => {
    const step = 20 * D, rows = (await Promise.all(Array.from({ length: Math.ceil(P.days / 20) }, (_, i) => post({ type: "fundingHistory", coin, startTime: st + i * step, endTime: Math.min(end, st + (i + 1) * step) - 1 })))).flat(), by = new Map();
    for (const x of rows) { const d = Math.floor(x.time / D) * D; by.set(d, [...(by.get(d) ?? []), +x.fundingRate * 1e4]); }
    if (by.size !== P.days || [...by.values()].some((x) => x.length !== 24)) throw new Error(`${coin} : financement incomplet`);
    const pair = meta.universe.find((u) => u.tokens[0] === tok("U" + coin) && u.tokens[1] === 0).name;
    const px = async (c) => new Map((await post({ type: "candleSnapshot", req: { coin: c, interval: "1h", startTime: end - P.basisDays * D, endTime: end - 1 } })).map((k) => [k.t, +k.c])), [perp, spot] = await Promise.all([px(coin), px(pair)]);
    const b = []; for (let t = end - P.basisDays * D + 23 * H; t < end; t += D) if (perp.has(t) && spot.has(t)) b.push([t, (spot.get(t) / perp.get(t) - 1) * 1e4]);
    const move = []; for (let i = 1; i < b.length; i++) if (b[i][0] - b[i - 1][0] === D) move.push(b[i][1] - b[i - 1][1]);
    const day = []; for (let i = 1; i < b.length; i++) if (b[i][0] - b[i - 1][0] === D) day.push((perp.get(b[i][0]) / perp.get(b[i - 1][0]) - 1) * 1e4);
    out.coins[coin] = { funding: [...by].sort((x, y) => x[0] - y[0]).map(([, x]) => x.reduce((s, v) => s + v, 0)), basis: move, daySd: sdev(day) };
  }));
  return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const x = await load(), r = (v) => +v.toFixed(2), t = {};
  console.log(`365 jours clos au ${new Date(x.end - D).toISOString().slice(0, 10)} ; bon du Trésor 3 mois moyen ${r(x.billPct)} % l'an, ${r(x.bill)} pb par jour`);
  for (const [coin, d] of Object.entries(x.coins)) for (const notional of [1, 0.75]) for (const costs of [1, 2]) t[`${coin} placé ${notional * 100} % coûts ×${costs}`] = Object.fromEntries(Object.entries(carry({ ...d, bill: x.bill, coin, notional, costs })).map(([k, v]) => [k, r(v)]));
  console.table(t);
  for (const [coin, d] of Object.entries(x.coins)) { const q = [0, 1, 2, 3].map((i) => r(mean(d.funding.slice(i * 91, (i + 1) * 91)))); console.log(JSON.stringify({ coin, financementParTrimestre: q, joursNegatifs: d.funding.filter((f) => f < 0).length, variationBase: r(sdev(d.basis)), pariDirectionnelMoitieDuCapital: { dispersion: r(d.daySd / 2), gainMinimalVisibleEnUnAn: r(minMean(d.daySd / 2, 365)) } })); }
}
