// Laboratoire prospectif « agentic trading » : politique, témoins et évaluation, rejoués depuis le journal scellé. Papier seulement.
// Une décision n'utilise que ce qui était enregistré avant elle ; elle s'exécute au carnet du relevé suivant, jamais au sien.
import { computeAnytimeNetSequence } from "../sequential_gate.mjs";
export const H = 3600e3, DAY = 24 * H, MIN = 60e3;
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length, r2 = (x) => Math.round(x * 100) / 100;

/* ---------- entrées ---------- */
// Post social : publication, première réception et mesure d'engagement sont trois heures distinctes. Aucune n'est déduite d'une autre.
export function socialItem(raw, receivedAt, seen = {}) {
  const id = String(raw?.id ?? ""), pub = raw?.publishedAt ?? null, e = raw?.engagement;
  if (!id || !Number.isFinite(receivedAt) || (pub !== null && !(pub <= receivedAt))) return null;
  return { id, publishedAt: pub, firstSeen: Math.min(seen[id] ?? receivedAt, receivedAt), engagement: e && e.observedAt <= receivedAt ? e : null };
}
// Comptes gelés → net par actif de base. expositions : [exposure(…)] ou null (compte illisible). Un compte inconnu n'est pas « sans position ».
export function cohortNet(exposures, bases) {
  const known = exposures.filter((x) => x?.complete);
  return { accounts: exposures.length, known: known.length, unknown: exposures.length - known.length,
    net: Object.fromEntries(bases.map((b) => { const u = known.map((x) => x.risks[b]?.usd ?? 0); return [b, { usd: r2(u.reduce((s, x) => s + x, 0)), long: u.filter((x) => x > 0).length, short: u.filter((x) => x < 0).length, flat: u.filter((x) => x === 0).length }]; })) };
}

/* ---------- décision ---------- */
// Bougies closes connues : première version vue pour chaque heure, dans l'ordre du journal.
export function closes(ticks, coin) {
  const by = new Map(); for (const r of ticks) for (const [t, , , , c] of r.candles?.[coin] ?? []) if (t + H <= r.receivedAt && !by.has(t)) by.set(t, c);
  return by;
}
export const slotOf = (t, spec) => Math.floor(t / (spec.slotHours * H)) * spec.slotHours * H;
// → { slot, target | null, why, z } ; target null : maintien
export function decide(by, slot, now, spec, { deadZone = spec.deadZone, short = true, lookback = spec.lookback } = {}) {
  const hold = (why) => ({ slot, target: null, why, z: null });
  if (now - slot > spec.maxDelayMin * MIN) return hold("retard");
  const c = Array.from({ length: spec.volHours + 1 }, (_, i) => by.get(slot - (i + 1) * H));
  if (c.some((x) => !(x > 0))) return hold("bougie manquante");
  const r = c.slice(0, -1).map((x, i) => Math.log(x / c[i + 1])), m = mean(r), sd = Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1));
  if (!(sd > 0)) return hold("volatilité nulle");
  const z = Math.log(c[0] / c[lookback]) / (sd * Math.sqrt(lookback)), dir = z > deadZone ? 1 : z < -deadZone ? -1 : 0;
  return { slot, target: (dir < 0 && !short ? 0 : dir) * spec.size, why: "signal", z: Math.round(z * 1e4) / 1e4 };
}
// Une décision par créneau : au premier relevé du créneau. ticks triés ; ne lit jamais un relevé postérieur à celui qui décide.
export function schedule(ticks, spec, coin = spec.asset, opt) {
  const out = [], by = new Map();
  for (const [i, r] of ticks.entries()) {
    for (const [t, c] of closes([r], coin)) if (!by.has(t)) by.set(t, c);
    const slot = slotOf(r.receivedAt, spec);
    if (slot < spec.startAt || out.at(-1)?.slot === slot) continue;
    const m = r.market?.[coin];
    out.push({ i, at: r.receivedAt, ...(m?.status === "ok" ? decide(by, slot, r.receivedAt, spec, opt) : { slot, target: null, why: "marché illisible", z: null }) });
  }
  return out;
}

