// Données des bancs de recherche (scripts/research_*.mjs) et de l'audit SONAR horaire (lib/paper/sonar_scan.mjs), lues
// telles qu'elles sont sur la branche state, sans jamais l'écrire.
//   · loadStateFiles : git show <ref>:<fichier> (lecture seule) ou dossier local ayant la structure de state ;
//   · bougies Hyperliquid horaires (t = ouverture) utilisables à leur clôture t + 1 h seulement (available_ts = t + 1 h) ;
//   · cotes Polymarket : un côté par marché (le plus long), ramené au Oui ; un relevé [t, p] est connu à t (event_ts =
//     available_ts) ; spread spr connu à son horodatage, ignoré s'il a plus de maxAge ;
//   · résolution d'un contrat connue à son échéance seulement (available_ts = end).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseContract, resolveEnd, touchSide, realizedVol, yesSide, touched } from "./barrier_edge.mjs";

const H = 3600e3;
export const KEY = { BTC: "BTC", ETH: "ETH", SOL: "SOL", XRP: "XRP", DOGE: "DOGE", GOLD: "xyz:GOLD", SILVER: "xyz:SILVER", CL: "xyz:CL", SP500: "xyz:SP500", NVDA: "NVDA" };
const arr = (o) => (Array.isArray(o) ? o : Object.values(o || {}));

export function loadStateFiles({ data = null, ref = "origin/state" } = {}) {
  const load = (f) => (data ? JSON.parse(readFileSync(path.join(data, f), "utf8")) : JSON.parse(execFileSync("git", ["show", `${ref}:${f}`], { maxBuffer: 1 << 28, encoding: "utf8" })));
  return { pmh: load("paper/pm_history.json"), mkts: load("paper/pm_markets.json"), lm: load("paper/league_market.json") };
}

// série league_market → bougies par actif SONAR / banc ({ t, h, l, c, f }), triées
export function barsFromSeries(series = {}, keys = KEY) {
  const bars = {};
  for (const [a, k] of Object.entries(keys)) {
    const s = series[k]; if (!s?.t?.length) continue;
    bars[a] = s.t.map((t, i) => ({ t, h: s.h?.[i] ?? s.c[i], l: s.l?.[i] ?? s.c[i], c: s.c[i], f: s.funding?.[i] ?? null })).filter((b) => b.c > 0).sort((x, y) => x.t - y.t);
  }
  return bars;
}

export function marketTools(bars, { volBars = 168, maxAge = 2 * H } = {}) {
  const lastBarIdx = (a, T) => { const B = bars[a]; if (!B) return -1; let lo = 0, hi = B.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (B[m].t + H <= T) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
  const spotAt = (a, T) => { const i = lastBarIdx(a, T); return i >= 0 && T - (bars[a][i].t + H) <= maxAge ? bars[a][i].c : null; };
  const volCache = new Map();
  const sigmaAt = (a, T) => { const i = lastBarIdx(a, T); if (i < volBars) return null; const k = a + i; if (!volCache.has(k)) volCache.set(k, realizedVol(bars[a].slice(i - volBars, i + 1).map((b) => b.c))); return volCache.get(k); };
  const B = Object.values(bars).filter((x) => x.length);
  return { lastBarIdx, spotAt, sigmaAt, marketEnd: B.length ? Math.max(...B.map((x) => x.at(-1).t + H)) : null, marketStart: B.length ? Math.min(...B.map((x) => x[0].t)) : null };
}

// pm_history + pm_markets → contrats (un côté par marché, ramené au Oui) avec leur lecture (actif, forme, seuil, échéance)
export function contractsFromHistory(pmh, mkts = {}) {
  const byCid = new Map();
  for (const e of Object.values(pmh?.pm || {})) {
    const pts = arr(e.pts).filter((p) => Array.isArray(p) && Number.isFinite(p[1])), cur = byCid.get(e.cid);
    if (!pts.length || (cur && cur.pts.length >= pts.length)) continue;
    const ambiguous = arr(e.pts).filter((p) => Array.isArray(p) && p[1] === null).map((p) => p[0]);
    byCid.set(e.cid, { cid: e.cid, ...(ambiguous.length ? { ambiguous } : {}), title: e.title, outcome: e.outcome, coin: e.coin, pts: pts.map(([t, p]) => [t, yesSide(p, e.outcome)]).sort((a, b) => a[0] - b[0]),
      spr: arr(e.spr).filter((p) => Array.isArray(p) && Number.isFinite(p[1])).sort((a, b) => a[0] - b[0]) });
  }
  return [...byCid.values()].map((c) => {
    const endStr = mkts?.[c.cid]?.endDate ?? null, bar = parseContract(c.title, endStr), end = resolveEnd(endStr, bar?.kind ?? null);
    return { ...c, end: Number.isFinite(end) ? end : null, bar };
  });
}

// dernier élément [t, v] d'une série triée avec t ≤ T (recherche dichotomique)
export function lastAt(series, T) {
  let lo = 0, hi = series.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (series[m][0] <= T) { r = m; lo = m + 1; } else hi = m - 1; }
  return r >= 0 ? series[r] : null;
}
export const sprAt = (c, T, maxAge = 2 * H) => { const r = lastAt(c.spr, T); return r && T - r[0] <= maxAge ? r[1] : null; };
export const lastSpr = (c, T) => lastAt(c.spr, T)?.[1] ?? null;
export const quoteAfter = (c, T) => c.pts.find((p) => p[0] >= T) ?? null;

