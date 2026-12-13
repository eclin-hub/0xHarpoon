// Collecte prospective légère des carnets publics Polymarket (paper/pm_book_tape.json, publié) : contrat dans
// docs/contracts/pm_book_tape.md. À chaque cycle horaire, pour 12 marchés binaires au plus, les carnets des deux issues du
// MÊME marché (YES / NO) sont lus sur clob.polymarket.com (lecture seule, aucun secret, aucun ordre) ; on garde les 10
// meilleurs niveaux [prix, taille] du dernier relevé et, pour 14 jours, une ligne horaire : meilleurs prix et prix moyen
// d'un ordre au marché de 10 / 25 / 50 $ à l'achat et à la vente.
// But : mesurer le coût d'exécution réel d'un petit ticket, pour le comparer plus tard au champ `exec` journalisé des trades
// et à la règle du simulateur (pas de replay ni de backtest : on n'a pas d'historique de carnets, on le constitue).
// Pur sauf collectPmBooks (réseau, fonction de lecture injectée).

export const PM_TAPE_CFG = Object.freeze({ maxMarkets: 12, minLiq: 1000, budgets: [10, 25, 50], depthLevels: 10, retentionDays: 14, concurrency: 4 });
export const PM_TAPE_HIST_COLUMNS = Object.freeze(["t", "yesBid", "yesAsk", "noBid", "noAsk",
  "yesBuy10", "yesBuy25", "yesBuy50", "noBuy10", "noBuy25", "noBuy50", "yesSell10", "yesSell25", "yesSell50", "noSell10", "noSell25", "noSell50"]);