/* ---------- exécution ---------- */
// prix moyen payé en parcourant le carnet ; null si la profondeur enregistrée ne suffit pas
export function walk(levels, qty) {
  let left = qty, cost = 0; for (const [p, s] of levels ?? []) { const q = Math.min(left, s); cost += q * p; left -= q; if (left <= 1e-12) return cost / qty; }
  return null;
}
// targets : [{ i, target }] ; costs : multiplicateur des frais et de l'écart au milieu. → équité à chaque relevé
export function replay(ticks, targets, spec, { coin = spec.asset, costs = 1 } = {}) {
  let cash = spec.capital, qty = 0, cur = 0, last = null, pend = null, fees = 0, slip = 0, funding = 0, fills = 0, expired = 0, ruined = null;
  const at = new Map(targets.map((d) => [d.i, d])), equity = [], held = [[-Infinity, 0]], paid = new Set();
  for (const [i, r] of ticks.entries()) {
    const m = r.market?.[coin], ok = m?.status === "ok", mid = ok ? (m.bids[0][0] + m.asks[0][0]) / 2 : null;
    // financement réglé entre deux relevés, sur la quantité tenue à l'heure du règlement
    for (const [t, rate] of r.fundings?.[coin] ?? []) { if (paid.has(t) || t > r.receivedAt) continue; paid.add(t); const q = held.findLast(([a]) => a <= t)[1], px = last ?? mid; if (q && px) { cash -= q * px * rate; funding += q * px * rate; } }
    // capital épuisé : tout s'arrête à zéro, sans rebond possible
    if (ruined === null && ok && cash + qty * mid <= 0) { ruined = r.receivedAt; cash = 0; qty = 0; held.push([r.receivedAt, 0]); }
    if (ruined !== null) pend = null;
    if (pend) {
      if (r.receivedAt - pend.at > spec.maxGapMin * MIN) { pend = null; expired++; }
      else if (ok) {
        const want = (pend.target * (cash + qty * mid)) / mid - qty, px = walk(want > 0 ? m.asks : m.bids, Math.abs(want));
        if (px === null) expired++;
        else if (want) { const fill = mid + (px - mid) * costs, fee = Math.abs(want) * fill * spec.takerFee * costs; cash -= want * fill + fee; qty += want; fees += fee; slip += Math.abs(want) * Math.abs(fill - mid); fills++; held.push([r.receivedAt, qty]); cur = pend.target; }
        pend = null;
      }
    }
    if (ok) last = mid;
    const d = at.get(i); if (d && d.target !== null) pend = d.target !== cur ? { at: r.receivedAt, target: d.target } : null;
    equity.push({ t: r.receivedAt, e: last === null ? spec.capital : cash + qty * last, ok });
  }
  return { equity, fees: r2(fees), slippage: r2(slip), funding: r2(funding), fills, expired, ruined, qty };
}

