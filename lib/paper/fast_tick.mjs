// Tick rapide (node scripts/paper.mjs --fast-tick, toutes les 5 à 10 min) : 0 appel LLM, 0 $.
//   1. livre principal : funding des heures pleines franchies, sorties obligatoires (stop-loss au prix mark, échéances),
//      valorisation et freins de drawdown (simulator.tick) — le livre principal n'a ni objectif ni trailing stop ;
//   2. ligues D2 / D3 : stops et objectifs de chaque carnet au prix courant (leagueStops), sans nouvelle barre ;
//   3. barre horaire due (dernière barre ≥ 55 min) : nouvelle barre et signaux déterministes D2 / D3 (stepLeagues),
//      exactement comme le cycle horaire, qui ne la rejouera pas (une barre par heure au plus) ;
//   4. choc de marché : |mouvement| > 2,5 % depuis la dernière barre horaire sur BTC, ETH ou un actif du livre →
//      shock = true. Informatif depuis le retrait du livre principal (11/12/2026) : le workflow ne relance plus de cycle
//      complet avec vote IA.
// Livre principal retiré (CONFIG.mainBook) : étape 1 sautée, portefeuille ni valorisé ni réécrit (mainBook: false).
import { tick } from "./simulator.mjs";
import { updateLiveMarket, stepLeagues, leagueStops, leagueAssets, COIN, updateLedger } from "./league_engine.mjs";
import { buildCatalog, isPmKey, UNIVERSE_CFG } from "./universe.mjs";
import { asHistory } from "./pm_history.mjs";
import { quoteState, lastValue } from "./quotes.mjs";
import { journalEntries, cohortScores } from "./cohort_ledger.mjs";
import { refreshPmCatalog } from "./pm_catalog.mjs";
import { pmComplement } from "./risk.mjs";
import { CONFIG } from "./config.mjs";
import { stepD2Challengers, d2ChallengerAssets, d2ChallengersView } from "./d2_challengers.mjs";

export const FAST_CFG = Object.freeze({ barGapMin: 55, shockPct: 0.025, shockCoins: ["BTC", "ETH"] });
const H = 3600e3;

// prix courant d'une clé de série : perps via le prix mark Hyperliquid (8 tickers : COIN), Polymarket via la dernière cote.
//   sans now (ligues officielles) : dernière cote connue, sans limite d'âge ;
//   avec now (cohorte séparée) : dernière cote exécutable vieille de maxAgeH au plus (3 h, comme le catalogue des ligues) ;
//     clé absente sinon, ou si le dernier relevé du marché est à 0, à 1 ou ambigu (quotes.quoteState) ;
//   avec now et value : dernière valeur connue, même ancienne, pour valoriser sans déclencher (quotes.lastValue).
export function marksFor(keys, markets = {}, history = null, { now = null, maxAgeH = UNIVERSE_CFG.pmFreshH, value = false } = {}) {
  const out = {};
  for (const k of keys) {
    if (isPmKey(k)) {   // cote de l'issue, ou 1 − cote de l'issue complémentaire
      if (now != null) {
        const q = value ? null : quoteState(history, k, now, { maxAge: maxAgeH * H }), p = value ? lastValue(history, k, now) : q && !q.halted ? q.p : null;
        if (p != null) out[k] = p;
        continue;
      }
      const e = history?.pm?.[k.replace(/^PM:/, "")], p = e?.pts?.at(-1)?.[1];
      if (p > 0) { out[k] = p; continue; }
      const c = history?.pm?.[String(pmComplement(k) || "").replace(/^PM:/, "")]?.pts?.at(-1)?.[1];
      if (c > 0 && c < 1) out[k] = Math.round((1 - c) * 1e6) / 1e6;
      continue;
    }
    const m = markets[COIN[k] ?? k]?.mark;
    if (m > 0) out[k] = m;
  }
  return out;
}

// → { portfolio, trades, leagues, live, closed, stepped, shock: { hit, moves } } ; aucune écriture, aucun réseau
export function fastTick({ portfolio, extra = {}, leagues, live, history = null, pmHistory = null, now = Date.now(), cfg = FAST_CFG, mainBook = true }) {
  const markets = extra.markets || {}, hist = asHistory(pmHistory, history);
  // livre principal retiré : portefeuille rendu tel quel, aucun trade
  const t = mainBook ? tick(portfolio, extra, now) : { portfolio, trades: [], problems: [] };
  // références du choc : dernière clôture horaire connue, avant toute nouvelle barre
  const lastClose = (k) => live?.series?.[k]?.c?.at(-1) ?? null;
  const shockKeys = [...new Set([...cfg.shockCoins, ...(portfolio.positions || []).filter((q) => q.venue === "hl").map((q) => Object.keys(COIN).find((T) => COIN[T] === q.coin) ?? q.coin)])];
  const moves = {};
  for (const k of shockKeys) { const ref = lastClose(k), m = markets[COIN[k] ?? k]?.mark; if (ref > 0 && m > 0) moves[k] = Math.round((m / ref - 1) * 1e4) / 1e4; }
  const hit = Object.entries(moves).filter(([, v]) => Math.abs(v) > cfg.shockPct).map(([k]) => k);
  // stops D2 / D3 au prix courant
  const keys = new Set();
  for (const e of leagues?.entries || []) if ((e.division === "D2" || e.division === "D3") && e.d2?.book) for (const k of Object.keys(e.d2.book.positions || {})) keys.add(k);
  const ls = leagueStops(leagues, marksFor([...keys], markets, hist), now);
  let st = ls.state, L = live, stepped = false;
  // barre horaire due : signaux déterministes D2 / D3
  const last = Math.max(0, ...Object.values(live?.series || {}).map((s) => s.t?.at(-1) || 0));
  if (Object.keys(markets).length && now - last >= cfg.barGapMin * 60e3) {
    const catalog = buildCatalog({ markets, history: hist, now });
    L = updateLiveMarket(live, { markets, history: hist, now, assets: leagueAssets(st, catalog), minGapMin: cfg.barGapMin });
    st = stepLeagues(st, L, { now, regime: st.regime ?? null, catalog });
    stepped = true;
  }
  return { portfolio: t.portfolio, trades: t.trades, problems: t.problems, leagues: st, live: L, closed: ls.closed, stepped, shock: { hit: hit.length > 0, coins: hit, moves } };
}