// Résolution (côté Oui), connue à l'échéance : prix réglé par Polymarket s'il existe (référence Binance), sinon chemin du
// sous-jacent Hyperliquid (barrière franchie dans la fenêtre, ou cours à l'échéance). pmEnd : dernier relevé disponible.
export function labelContracts(contracts, bars, tools, { pmEnd }) {
  const { lastBarIdx, spotAt, marketStart, marketEnd } = tools;
  function pathOutcome(c) {
    if (!(c.end <= pmEnd)) return null;
    const last = [...c.pts].reverse().find((p) => p[0] <= c.end + 6 * H) ?? c.pts.at(-1), settled = last[0] >= c.end - 2 * H && (last[1] >= 0.97 || last[1] <= 0.03) ? (last[1] >= 0.97 ? 1 : 0) : null;
    const b = c.bar, B = b && bars[b.asset];
    if (B && (b.kind.startsWith("touch") || b.kind === "touch")) {
      const t0 = c.pts[0][0], S0 = spotAt(b.asset, t0), kind = S0 ? touchSide(b.kind, b.level, S0) : null;
      if (kind && c.pts[0][1] < 0.97 && t0 >= marketStart && c.end <= marketEnd) {
        const hit = touched(B.map((x) => ({ t: x.t, h: x.h, l: x.l })), kind, b.level, t0 - H, c.end);
        return { y: hit != null ? 1 : 0, settled };
      }
    }
    if (b && (b.kind === "above" || b.kind === "below") && B && c.end <= marketEnd) {
      const i = lastBarIdx(b.asset, c.end); const S = i >= 0 ? B[i].c : null;
      if (S) return { y: (b.kind === "above" ? S > b.level : S < b.level) ? 1 : 0, settled };
    }
    return { y: null, settled };
  }
  for (const c of contracts) {
    const r = pathOutcome(c);
    c.res = r?.settled != null ? { y: r.settled, src: "prix réglé", path: r.y ?? null } : r?.y != null ? { y: r.y, src: "chemin", path: r.y } : null;
  }
  return contracts;
}

// tout le jeu de données d'un banc
export function prepareResearchData({ pmh, mkts, lm }, opts = {}) {
  const bars = barsFromSeries(lm?.series || {}), tools = marketTools(bars, opts), contracts = contractsFromHistory(pmh, mkts);
  const pmTimes = contracts.flatMap((c) => c.pts.map((p) => p[0]));
  const pmStart = Math.min(...pmTimes), pmEnd = Math.max(...pmTimes);
  labelContracts(contracts, bars, tools, { pmEnd });
  return { bars, ...tools, contracts, pmStart, pmEnd, series: lm?.series || {} };
}