const H = 3600e3, DAY = 86400e3;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const rd = (x, d = 5) => (fin(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

export const emptyPmTape = (cfg = PM_TAPE_CFG) => ({ version: 1, updatedAt: null, source: "clob.polymarket.com/book (runner GitHub Actions, lecture seule)",
  budgetsUsd: [...cfg.budgets], depthLevels: cfg.depthLevels, retentionDays: cfg.retentionDays, histColumns: [...PM_TAPE_HIST_COLUMNS], markets: [], errors: [] });

// Ordre au marché de `budget` dollars sur un côté du carnet (niveaux du meilleur au pire).
//   achat : dépense `budget` $ sur les asks ; vente : cède budget / mid parts sur les bids.
// → { avgPx, shares, slip (|avgPx − mid|), full } ; carnet trop mince : avgPx null, full false.
export function marketOrder(levels, budget, { side = "buy", mid = null } = {}) {
  if (!(budget > 0) || !Array.isArray(levels) || !levels.length) return { avgPx: null, shares: null, slip: null, full: false };
  let usd = 0, sh = 0;
  if (side === "buy") {
    for (const [p, s] of levels) { const take = Math.min(s, (budget - usd) / p); sh += take; usd += take * p; if (budget - usd < 1e-9) break; }
    if (budget - usd > 1e-9) return { avgPx: null, shares: rd(sh, 4), slip: null, full: false };
  } else {
    if (!(mid > 0)) return { avgPx: null, shares: null, slip: null, full: false };
    const want = budget / mid;
    for (const [p, s] of levels) { const take = Math.min(s, want - sh); sh += take; usd += take * p; if (want - sh < 1e-9) break; }
    if (want - sh > 1e-9) return { avgPx: null, shares: rd(sh, 4), slip: null, full: false };
  }
  const avg = usd / sh;
  return { avgPx: rd(avg), shares: rd(sh, 4), slip: mid > 0 ? rd(Math.abs(avg - mid)) : null, full: true };
}

// carnet normalisé ({ t, bids, asks, tick, minSize } de lib/pm.mjs normalizePmBook) → résumé d'un côté du marché.
// Horloge : bookTs = horodatage du CLOB (ms ; un horodatage en secondes est converti), lagMs = heure du relevé − bookTs
// (âge du carnet vu par le runner, négatif si l'horloge du runner retarde). Profondeur : sur TOUS les niveaux reçus, pas
// seulement les 10 gardés (depthUsd = Σ prix × taille, levels = nombre de niveaux), pour savoir ce que la troncature cache.
export function summarizeBook(book, cfg = PM_TAPE_CFG, atMs = null) {
  if (!book) return null;
  const bids = (book.bids || []).filter(([p, s]) => p > 0 && p < 1 && s > 0).sort((a, b) => b[0] - a[0]);
  const asks = (book.asks || []).filter(([p, s]) => p > 0 && p < 1 && s > 0).sort((a, b) => a[0] - b[0]);
  const bestBid = bids[0]?.[0] ?? null, bestAsk = asks[0]?.[0] ?? null;
  const mid = bestBid != null && bestAsk != null ? rd((bestBid + bestAsk) / 2) : null;
  const per = (side) => Object.fromEntries(cfg.budgets.map((b) => [String(b), marketOrder(side === "buy" ? asks : bids, b, { side, mid })]));
  const bookTs = fin(book.t) && book.t > 0 ? (book.t < 1e12 ? book.t * 1000 : book.t) : null, usd = (lv) => rd(lv.reduce((a, [p, s]) => a + p * s, 0), 2);
  return { bookTs, lagMs: bookTs != null && fin(atMs) ? Math.round(atMs - bookTs) : null, levels: { bid: bids.length, ask: asks.length }, depthUsd: { bid: usd(bids), ask: usd(asks) }, bids: bids.slice(0, cfg.depthLevels), asks: asks.slice(0, cfg.depthLevels), bestBid, bestAsk, mid,
    spread: bestBid != null && bestAsk != null ? rd(bestAsk - bestBid) : null, tick: book.tick ?? null, minSize: book.minSize ?? null, buy: per("buy"), sell: per("sell") };
}

// marchés à suivre : Oui / Non du catalogue (issues « Yes » puis « No », deux jetons), un par conditionId, suivis d'abord,
// puis par volume 24 h. Les marchés à deux équipes (« A / B ») sont écartés : le contrat compare YES et NO d'un même marché.
const isYesNo = (m) => m?.outcomes?.length === 2 && m.outcomes.every((o) => o.token) && /^yes$/i.test(m.outcomes[0].name) && /^no$/i.test(m.outcomes[1].name);
export function selectPmMarkets(catalog, prev = null, cfg = PM_TAPE_CFG) {
  return selectionOf(catalog, prev, cfg).markets;
}
// sélection avec ses chiffres, pour mesurer le biais : univers du catalogue, éligibles, retenus, et pourquoi chacun
export function selectionOf(catalog, prev = null, cfg = PM_TAPE_CFG) {
  const all = catalog?.markets || [], byCid = new Map();
  for (const m of all) if (m?.cid && isYesNo(m) && (m.liq ?? 0) >= cfg.minLiq && !byCid.has(m.cid)) byCid.set(m.cid, m);
  const ok = [...byCid.values()], kept = (prev?.markets || []).map((m) => byCid.get(m.cid)).filter(Boolean);
  const rest = ok.filter((m) => !kept.includes(m)).sort((a, b) => (b.vol24 ?? 0) - (a.vol24 ?? 0));
  const markets = [...kept, ...rest].slice(0, cfg.maxMarkets), keptSet = new Set(kept);
  return { markets, why: new Map(markets.map((m, i) => [m.cid, { rank: i + 1, selectedBy: keptSet.has(m) ? "suivi" : "volume" }])),
    universe: { catalogAt: catalog?.at ?? null, catalogRows: all.length, catalogMarkets: new Set(all.map((m) => m?.cid).filter(Boolean)).size, yesNoEligible: ok.length, selected: markets.length,
      rule: `Oui / Non, liquidité ≥ ${cfg.minLiq} $, suivis d'abord puis volume 24 h décroissant, ${cfg.maxMarkets} au plus` } };
}

const histRow = (tSec, y, n, budgets) => [tSec, y?.bestBid ?? null, y?.bestAsk ?? null, n?.bestBid ?? null, n?.bestAsk ?? null,
  ...budgets.map((b) => y?.buy[b]?.avgPx ?? null), ...budgets.map((b) => n?.buy[b]?.avgPx ?? null),
  ...budgets.map((b) => y?.sell[b]?.avgPx ?? null), ...budgets.map((b) => n?.sell[b]?.avgPx ?? null)];

// Intègre un relevé : snaps = [{ market (ligne du catalogue), yes: carnet | null, no: carnet | null }].
// Une ligne d'historique par heure UTC et par marché (un second relevé dans la même heure la remplace).
export function updatePmTape(prev, snaps, { now = Date.now(), errors = [], cfg = PM_TAPE_CFG, selection = null } = {}) {
  const tape = prev?.version === 1 ? structuredClone(prev) : emptyPmTape(cfg);
  Object.assign(tape, { budgetsUsd: [...cfg.budgets], depthLevels: cfg.depthLevels, retentionDays: cfg.retentionDays, histColumns: [...PM_TAPE_HIST_COLUMNS] });
  const hourSec = Math.floor(now / H) * 3600, at = new Date(now).toISOString(), byCid = new Map(tape.markets.map((m) => [m.cid, m]));
  for (const { market: m, yes, no } of snaps) {
    const y = summarizeBook(yes, cfg, now), n = summarizeBook(no, cfg, now);
    if (!y && !n) continue;
    const e = byCid.get(m.cid) ?? { cid: m.cid, hist: [] };
    Object.assign(e, { ...(selection?.why.get(m.cid) ?? {}), q: m.q ?? null, slug: m.slug ?? null, end: m.end ?? null, vol24: m.vol24 ?? null,
      yes: { name: m.outcomes[0].name, token: String(m.outcomes[0].token) }, no: { name: m.outcomes[1].name, token: String(m.outcomes[1].token) },
      latest: { at, yes: y, no: n, parity: { askSum: y?.bestAsk != null && n?.bestAsk != null ? rd(y.bestAsk + n.bestAsk) : null,
        bidSum: y?.bestBid != null && n?.bestBid != null ? rd(y.bestBid + n.bestBid) : null } } });
    const row = histRow(hourSec, y, n, cfg.budgets.map(String));
    if (e.hist.at(-1)?.[0] === hourSec) e.hist[e.hist.length - 1] = row; else e.hist.push(row);
    byCid.set(m.cid, e);
  }
  const cut = now / 1000 - cfg.retentionDays * DAY / 1000;
  tape.markets = [...byCid.values()].map((m) => ({ ...m, hist: m.hist.filter((r) => r[0] >= cut) })).filter((m) => m.hist.length);
  tape.updatedAt = at; tape.errors = errors.slice(0, 20);
  if (selection) tape.universe = selection.universe;
  return tape;
}

// Lecture réseau : fetchBook(token) → carnet normalisé (lib/pm.mjs fetchBook). Concurrence bornée, erreurs collectées.
export async function collectPmBooks(markets, fetchBook, cfg = PM_TAPE_CFG) {
  const jobs = markets.flatMap((m) => m.outcomes.slice(0, 2).map((o, i) => ({ m, i, token: o.token, name: o.name })));
  const got = new Map(), errors = [];
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(cfg.concurrency, jobs.length) }, async () => {
    while (k < jobs.length) { const j = jobs[k++];
      try { got.set(`${j.m.cid}|${j.i}`, await fetchBook(j.token)); } catch (e) { errors.push(`${j.m.cid}|${j.name} : ${String(e?.message || e).split("\n")[0].slice(0, 120)}`); } }
  }));
  return { snaps: markets.map((m) => ({ market: m, yes: got.get(`${m.cid}|0`) ?? null, no: got.get(`${m.cid}|1`) ?? null })), errors };
}

export async function refreshPmBookTape(prev, catalog, fetchBook, { now = Date.now(), cfg = PM_TAPE_CFG } = {}) {
  const selection = selectionOf(catalog, prev, cfg), markets = selection.markets;
  if (!markets.length) return { tape: prev ?? null, error: "carnets Polymarket : aucun marché binaire dans le catalogue" };
  const { snaps, errors } = await collectPmBooks(markets, fetchBook, cfg);
  return { tape: updatePmTape(prev, snaps, { now, errors, cfg, selection }), error: errors.length ? `carnets Polymarket : ${errors.length} lecture(s) en échec` : null };
}