/* ---------- évaluation ---------- */
// Jours UTC complets et couverts ; la validité ne dépend que des heures de relevé, jamais d'un résultat.
export function validDays(ticks, spec, coin = spec.asset) {
  const ok = ticks.filter((r) => r.market?.[coin]?.status === "ok").map((r) => r.receivedAt), out = [];
  if (!ok.length) return out;
  for (let d = Math.ceil(Math.max(spec.startAt, ok[0]) / DAY) * DAY; d + DAY <= ok.at(-1); d += DAY) {
    const x = [ok.findLast((t) => t <= d), ...ok.filter((t) => t > d && t <= d + DAY), ok.find((t) => t > d + DAY) ?? d + DAY];
    if (x[0] !== undefined && x.every((t, i) => !i || t - x[i - 1] <= spec.maxGapMin * MIN)) out.push(d);
  }
  return out;
}
export function evaluate(ticks, spec, coin = spec.asset) {
  const h1 = schedule(ticks, spec, coin), days = validDays(ticks, spec, coin), map = (f) => h1.map((d) => ({ ...d, target: d.target === null ? null : f(d) }));
  const fast = schedule(ticks, spec, coin, { lookback: spec.slotHours, deadZone: 0, short: false });
  const books = { "H1": h1, "liquidités": [], "toujours acheteur": h1.map((d) => ({ ...d, target: spec.size })), "acheteur aux mêmes heures": map((d) => Math.abs(d.target)), "signal inversé": map((d) => -d.target), "tendance 4 h acheteur ou liquidités": fast,
    "ablation : sans zone neutre": schedule(ticks, spec, coin, { deadZone: 0 }), "ablation : sans vente": schedule(ticks, spec, coin, { short: false }) };
  const T = ticks.map((r) => r.receivedAt), ix = days.map((d) => [T.findLastIndex((t) => t <= d), T.findLastIndex((t) => t <= d + DAY)]), dayReturns = (eq) => ix.map(([a, b]) => (eq[a].e > 0 ? (eq[b].e / eq[a].e - 1) * 1e4 : 0));
  const run = (costs) => Object.fromEntries(Object.entries(books).map(([n, t]) => { const x = replay(ticks, t, spec, { coin, costs }); return [n, { ...x, daily: dayReturns(x.equity) }]; }));
  const w = spec.windowDays, seq = (a) => computeAnytimeNetSequence(a, { alpha: spec.alpha, priorStd: spec.priorStdBp, minVarianceFloor: 25, minTrades: w });
  const out = { hypothesis: spec.id, coin, ticks: ticks.length, decisions: h1.length, holds: h1.filter((d) => d.target === null).reduce((o, d) => ((o[d.why] = (o[d.why] || 0) + 1), o), {}), validDays: days.length, needDays: w * spec.minWindows, costs: {} };
  for (const c of [1, 2]) {
    const x = run(c), a = x.H1.daily, vs = (n) => seq(a.map((v, i) => v - x[n].daily[i])), windows = Array.from({ length: Math.floor(a.length / w) }, (_, k) => r2(a.slice(k * w, (k + 1) * w).reduce((s, v) => s + v, 0)));
    // mêmes positions décalées ensemble : tous les décalages d'au moins une journée
    const known = h1.map((d) => d.target), g = Math.ceil(24 / spec.slotHours), ks = days.length >= w ? Array.from({ length: Math.max(0, known.length - 2 * g + 1) }, (_, k) => g + k) : [], sum = (e) => dayReturns(e).reduce((s, v) => s + v, 0);
    const real = sum(x.H1.equity), beat = ks.filter((k) => sum(replay(ticks, h1.map((d, i) => ({ ...d, target: known[(i + k) % known.length] })), spec, { coin, costs: c }).equity) >= real - 1e-9).length;
    const need = ["liquidités", "acheteur aux mêmes heures", "signal inversé"].map((n) => [n, vs(n)]), p = ks.length ? (1 + beat) / (1 + ks.length) : null;
    out.costs[`×${c}`] = { netUsd: Object.fromEntries(Object.entries(x).map(([n, b]) => [n, r2((b.equity.at(-1)?.e ?? spec.capital) - spec.capital)])), H1: { fees: x.H1.fees, slippage: x.H1.slippage, funding: x.H1.funding, fills: x.H1.fills, expired: x.H1.expired },
      windowsBp: windows, shiftP: p, vs: Object.fromEntries(need.map(([n, s]) => [n, { n: s.n, meanBp: s.meanNet === null ? null : r2(s.meanNet), lowBp: Number.isFinite(s.csLow) ? r2(s.csLow) : null, status: s.status }])),
      pass: windows.length >= spec.minWindows && windows.every((v) => v > 0) && need.every(([, s]) => s.certifiedPositive) && p !== null && p <= spec.alpha };
  }
  const enough = days.length >= w * spec.minWindows, edge = out.costs["×1"].vs["acheteur aux mêmes heures"].meanBp;
  out.verdict = !enough ? "insuffisant" : out.costs["×1"].pass && out.costs["×2"].pass ? "à répliquer sur ETH" : edge <= 0 ? "abandonnée" : "non prouvée";
  return out;   // aucun verdict ne promeut quoi que ce soit : la suite est une décision humaine
}