// Point d'entrée CLI (scripts/paper.mjs --fast-tick). deps : { enrich } injectable. Écrit portefeuille, journal des trades,
// ligues, prix des ligues et carnet ; jamais la courbe d'équité (horaire) ni les votes.
export async function runFastTick({ store, FILES, portfolio, now = Date.now(), dry = false, noNet = false, enrich, env = process.env, appendOutput = null, getPmJson = null,
  mainBook = CONFIG.mainBook.enabled }) {
  const open = mainBook ? portfolio.positions || [] : [];
  const extra = noNet ? { markets: {}, hlBooks: {}, pmBooks: {}, resolutions: {}, errors: [] }
    : await enrich({ coins: open.filter((p) => p.venue === "hl").map((p) => p.coin), tokens: open.filter((p) => p.venue === "pm").map((p) => p.token), cids: open.filter((p) => p.venue === "pm").map((p) => p.cid) });
  const [leagues, live, history, pmHistory, ledgerPrev] = await Promise.all([FILES.leagues, FILES.leagueMarket, FILES.history, FILES.pmHistory, FILES.ledger].map((f) => store.readJson(f).catch(() => null)));
  const r = fastTick({ portfolio, extra, leagues: leagues ?? { entries: [], log: [] }, live: live ?? { series: {} }, history, pmHistory, now, mainBook });
  let arena = null, arenaPrior = null, arenaView = null, arenaError = null;
  if (!noNet && env.D2_CHALLENGERS_ENABLED !== "false" && FILES.d2Arena) try {
    const prior = await store.readJson(FILES.d2Arena);
    if (prior) {
      const markets = extra.markets || {}, hist = asHistory(pmHistory, history);
      const catalog = buildCatalog({ markets, history: hist, now });
      const mk = [...new Set([...Object.keys(r.live?.series || {}), ...d2ChallengerAssets(prior, catalog)])];
      const marks = marksFor(mk, markets, hist, { now }), values = marksFor(mk, markets, hist, { now, value: true });
      // Match: signaux au cycle horaire avec les observations complètes ; sorties seules entre les cycles.
      const nextArena = stepD2Challengers(prior, null, { now, regime: r.leagues?.regime, catalog, marks, values });
      arenaView = d2ChallengersView(nextArena);
      arena = nextArena; arenaPrior = prior;
    }
  } catch (e) { arenaError = `match D2 séparé : ${e.message || e}`; }
  // catalogue Polymarket public rafraîchi toutes les 10 min (relais pour la France, où Polymarket est bloqué)
  const pc = noNet || !getPmJson ? { catalog: null, error: null } : await refreshPmCatalog(await store.readJson(FILES.pmCatalog).catch(() => null), { getJson: getPmJson, now, pmHistory });
  const next = { ...r.portfolio, fastTickAt: new Date(now).toISOString() };
  const summary = { at: next.fastTickAt, mode: "fast-tick", llmCalls: 0, mainBook: mainBook ? "actif" : "retiré", equity: next.equity, positions: next.positions.length, trades: r.trades.map((x) => `${x.type} ${x.id || ""} ${x.reason || ""}`),
    leagueExits: r.closed, hourlyBar: r.stepped, shock: r.shock, pmCatalog: pc.catalog ? pc.catalog.markets.length : null, problems: [...(extra.errors || []), ...(r.problems || []), ...(pc.error ? [pc.error] : []), ...(arenaError ? [arenaError] : [])] };
  console.log(JSON.stringify(summary, null, 1));
  if (!dry) {
    if (r.trades.length) await store.appendJsonl(FILES.trades, r.trades);
    await store.writeJson(FILES.leagues, r.leagues);
    await store.writeJson(FILES.leagueMarket, r.live);
    if (r.closed.length || r.stepped) await store.writeJson(FILES.ledger, updateLedger(ledgerPrev, r.leagues, now));
    if (pc.catalog) await store.writeJson(FILES.pmCatalog, pc.catalog);
    if (arena) try {
      await store.appendJsonl(FILES.cohortJournal, journalEntries(arenaPrior, arena, now));   // avant l'état : une coupure répète une ligne, n'en perd pas
      await store.writeJson(FILES.d2Arena, arena);
      const cs = cohortScores(arena, { now }); if (cs) await store.writeJson(FILES.cohortScores, cs);
      await store.writeJson(FILES.d2ArenaPublic, arenaView);
    } catch (e) { console.warn("Match D2 : sauvegarde incomplète", e.message || e); }
    if (mainBook) await store.savePortfolio(next);
  }
  // GitHub Actions : sortie « shock » lue par le workflow pour lancer le cycle complet
  if (appendOutput && env.GITHUB_OUTPUT) await appendOutput(env.GITHUB_OUTPUT, `shock=${r.shock.hit ? "true" : "false"}\n`);
  return { ...r, summary };
}
