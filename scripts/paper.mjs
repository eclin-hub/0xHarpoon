// Point d'entrée horaire de l'agent de paper trading (SPEC.md).
//   node scripts/paper.mjs             -> un cycle complet, écrit dans data/paper/
//   node scripts/paper.mjs --dry-run   -> même cycle, n'écrit rien
//   --no-shadow-grid : pas de grille Shadow-Opt ce cycle (les paires existantes avancent quand même)
//   node scripts/paper.mjs --no-net    -> n'appelle aucune API (relevé local seulement)
//   node scripts/paper.mjs --no-llm    -> n'appelle aucun LLM (agent de secours)
//   node scripts/paper.mjs --main-book -> réactive pour un essai le livre principal « Paper trading LLM », retiré le 11/12/2026
//                                         (CONFIG.mainBook) : vote des LLM, exécution, livre fantôme, classement des votants
//   node scripts/paper.mjs --with-x    -> réactive la collecte X (coupée par défaut : CONFIG.x.enabled = false ; aussi X_ENABLED=true)
//   node scripts/paper.mjs --no-x      -> force la coupure de X (défaut) ; RSS, arXiv et chasse Builders restent actifs
//   node scripts/paper.mjs --x-force   -> avec --with-x : collecte X même si la dernière a moins de 45 min (aussi : X_FORCE=true)
//   node scripts/paper.mjs --fast-tick -> tick rapide sans LLM (5 à 10 min) : stops et barre horaire D2/D3, détection de choc
//                                         (informative) ; stops du livre principal seulement s'il est réactivé (fast_tick.mjs)
//   --data=<dossier>                   -> autre dossier de données que ./data
// Étapes branchées : socle, données, simulateur (funding, résolutions, stops, échéances, valorisation),
// freins de drawdown, notes des baleines, candidats et signaux (data/paper/candidates.json), vote des LLM et exécution,
// PnL contrefactuel par modèle (shadow_book.json) et métriques (metrics.json), collecte X (x_alpha.json) et compétition
// à 3 divisions (leagues.json) dont les champions étaient mêlés au vote des LLM (meta-ensemble, router.mjs).
// Depuis le 11/12/2026, le livre principal (vote, exécution, fichiers du livre) est retiré : le cycle garde la collecte, les
// ligues, Shadow-Opt, Chimera, Dionysos et Zephyr, et n'écrit plus portfolio_state / equity_curve / trades_history /
// model_votes / shadow_book / metrics / llm_ranking / openrouter_models (fichiers historiques gardés, lisibles).
import { Store, DEFAULT_DATA_DIR, FILES, utcNow } from "../lib/paper/store.mjs";
import { loadSnapshot, enrich, fetchPriorSources } from "../lib/paper/loader.mjs";
import { tick } from "../lib/paper/simulator.mjs";
import { emptyScores, updateScores, setPriors, priorsFromHl, priorsFromPm, keyOf } from "../lib/paper/scorer.mjs";
import { gatherHl, gatherPm, finalizeHl, finalizePm, selectCandidates } from "../lib/paper/candidates.mjs";
import { coinSentiment, partnersOf, findPairs, updateHistory, snapshotQuotes, movedMarkets, detectLeadLag } from "../lib/paper/cross.mjs";
import { CONFIG } from "../lib/paper/config.mjs";
import { LLMRouter, metaWeights, mixDecisions, META, DEFAULT_PROVIDERS, discoverOpenRouter, withDiscovered } from "../lib/paper/router.mjs";
import { evaluateMacroRegime, emptyRegimeCache, regimeContext, withRegime, STRESS, REGIME_CFG } from "../lib/paper/regime_agent.mjs";
import { fetchCalendar } from "../lib/alt.mjs";
import { emptyLeagues, admitBlueprints, maybeMutate, defaultMutator, updateLiveMarket, stepLeagues, championSignals, libraryStatus, TICKER_OF, updateLedger,
  COIN, migrateUniverses, leagueAssets, leagueView, rescueRelegated, rollPmUniverses, applyEarlyRelegations, setLiveImbalance } from "../lib/paper/league_engine.mjs";
import { buildCatalog, isPmKey } from "../lib/paper/universe.mjs";
import { wakeReasons, decide, underlyingMoves } from "../lib/paper/decision.mjs";
import { executeDecisions } from "../lib/paper/execute.mjs";
import { markToMarket } from "../lib/paper/simulator.mjs";
import { fetchL2Book, fetchOhlc } from "../lib/hl.mjs";
import { fetchBook, fetchGammaMarket, fetchResolution, fetchResolutionProof } from "../lib/pm.mjs";
import { pmInfoFromSnapshot, resolvePmInfo, annotatePm, withSignalOdds, pmTokensFromSnapshot, resolvePmTokens } from "../lib/paper/pminfo.mjs";
import { exitKey } from "../lib/paper/risk.mjs";
import { emptyShadow, addShadows, updateShadows, modelStats } from "../lib/paper/shadow.mjs";
import { summarize } from "../lib/paper/metrics.mjs";
import { borderCandidates, borderNeeds, markSeen, pmMoverCandidates } from "../lib/paper/border.mjs";
import { runXAlpha, promptContext, compileLibrary, blueprintExtractor, builderScorer } from "../lib/paper/x_scraper.mjs";
import { withExplain } from "../lib/paper/explain.mjs";
import { emptyRanking, rankModels, updateHealth, recordCycle } from "../lib/paper/llm_ranking.mjs";
import { updatePmHistory, backfillPmHistory, asHistory, ingestCatalog, ingestBooks } from "../lib/paper/pm_history.mjs";
import { fetchPriceHistory } from "../lib/pm.mjs";
import { quantVaultLibrary } from "../lib/paper/quant_vault.mjs";
import { refreshPmCatalog } from "../lib/paper/pm_catalog.mjs";
import { emptyShadow as emptyShadowOpt, seedPilot, spawnNext, refreshQueue, stepShadow } from "../lib/paper/shadow_opt.mjs";
import { availableParallelism } from "node:os";
import { marksFor, runFastTick } from "../lib/paper/fast_tick.mjs";
import { saveCohort, witnessSeries } from "../lib/paper/cohort_ledger.mjs";
import { staleHeld, cidOfKey, turn } from "../lib/paper/quotes.mjs";
import { VERSION as D2_COHORT_V, MAX_LAG as D2_MAX_LAG, initD2Challengers, stepD2Challengers, d2ChallengerAssets, halfSpreads, d2ChallengersView } from "../lib/paper/d2_challengers.mjs";
import { withMarketContext } from "../lib/paper/market_context.mjs";
import { crossVenueScan, crossVenueCandidates, thresholdMarkets, levyBookFlows, microPanel } from "../lib/paper/cross_venue.mjs";
import { spectralRegime, spectralContext, spectralVeto, withSpectral } from "../lib/paper/spectral_regime.mjs";
import { bayesTable, labelTrades, multipliersFor } from "../lib/paper/bayesian_weights.mjs";
import { thermoMap, thermoVeto, pmJumpSeries } from "../lib/paper/thermodynamics.mjs";
import { updateEcology, ecologyMap, predatorVeto, ECO_BASKET, collectBooks } from "../lib/paper/predator_prey.mjs";
import { redTeam, logRedTeam } from "../lib/paper/red_team.mjs";
import { immuneLibrary } from "../lib/paper/immune_evolution.mjs";
import { liquidationWall } from "../lib/paper/candidates.mjs";
import { acousticMap, measureCrowdHypnosis, findPolymarketConvexityBugs } from "../lib/paper/orpheus.mjs";
import { sonarScan } from "../lib/paper/sonar_scan.mjs";
import { capacityScan, capacityCandidates } from "../lib/paper/capacity_scan.mjs";
import { updateMicroTape } from "../lib/paper/perp_micro_tape.mjs";
import { refreshPmBookTape } from "../lib/paper/pm_book_tape.mjs";
import { detectWeatherMarkets, fetchWeatherEvents, collectForecasts } from "../lib/paper/weather_oracle.mjs";
import { runZephyrCycle } from "../lib/paper/weather_strategies.mjs";
import { appendFile } from "node:fs/promises";

const args = process.argv.slice(2);
const dry = args.includes("--dry-run"), noNet = args.includes("--no-net"), noLlm = args.includes("--no-llm"), noShadowGrid = args.includes("--no-shadow-grid");
// X coupé par défaut ; --no-x l'emporte toujours sur --with-x / X_ENABLED
// livre principal « Paper trading LLM » : retiré (CONFIG.mainBook.enabled = false) ; --main-book le réactive pour un essai
const mainBook = CONFIG.mainBook.enabled || args.includes("--main-book");
const withX = !args.includes("--no-x") && (args.includes("--with-x") || /^(1|true)$/i.test(process.env.X_ENABLED || "") || CONFIG.x.enabled);
const dataDir = args.find((a) => a.startsWith("--data="))?.slice(7) || DEFAULT_DATA_DIR;
const PRIORS_EVERY = 24 * 3600e3;

const now = Date.now();
const store = new Store(dataDir);
const portfolio = await store.loadPortfolio();
// tick rapide : aucun LLM, aucune collecte ; le reste du cycle n'est pas exécuté
if (args.includes("--fast-tick")) {
  const { fetchJson } = await import("../lib/util.mjs");
  await runFastTick({ store, FILES, portfolio, now, dry, noNet, enrich, mainBook, appendOutput: appendFile, getPmJson: (u) => fetchJson(u, {}, 2) });
  process.exit(0);
}
let scores = (await store.readJson(FILES.whaleScores)) ?? emptyScores(now);
const snap = await loadSnapshot(dataDir, now);
let shadow = (await store.readJson(FILES.shadow)) ?? emptyShadow();
const borderFile = await store.readJson(FILES.border).catch((e) => ({ proposals: [], error: e.message }));   // écrit par la tâche Claude (branche border)
const borderSeen = portfolio.borderSeen || [], bNeeds = borderNeeds(borderFile, borderSeen);

// données utiles : positions ouvertes de l'agent + marchés des baleines Polymarket fermées depuis le dernier cycle
const open = portfolio.positions || [];
const coins = open.filter((p) => p.venue === "hl").map((p) => p.coin);
const tokens = [...open.filter((p) => p.venue === "pm").map((p) => p.token), ...bNeeds.tokens];
const newPmCloses = snap.events.filter((e) => e.t > scores.cursor && e.kind === "close" && e.src === "pm" && e.cid);
const cids = [...open.filter((p) => p.venue === "pm").map((p) => p.cid), ...newPmCloses.map((e) => e.cid), ...shadow.open.filter((s) => s.venue === "pm").map((s) => s.cid)];
const extra = noNet ? { markets: {}, hlBooks: {}, pmBooks: {}, resolutions: {}, errors: [] } : await enrich({ coins, tokens, cids });
const problems = [...snap.problems, ...extra.errors];

// notes des baleines : poids de départ une fois par jour (baleines du relevé seulement), puis fermetures récentes
if (!noNet && (!scores.priorsAt || now - Date.parse(scores.priorsAt) > PRIORS_EVERY) && (snap.hl.length || snap.pm.length)) {
  const src = await fetchPriorSources();
  const known = new Set([...snap.hl.map((a) => keyOf("hl", a.addr)), ...snap.pm.map((w) => keyOf("pm", w.addr))]);
  const all = { ...priorsFromHl(src.hlRows), ...priorsFromPm(src.pmBoards) };
  scores = { ...setPriors(scores, Object.fromEntries(Object.entries(all).filter(([k]) => known.has(k)))), priorsAt: new Date(now).toISOString() };
  problems.push(...src.errors);
}
const sc = updateScores(scores, snap.events, { resolutions: extra.resolutions });
scores = sc.scores;

const t = tick(portfolio, extra, now);

// positions fantômes des modèles : sorties (stop, horizon, résolution) avant les nouveaux votes
const pmPrices = {};
for (const [k, q] of snapshotQuotes(snap, now)) if (q.price > 0 && q.price < 1) pmPrices[k] = q.price;   // portefeuilles à jour seulement
const sh = updateShadows(shadow, { markets: extra.markets, resolutions: extra.resolutions, pmPrices }, now);
shadow = sh.book;

// candidats (SPEC §3) : regroupement et convergence sans réseau, puis ATR pour les meilleurs groupes seulement
const ghl = gatherHl(snap, scores, now), gpm = gatherPm(snap, scores, now);
const history = updateHistory(await store.readJson(FILES.history), snap, extra.markets, now);
const moved = movedMarkets(history, now), pre = ghl.pass.slice(0, CONFIG.signals.prefilterMax);
const atrCoins = [...pre.map((g) => g.coin), ...pre.flatMap((g) => partnersOf(g.coin)), ...moved.map((m) => m.coin), ...bNeeds.coins];
const ex2 = noNet || !atrCoins.length ? { ohlc: {}, errors: [] } : await enrich({ atrCoins, markets: extra.markets });
problems.push(...ex2.errors);
const data = { markets: extra.markets, ohlc: { ...extra.ohlc, ...ex2.ohlc } };
const rejected = [...ghl.rejected, ...gpm.rejected, ...ghl.pass.slice(CONFIG.signals.prefilterMax).map((g) => ({ id: g.id, reason: "hors des groupes préfiltrés" }))];
const hlFinal = [], pmFinal = [];
for (const g of pre) { const r = finalizeHl(g, data, snap.hl); r.ok ? hlFinal.push(r.cand) : rejected.push({ id: r.id, reason: r.reason }); }
for (const g of gpm.pass) { const r = finalizePm(g, now); r.ok ? pmFinal.push(r.cand) : rejected.push({ id: r.id, reason: r.reason }); }
const pairs = findPairs(hlFinal, coinSentiment(ghl.all), data.ohlc, data.markets);
const ll = detectLeadLag(history, data.ohlc, now);
rejected.push(...ll.rejected);
const sel = selectCandidates([...hlFinal, ...pmFinal, ...pairs, ...ll.candidates], t.portfolio);
const border = borderCandidates(borderFile, borderSeen, { markets: extra.markets, ohlc: data.ohlc, pmBooks: extra.pmBooks }, now);   // en plus des 5 meilleurs
if (borderFile?.error) problems.push(`border_proposals.json : ${borderFile.error}`);
// cotes Polymarket des ligues : historique horaire 14 jours (pm_history.json), alimenté par market_history.json
let pmHist = updatePmHistory(await store.readJson(FILES.pmHistory).catch(() => null), history, { now });
// catalogue Polymarket public (pm_catalog.json) : relais pour « Mon Portefeuille » (Polymarket bloqué en France par l'ANJ)
let pmCatalog = (await store.readJson(FILES.pmCatalog).catch(() => null)) ?? null;
if (!noNet) { const pc = await refreshPmCatalog(pmCatalog, { now, pmHistory: pmHist }); pmCatalog = pc.catalog; if (pc.error) problems.push(pc.error); }
// cotes du catalogue versées dans pm_history.json pour les marchés déjà suivis (les deux issues) : une issue quittée par
// les baleines garde une cote fraîche au lieu de se figer
pmHist = ingestCatalog(pmHist, pmCatalog, { now }).ph;
// collecte prospective des carnets publics Polymarket (YES / NO du même marché, coût de 10 / 25 / 50 $) : lecture seule,
// indépendante des ligues et de la règle D3 (docs/contracts/pm_book_tape.md)
let pmBookTape = null;
if (!noNet) { try { const pt = await refreshPmBookTape(await store.readJson(FILES.pmBookTape).catch(() => null), pmCatalog, fetchBook, { now }); pmBookTape = pt.tape; if (pt.error) problems.push(pt.error); } catch (e) { problems.push(`carnets Polymarket : ${e.message || e}`); } }
// écarts bid-ask des carnets CLOB lus ce cycle (coût d'exécution Polymarket des ligues, prime sur celui du catalogue)
pmHist = ingestBooks(pmHist, extra.pmBooks, { now }).ph;
// livre principal : les 3 plus forts mouvements de cote Polymarket (2 h / 24 h) soumis au vote à chaque cycle, en plus des
// autres candidats (LONG de l'issue qui monte ou de l'issue opposée, jamais de SHORT, un pari par marché)
const pmMoves = pmMoverCandidates(pmHist, { pmCatalog, portfolio: t.portfolio, taken: [...sel.candidates, ...border.candidates], now });
const dossier = { at: new Date(now).toISOString(), wakeLLM: sel.wakeLLM || border.candidates.length > 0 || pmMoves.candidates.length > 0, minScore: CONFIG.signals.minScore,
  candidates: [...sel.candidates, ...border.candidates, ...pmMoves.candidates], rejected: [...sel.rejected, ...border.rejected, ...pmMoves.rejected, ...rejected].slice(0, 80) };
problems.push(...t.problems);

// intitulés lisibles des marchés Polymarket (titre, échéance, lien) : candidats, positions ouvertes, et rattrapage des
// lignes récentes de l'historique et des votes (la page relit pm_markets.json pour celles écrites sans intitulé)
const pastTrades = await store.readJsonl(FILES.trades), pastVotes = (await store.readJsonl(FILES.votes)).slice(-1000);
const pmWanted = [...t.portfolio.positions, ...dossier.candidates, ...dossier.rejected, ...pastTrades.slice(-500), ...pastVotes.filter((v) => v.type === "decision")];
const pmi = await resolvePmInfo(pmWanted, await store.readJson(FILES.pmMarkets), { known: pmInfoFromSnapshot(snap, history), fetchGamma: noNet ? null : fetchGammaMarket, now });
problems.push(...pmi.errors);
dossier.candidates = dossier.candidates.map((c) => annotatePm(c, pmi.cache));

// X (Twitter) : flux ε (contexte des votants, demi-vie < 4 h) et flux ∞ (Blueprints de stratégies). Jamais bloquant.
const prevX = await store.readJson(FILES.xAlpha).catch(() => null);
const xForce = args.includes("--x-force") || /^(1|true)$/i.test(process.env.X_FORCE || "");
// Blueprints compilés APRÈS le vote (compileLibrary, plus bas) : le quota par minute de Groq reste aux votants
// carnet permanent : empreintes des idées déjà compilées, jamais renvoyées au LLM (chasse « Alpha & Builders »)
const xr = await runXAlpha({ prev: prevX, cache: (await store.readJson(FILES.xCache).catch(() => null)) ?? {}, now, net: !noNet, force: xForce, x: withX,
  extract: noNet || noLlm ? null : undefined, scorer: noNet || noLlm ? null : undefined, deferCompile: !noNet && !noLlm, ledger: await store.readJson(FILES.ledger).catch(() => null) }).catch((e) => { problems.push(`X : ${e.message || e}`); return { alpha: prevX, cache: null }; });
const xContext = xr.alpha ? promptContext(xr.alpha.epsilon?.tickers, now) : null;

// classement dynamique des modèles (shadow_book.json) : rang et poids cible (4 % à 30 %) de tous les modèles actifs,
// recalculé à chaque cycle ; poids du cycle et causes d'échec après le vote (recordCycle). Le meilleur votant actif
// sert aussi à la synthèse du régime macro.
// votants gratuits d'OpenRouter : découverts dans le catalogue public (gardé 6 h), les identifiants « :free » changeant souvent
let orModels = [], orRouting = [], orCache = (await store.readJson(FILES.openrouterModels).catch(() => null)) ?? null;
if (mainBook && process.env.OPENROUTER_API_KEY && !process.env.PAPER_LLM_PROVIDERS) {
  const od = await discoverOpenRouter({ cache: orCache, now, net: !noNet && !noLlm });
  orModels = od.models; orRouting = od.routing ?? []; orCache = od.cache;
  if (od.error) problems.push(od.models.length ? `${od.error} (liste en cache gardée)` : od.error);
}
const llmRouter = new LLMRouter(process.env.PAPER_LLM_PROVIDERS ? {} : { providers: withDiscovered(DEFAULT_PROVIDERS, orModels, orRouting) });
const rankPrev = (await store.readJson(FILES.llmRanking).catch(() => null)) ?? emptyRanking();
// livre retiré : classement figé (non réécrit) ; il ne sert plus à rien en aval
let ranking = mainBook ? rankModels({ models: llmRouter.rankable(), book: shadow, state: rankPrev, now }) : rankPrev;

// Compétition à 3 divisions : D1 (labo synthétique) pour les nouveaux Blueprints du Flux ∞, mutation Gen-2 périodique,
// D2 et D3 sur les vrais prix horaires. Jamais bloquant : une erreur laisse les ligues en l'état.
let leagues = (await store.readJson(FILES.leagues).catch(() => null)) ?? emptyLeagues();
let live = (await store.readJson(FILES.leagueMarket).catch(() => null)) ?? { series: {} };
// univers élargi : catalogue du cycle (tous les perps Hyperliquid, cotes Polymarket suivies) ; stratégies d'avant
// l'élargissement migrées une fois vers le groupe de leur classe ; actifs à suivre = univers résolus des stratégies actives
let catalog = buildCatalog({ markets: extra.markets, history: asHistory(pmHist, history), now });
leagues = migrateUniverses(leagues, now);
// marchés Polymarket résolus ou figés dans un univers explicite : remplacés par des marchés vivants du même thème
try { leagues = rollPmUniverses(leagues, catalog, asHistory(pmHist, history), now); } catch (e) { problems.push(`ligues : univers Polymarket : ${e.message || e}`); }
const leagueExtra = leagueAssets(leagues, catalog);
// cohorte séparée : issues tenues sans cote exécutable récente → cote du moment et résolution explicite relues au CLOB
const cohortPrior = await store.readJson(FILES.d2Arena).catch((e) => { problems.push(`match D2 séparé : ${e.message || e}`); return undefined; });
const COHORT_READS = 12, heldAll = staleHeld((cohortPrior?.accounts || []).map((a) => a.book), pmHist, now), cohortCids = turn(heldAll.map(cidOfKey), now, COHORT_READS);
const cohortHeld = heldAll.sort((a, b) => cohortCids.indexOf(cidOfKey(a)) - cohortCids.indexOf(cidOfKey(b)));   // même tour pour les cotes
// amorçage des cotes des ligues sous 48 points par l'historique public du CLOB (prices-history, 1 h)
if (!noNet) try {
  const bf = await backfillPmHistory(pmHist, (tok) => fetchPriceHistory(tok), { keys: leagueExtra.filter(isPmKey), held: cohortHeld, now });
  pmHist = bf.ph;
  if (bf.filled.length) catalog = buildCatalog({ markets: extra.markets, history: asHistory(pmHist, history), now });
  problems.push(...bf.errors.map((e) => `ligues : historique Polymarket ${e}`));
} catch (e) { problems.push(`ligues : historique Polymarket : ${e.message || e}`); }
try {
  const candles = {};
  if (!noNet) for (const [coin, T] of Object.entries(TICKER_OF)) if ((live.series[T]?.c.length ?? 0) < 200) {
    try { candles[T] = await fetchOhlc(coin, "1h", 21); } catch (e) { problems.push(`ligues : bougies ${coin} : ${e.message || e}`); }
  }
  // amorçage des perps hors des 8 tickers (bougies 1 h sur 21 jours), 25 au plus par cycle ; les cotes Polymarket viennent
  // de market_history.json. Ensuite, un point par heure : league_market.json sert de cache.
  if (!noNet) for (const k of leagueExtra.filter((x) => !isPmKey(x) && (live.series[x]?.c.length ?? 0) < 200).slice(0, 25)) {
    try { candles[k] = await fetchOhlc(k, "1h", 21); } catch (e) { problems.push(`ligues : bougies ${k} : ${e.message || e}`); }
  }
  live = updateLiveMarket(live, { markets: extra.markets, xTickers: xr.alpha?.epsilon?.tickers, history: asHistory(pmHist, history), now, candles, assets: leagueExtra });
} catch (e) { problems.push(`ligues : prix live : ${e.message || e}`); }

// Méta-Agent de Régime Macro : calendrier économique, volatilité / funding / Flux ε, synthèse LLM (cache 2 h). Il décide
// quelles familles de stratégies D2/D3 sont autorisées et règle le risque des nouvelles ouvertures. Jamais bloquant.
let regimeCache = (await store.readJson(FILES.regimeCache).catch(() => null)) ?? emptyRegimeCache(), regime = null;
try {
  const rr = await evaluateMacroRegime({ fetchCalendar: noNet ? null : fetchCalendar, live, markets: extra.markets, epsilon: xr.alpha?.epsilon?.tickers,
    // synthèse LLM du régime : liée au livre principal (elle choisissait son modèle d'après le classement des votants) ;
    // livre retiré → régime aux seules règles quantitatives, aucun appel LLM
    router: noNet || noLlm || !mainBook || !llmRouter.available().length ? null : llmRouter, ranking, cache: regimeCache, now, useLlm: mainBook });
  regime = rr.regime; regimeCache = rr.cache;
  for (const n of regime.notes) problems.push(`régime : ${n}`);
} catch (e) { problems.push(`régime : ${e.message || e}`); }
const stress = STRESS.includes(regime?.regime);

// Project Dionysos : état écologique (open interest, profondeur L2, funding par actif, ecology_state.json) et pièges
// Lotka-Volterra, calculés avant les ligues (porte trap_veto des Blueprints) puis affinés avec les carnets des candidats.
let ecoState = (await store.readJson(FILES.ecology).catch(() => null)) ?? null, eco = {}, thermo = {}, ecoBooks = {};
const keyOfCoin = (c) => TICKER_OF[c] ?? c;
const liqWallOf = (coin) => { const m = extra.markets[coin], atr = data.ohlc?.[coin]?.atr; if (!(m?.mark > 0 && atr > 0) || !snap.hl?.length) return null;
  return { long: liquidationWall(snap.hl, coin, "long", m.mark, atr).share, short: liquidationWall(snap.hl, coin, "short", m.mark, atr).share }; };
const ecoCoins = [...Object.keys(TICKER_OF), ...ECO_BASKET, ...dossier.candidates.filter((c) => c.venue === "hl" && c.coin).map((c) => c.coin), ...t.portfolio.positions.filter((q) => q.venue === "hl").map((q) => q.coin)];
try {
  // profondeur L2 du panier principal à chaque cycle (proies de Lotka-Volterra sur tout le panier, pas seulement les candidats)
  if (!noNet) {
    const lb = await collectBooks(ECO_BASKET, fetchL2Book, { have: extra.hlBooks });
    ecoBooks = lb.books;
    if (lb.errors.length) problems.push(`dionysos · carnets L2 : ${lb.errors.slice(0, 4).join(" ; ")}`);
    ecoState = updateEcology(ecoState, { markets: extra.markets, books: ecoBooks, coins: ecoCoins, now });
    // gène LevyPathLeadLag : déséquilibre L2 du cycle posé sur la dernière barre des séries des ligues (s.imb)
    setLiveImbalance(live, ecoBooks, { now });
  }
  eco = ecologyMap(ecoState, { markets: extra.markets, books: ecoBooks, liqWallOf });
} catch (e) { problems.push(`dionysos · écologie : ${e.message || e}`); }
try {
  // équipes natives Quant Vault (déterministes) + bibliothèque ∞ ; une équipe déjà admise n'est jamais rejouée
  // (carnet permanent : une équipe éliminée puis purgée de leagues.json n'est pas réadmise)
  const ledgerPrev = await store.readJson(FILES.ledger).catch(() => null);
  const tested = new Set((ledgerPrev?.strategies || []).map((s) => s.id));
  // repêchage unique des stratégies éliminées de D2 avant 45 trades sous l'ancienne règle (DD ≤ 16 %)
  leagues = rescueRelegated(leagues, ledgerPrev, { now });
  leagues = admitBlueprints(leagues, [...quantVaultLibrary(now).filter((b) => !tested.has(b.id)), ...(xr.alpha?.infinity?.blueprints || [])], { now });
  leagues = await maybeMutate(leagues, { now, mutator: noNet || noLlm ? null : defaultMutator({ catalog }) });
  // relégations anticipées (EARLY_RELEGATIONS, une fois chacune) : avant stepLeagues, qui remplit la place libérée ce cycle
  leagues = applyEarlyRelegations(leagues, undefined, { now });
  leagues = stepLeagues(leagues, live, { now, regime, catalog, traps: Object.fromEntries(Object.entries(eco).map(([c, x]) => [keyOfCoin(c), x.trap_score])) });
  // sélection immunitaire : une stratégie éliminée de D2 ce cycle est autopsiée (5 pires trades) et son descendant Gen-4
  // vacciné passe le Labo D1 avec le protocole 35 graines
  const im = immuneLibrary(leagues, live.series, now);
  if (im.items.length) leagues = admitBlueprints(leagues, im.items, { now });
  problems.push(...im.notes.map((n) => `immunité : ${n}`));
} catch (e) { problems.push(`ligues : ${e.message || e}`); }
// Match paper : aucune mutation des carnets officiels, du catalogue ou de leur champ de prix.
let d2Arena = null, d2ArenaPublic = null;
if (!noNet && process.env.D2_CHALLENGERS_ENABLED !== "false") try {
  if (cohortPrior === undefined) throw new Error("état illisible, rien n'est avancé ni réécrit");
  const own = cohortPrior?.status === "observing" && cohortPrior.version === D2_COHORT_V ? cohortPrior : initD2Challengers(leagues, { now });
  const resolutions = {};
  for (const cid of cohortCids.slice(0, COHORT_READS)) try { resolutions[cid] = await fetchResolutionProof(cid); } catch (e) { problems.push(`match D2 séparé : résolution ${cid.slice(0, 10)}… : ${e.message || e}`); }
  const series = live?.series || {};
  const mk = [...new Set([...Object.keys(series), ...d2ChallengerAssets(own, catalog)])], hist = asHistory(pmHist, history);
  const marks = marksFor(mk, extra.markets, hist, { now, maxAgeH: D2_MAX_LAG / 3600e3 }), values = marksFor(mk, extra.markets, hist, { now, value: true });
  const next = stepD2Challengers(own, live, { now, regime, catalog, marks, values, resolutions, spreads: halfSpreads(mk, extra.markets, hist, now),
    traps: Object.fromEntries(Object.entries(eco).map(([c, x]) => [keyOfCoin(c), x.trap_score])) });
  d2ArenaPublic = d2ChallengersView(next);
  d2Arena = next;
} catch (e) { problems.push(`match D2 séparé : ${e.message || e}`); }
// Shadow-Opt (lib/paper/shadow_opt.mjs) : paires Champion (jumeau) vs Challenger optimisé des stratégies D2 / D3, dans
// shadow_opt.json, sans jamais toucher leagues.json. Une seule grille par cycle (le premier parent de la file, budget
// SHADOW_CFG.budgetMs) ; les suivants aux cycles horaires suivants. Paire pilote semée sans grille.
let shadowOpt = null;
try {
  shadowOpt = (await store.readJson(FILES.shadowOpt).catch(() => null)) ?? emptyShadowOpt();
  shadowOpt = seedPilot(shadowOpt, leagues, { now });
  if (!noShadowGrid) {
    const { evaluateGrid } = await import("./research_grid.mjs");
    const workers = Math.max(1, Math.min(3, availableParallelism() - 1));
    const sp = await spawnNext(shadowOpt, leagues, (bps, o) => evaluateGrid(bps, { ...o, workers }), { now, max: 1 });
    shadowOpt = sp.state;
  } else shadowOpt = refreshQueue(shadowOpt, leagues);
  shadowOpt = stepShadow(shadowOpt, leagues, live, { now, regime });
} catch (e) { problems.push(`shadow-opt : ${e.message || e}`); }
const champions = championSignals(leagues, live, regime);
// en stress, le meta-ensemble relève aussi sa conviction minimale (60 → 70)
const metaCfg = stress ? { ...META, minConviction: REGIME_CFG.stressRisk.minConviction } : META;
// livre retiré : plus de partage LLM / D3 du poids des décisions ; on garde la liste des champions et leur poids relatif
// (PSR × régime), sans biais de portefeuille. Aucun calcul des ligues, du Cockpit ni de l'Allocation ne lit llm / d3.
leagues.meta = mainBook ? { at: new Date(now).toISOString(), regime: regime?.regime ?? null, ...metaWeights(champions, t.portfolio, metaCfg) }
  : { at: new Date(now).toISOString(), regime: regime?.regime ?? null, mainBook: "retiré", champions: metaWeights(champions, null, metaCfg).champions };
// positions ouvertes et derniers trades des stratégies D2 / D3, publiés dans x_alpha.json (tiroir de l'arène)
if (xr.alpha) try { xr.alpha.leagues = leagueView(leagues, live, { catalog, history, now }); } catch (e) { problems.push(`ligues : vue D2/D3 : ${e.message || e}`); }
// carnet permanent : relu, fusionné avec l'état des ligues de ce cycle (jamais de suppression), réécrit
let ledger = null;
try { ledger = updateLedger(await store.readJson(FILES.ledger).catch(() => null), leagues, now); } catch (e) { problems.push(`carnet des stratégies : ${e.message || e}`); }
if (xr.alpha?.infinity?.blueprints) {   // statut des Blueprints dans la bibliothèque ∞
  const status = libraryStatus(leagues);
  xr.alpha.infinity.blueprints = xr.alpha.infinity.blueprints.map((b) => (status[b.id] ? { ...b, status: status[b.id] } : b));
}

// IA (SPEC §4) : réveillée seulement sur événement ; l'exécution passe par le moteur de risque puis le simulateur
let p = t.portfolio, point = t.point;
const trades = [...t.trades], votesLog = [];
// Project Chimera : régime spectral (PCA glissante), inefficiences Polymarket ↔ Hyperliquid, poids bayésiens des votants par
// régime. Jamais bloquant ; publié dans cross_venue_signals.json. Les inefficiences les plus sûres (LONG Oui / Non, 2 au plus)
// rejoignent le dossier comme candidats Polymarket, soumis au même vote et au même moteur de risque.
let chimera = null, spectral = null, bayesMult = null, cvScan = null, orpheus = null;
try {
  spectral = spectralRegime(live.series);
  // jeton Non des marchés à seuil connus seulement par pm_history : relevé des baleines, puis CLOB (gardé dans pm_markets.json)
  try {
    const noNo = thresholdMarkets({ pmCatalog, pmHistory: pmHist, pmMarkets: pmi.cache, now }).filter((m) => !m.no?.token || !m.yes?.token).map((m) => m.cid);
    const tk = await resolvePmTokens(noNo, pmi.cache, { known: pmTokensFromSnapshot(snap, pmHist), fetchTokens: noNet ? null : async (cid) => (await fetchResolution(cid)).tokens, now });
    pmi.cache = tk.cache;
    problems.push(...tk.errors.slice(0, 5).map((e) => `chimera · jetons : ${e}`));
  } catch (e) { problems.push(`chimera · jetons : ${e.message || e}`); }
  cvScan = crossVenueScan({ pmCatalog, pmHistory: pmHist, pmMarkets: pmi.cache, series: live.series, markets: extra.markets, now });
  const table = bayesTable(labelTrades(shadow, live.series));
  bayesMult = spectral?.regime ? multipliersFor(table, spectral.regime) : null;
  const xvCands = crossVenueCandidates(cvScan, { portfolio: t.portfolio, taken: dossier.candidates });
  if (xvCands.length) { dossier.candidates = [...dossier.candidates, ...xvCands]; dossier.wakeLLM = true; }
  chimera = { ...cvScan, spectral, bayes: { regime: spectral?.regime ?? null, active: bayesMult, table }, injected: xvCands.map((c) => c.id) };
  // aire de Lévy : flux du carnet L2 (ecology_state.json) → prix, en plus de PM ↔ HL et de la matrice des majeurs (cvScan.levy)
  try { chimera.levy = { ...(cvScan.levy || {}), books: levyBookFlows(ecoState, live.series, { keyOf: keyOfCoin }) }; } catch (e) { problems.push(`chimera · Lévy : ${e.message || e}`); }
  try { chimera.micro = microPanel(ecoState, ecoBooks, { now, keyOf: keyOfCoin }); } catch (e) { problems.push(`chimera · micro-prix : ${e.message || e}`); }
  // Project Orpheus : bugs de convexité / monotonie inter-strikes Polymarket et hypnose lexicale de la foule X (posts déjà
  // collectés) ; la résonance acoustique des carnets est ajoutée plus bas, une fois les carnets des candidats chargés
  orpheus = { at: new Date(now).toISOString(), convexity: findPolymarketConvexityBugs(cvScan), hypnosis: measureCrowdHypnosis(Object.values(xr.cache?.posts || {}).filter((x) => x.src === "x"), { now }), acoustic: {} };
} catch (e) { problems.push(`chimera : ${e.message || e}`); }
// SONAR v2 : audit des échelles de barrières Polymarket (paires dominées nettes de spread, enveloppe de Kou-Wang) et pente β̂
// des barrières basses BTC / ETH (OU-Kalman irrégulier, NIS à double confirmation). Publié dans sonar.json pour le Cockpit
// (calque « Tension de queue ») et Ligues & Labo (audit d'échelles). Lecture seule : aucun candidat, aucun ordre. Jamais bloquant.
let sonar = null;
try { sonar = sonarScan({ pmHistory: pmHist, pmMarkets: pmi.cache, series: live.series, now }); } catch (e) { problems.push(`sonar : ${e.message || e}`); }
// frontière de capacité (perps crypto hors top 5 assez profonds pour un ticket de 1 000 €) : carnets des seuls candidats
// journal horaire OI / funding / impact (top 60) : étape autonome, indépendante du livre principal ; sans marchés
// (--no-net ou panne de l'API), le journal est relu et réécrit tel quel
let microTape = null;
try { microTape = updateMicroTape(await store.readJson(FILES.microTape).catch(() => null), extra.markets, now); } catch (e) { problems.push(`journal micro : ${e.message || e}`); }
let capacity = null;
try {
  let capBooks = { ...extra.hlBooks, ...ecoBooks };
  if (!noNet) { const cb = await collectBooks(capacityCandidates(extra.markets), fetchL2Book, { have: capBooks }); capBooks = { ...capBooks, ...cb.books }; if (cb.errors.length) problems.push(`capacité · carnets : ${cb.errors.slice(0, 3).join(" ; ")}`); }
  capacity = capacityScan({ markets: extra.markets, series: live.series, books: capBooks, tape: microTape, now });
} catch (e) { problems.push(`capacité : ${e.message || e}`); }
// contexte de marché des candidats Hyperliquid (tendance 24 h / 7 j, position dans le range 7 j, déséquilibre du carnet) :
// ajouté à leurs métriques avant le vote (market_context.mjs). Jamais bloquant.
try {
  const ctxCoins = [...new Set(dossier.candidates.filter((c) => c.venue === "hl" && c.type !== "pair" && c.coin).map((c) => c.coin))].slice(0, 8);
  const books = {};
  if (!noNet) for (const coin of ctxCoins) { try { books[coin] = await fetchL2Book(coin); } catch { /* carnet indisponible : champ absent */ } }
  dossier.candidates = withMarketContext(dossier.candidates, live.series, { books, now, crossVenue: cvScan });
  // Dionysos : profondeur des carnets des candidats versée à l'écologie, horloge thermodynamique et Hurst par actif ;
  // hurst, temp et trap_score ajoutés aux métriques des candidats Hyperliquid
  try {
    if (!noNet && Object.keys(books).length) ecoState = updateEcology(ecoState, { markets: extra.markets, books, coins: Object.keys(books), now });
    eco = ecologyMap(ecoState, { markets: extra.markets, books: { ...ecoBooks, ...books }, liqWallOf });
    const oiHist = Object.fromEntries(Object.entries(ecoState?.coins || {}).map(([c, pts]) => [keyOfCoin(c), pts.map((x) => [x[0], x[1]])]));
    const thKeys = [...new Set(["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "NVDA", "SOXL", "BRENTOIL", ...ctxCoins.map(keyOfCoin)])];
    thermo = thermoMap(live.series, { keys: thKeys, oiHist, pmJumps: pmJumpSeries(cvScan, pmHist) });
    if (orpheus) orpheus.acoustic = acousticMap({ books, ecology: ecoState });
    dossier.candidates = dossier.candidates.map((c) => { if (c.venue !== "hl" || c.type === "pair" || !c.coin) return c;
      const th = thermo[keyOfCoin(c.coin)], tr = eco[c.coin];
      const add = Object.fromEntries(Object.entries({ hurst: th?.hurst, temp: th?.T, trap_score: tr && (tr.dynamic || Math.abs(tr.trap_score) >= 0.2) ? tr.trap_score : null }).filter(([, v]) => v != null));
      return Object.keys(add).length ? { ...c, metrics: { ...c.metrics, ...add } } : c; });
  } catch (e) { problems.push(`dionysos : ${e.message || e}`); }
} catch (e) { problems.push(`contexte de marché : ${e.message || e}`); }
// Project Zephyr : marchés Polymarket de température maximale quotidienne, ensemble Open-Meteo (ECMWF / GFS / ICON),
// deux stratégies algorithmiques et leurs carnets 10 000 $ / 1 000 $ (ligue Zephyr parallèle). Aucun appel LLM, aucun
// effet sur le carnet principal. Jamais bloquant ; publié dans zephyr.json (onglet Zephyr).
let zephyr = null, zephyrPub = null, zephyrSummary = null;
try {
  zephyr = (await store.readJson(FILES.zephyrState).catch(() => null)) ?? null;
  const wev = noNet ? { events: [], errors: [] } : await fetchWeatherEvents();
  problems.push(...wev.errors);
  const wGroups = detectWeatherMarkets({ events: wev.events, catalog: pmCatalog, now });
  const fc = noNet || !wGroups.length ? null : await collectForecasts(wGroups, { cache: zephyr?.cache ?? {}, now });
  if (fc) problems.push(...fc.errors.slice(0, 5));
  const z = await runZephyrCycle(zephyr, { groups: wGroups, forecasts: fc, deps: { fetchBook, fetchResolution }, now, noNet });
  zephyr = z.state; zephyrPub = z.pub;
  problems.push(...z.problems.slice(0, 5));
  zephyrSummary = { events: wev.events.length, groups: wGroups.length, signals: z.pub.signals.length, opened: z.opened,
    league: z.state.entries.map((e) => `${e.id} ${e.division}${e.outReason ? " (" + e.outReason + ")" : ""} · ${e.books.paper.trades.length} trade(s), ${e.books.paper.positions.length} ouverte(s)`) };
} catch (e) { problems.push(`zephyr : ${e.message || e}`); }
const wake = wakeReasons({ dossier, portfolio: p, markets: extra.markets, now });
const ai = { wake, mode: !mainBook ? "retiré" : noNet || noLlm ? "désactivé" : wake.length ? null : "en veille", decisions: [], refused: [], models: [] };
if (!ai.mode) {
  const router = llmRouter;
  if (!router.available().length) { ai.mode = "secours"; problems.push("aucune clé LLM (DEEPSEEK_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY) : agent de secours, aucune ouverture"); }
  else {
    // rendements 4 h / 24 h par sous-jacent (verrou anti-contre-tendance en krach), sous la clé de série et sous la clé Hyperliquid
    const moves = underlyingMoves(live.series);
    for (const [coin, T] of Object.entries(TICKER_OF)) if (moves[T]) moves[coin] ??= moves[T];
    const d = await decide({ router, dossier, portfolio: p, markets: extra.markets, now, xContext, ranking, regime: regimeContext(regime), spectral: spectralContext(spectral), bayes: bayesMult, moves });
    ranking = recordCycle({ ...ranking, health: updateHealth(ranking.health, router.log, now) }, d.weights ?? {}, router.log);
    if (xr.alpha && d.mode !== "fallback") xr.alpha.epsilon.router = { injected: d.xInjected.length > 0, at: new Date(now).toISOString(), tickers: d.xInjected };
    const exits = {};   // dernière fermeture complète par actif ou marché (délai de ré-entrée)
    // une clôture par signal opposé (mode One-Way) ne bloque pas l'ouverture dans le nouveau sens au cycle suivant
    for (const x of [...pastTrades, ...t.trades]) if ((x.type === "close" || x.type === "settle") && x.reason !== "signal inverse") exits[exitKey(x)] = x.at;
    // meta-ensemble : les champions de D3 pèsent 35 % de la conviction des ouvertures sur les actifs qu'ils couvrent
    const mix = mixDecisions(d.decisions, dossier, champions, metaWeights(champions, p, metaCfg), { tickerOf: (c) => TICKER_OF[c] ?? c, cfg: metaCfg });
    leagues.meta = { ...leagues.meta, ...metaWeights(champions, p, metaCfg), mixed: mix.mixed, vetoed: mix.vetoed };
    // régime de stress : taille × 0,5 et conviction minimale 70 pour toute nouvelle ouverture (risk.mjs)
    // régime spectral : ROTATION à divergence tech positive → pas de SHORT sur actions / indices ; SYSTEMIC_HERDING → taille
    // × 0,65 et au plus 2 positions du panier corrélé dans le même sens (withSpectral, cumulé au régime macro)
    const sv = spectralVeto(mix.decisions, dossier, spectral);
    // Dionysos : phase de Hurst (marche aléatoire : conviction + 8 ; balistique : pas de contre-tendance), piège
    // Lotka-Volterra (veto dans le sens du troupeau piégé, conviction + 10 × |trap| à contre-troupeau), puis Saboteur
    // Red-Team déterministe (5 attaques : 2 ou plus → veto, 1 critique → taille ÷ 2). Aucun appel LLM.
    const riskCfg = withSpectral(withRegime(CONFIG, regime), spectral);
    const tv = thermoVeto(sv.decisions, dossier, thermo, { minConviction: riskCfg.regime?.minConviction ?? CONFIG.ai.minConviction, keyOf: keyOfCoin });
    const pv = predatorVeto(tv.decisions, dossier, eco);
    const rt = redTeam(pv.decisions, dossier, { thermo, eco, spectral, portfolio: p, keyOf: keyOfCoin, pmBooks: extra.pmBooks, hypnosis: orpheus?.hypnosis });
    if (ecoState) ecoState = { ...ecoState, redTeam: logRedTeam(ecoState.redTeam, rt, now) };
    const ex = await executeDecisions(p, rt.decisions, dossier, { markets: extra.markets, deps: { fetchL2Book, fetchBook }, now, exits }, riskCfg);
    ex.refused.push(...mix.vetoed, ...sv.vetoed, ...tv.vetoed, ...pv.vetoed, ...rt.vetoed);
    if (pv.amplified.length || rt.halved.length) votesLog.push(...pv.amplified.map((a) => ({ at: new Date(now).toISOString(), type: "dionysos", candidate_id: a.id, amplified: a })),
      ...rt.halved.map((x) => ({ at: new Date(now).toISOString(), type: "dionysos", candidate_id: x.id, halved: x.reason })));
    if (mix.mixed.length) votesLog.push(...mix.mixed.map((m) => ({ at: new Date(now).toISOString(), type: "meta", candidate_id: m.id, ...m })));
    p = ex.portfolio; trades.push(...ex.trades); votesLog.push(...d.votes, ...d.records);
    shadow = addShadows(shadow, d.votes, dossier, now).book;
    if (d.mode !== "fallback") p = { ...p, borderSeen: markSeen(borderSeen, border.candidates.map((c) => c.proposalId)) };   // une proposition n'est votée qu'une fois
    Object.assign(ai, { mode: d.mode, decisions: d.decisions.map((x) => `${x.action} ${x.id} (${x.via})`), refused: ex.refused, models: router.log, shadowErrors: d.shadowErrors ?? [], weights: d.weights });
    problems.push(...d.errors);
    if (d.mode !== "fallback" && wake.includes("revue quotidienne")) p = { ...p, lastReviewDay: new Date(now).toISOString().slice(0, 10) };
    if (ex.trades.length) { const m = markToMarket(p, { markets: extra.markets, pmBooks: extra.pmBooks }, now); p = m.portfolio; point = { ...m.point, mode: p.mode }; }
  }
}
// Flux ∞ : compilation des Blueprints en attente, après le vote (deepseek-flash d'abord, puis Groq, puis openrouter/free).
// Les nouveaux Blueprints entrent en Division 1 au cycle suivant. Jamais bloquant.
if (!noNet && !noLlm && xr.alpha && xr.cache) {
  try { const cr = await compileLibrary(xr.alpha, xr.cache, blueprintExtractor({ catalog }), { now, scorer: builderScorer({ catalog }) }); xr.alpha = cr.alpha; xr.cache = cr.cache; }
  catch (e) { problems.push(`X : compilation des Blueprints : ${e.message || e}`); }
}
// y compris les positions ouvertes avant cette mise à jour ; cote du signal à l'entrée (candidat du cycle, sinon historique) et maintenant
const entryOdds = (x) => dossier.candidates.find((c) => c.id === x.candidateId)?.metrics?.pm_price ?? null;
const odds = (x) => withSignalOdds(annotatePm(x, pmi.cache), { history, pmPrices, entry: x.openedAt === new Date(now).toISOString() || x.at === new Date(now).toISOString() ? entryOdds(x) : null });
p = { ...p, positions: p.positions.map(odds) };
trades.splice(0, trades.length, ...trades.map(odds).map(withExplain));   // phrase « Avis / Raison » des sorties automatiques
votesLog.splice(0, votesLog.length, ...votesLog.map((x) => annotatePm(x, pmi.cache)));
const next = { ...p, lastTick: utcNow(), ticks: (portfolio.ticks || 0) + 1 };
point = { ...point, bench: { BTC: extra.markets.BTC?.mark ?? null, GOLD: extra.markets["xyz:GOLD"]?.mark ?? null } };   // références passives (SPEC §7)

// métriques sur tout l'historique (SPEC §7)
const metrics = mainBook ? summarize({ points: [...(await store.readJsonl(FILES.equity)), point], trades: [...pastTrades, ...trades],
  shadow: modelStats(shadow, extra.markets), startCapital: next.startCapital }) : null;
// régime macro publié (metrics.json pour Paper trading, x_alpha.json pour X Alpha / 3-League Arena)
const regimePub = regime ? { at: regime.at, regime: regime.regime, label: regime.label, source: regime.source, confidence: regime.confidence, hard: regime.hard, reasons: regime.reasons,
  llm: regime.llm, calendar: regime.calendar, policy: regime.policy, risk: regime.risk, metrics: regime.metrics, eps: regime.eps } : null;
if (metrics) metrics.regime = regimePub;
if (xr.alpha) xr.alpha.regime = regimePub;

// Dionysos publié dans cross_venue_signals.json (onglet Chimera) : horloge thermodynamique, pièges, journal Red-Team
const dionysosPub = { at: new Date(now).toISOString(), thermo, traps: Object.fromEntries(Object.entries(eco).filter(([, x]) => x.crowd)),
  redTeam: { total: ecoState?.redTeam?.total ?? 0, vetoes: ecoState?.redTeam?.vetoes ?? 0, halved: ecoState?.redTeam?.halved ?? 0, recent: (ecoState?.redTeam?.log || []).slice(-20) },
  ecologyPoints: Object.fromEntries(Object.entries(ecoState?.coins || {}).map(([c, pts]) => [c, pts.length])) };
const summary = {
  at: next.lastTick, dryRun: dry,
  snapshot: { ageMin: snap.ageMin == null ? null : Math.round(snap.ageMin), fresh: snap.fresh, hl: snap.hl.length, pm: snap.pm.length, events: snap.events.length },
  portfolio: { equity: point.equity, cash: point.cash, drawdown: point.drawdown, positions: next.positions.length, mode: next.mode },
  trades: trades.map((x) => `${x.type} ${x.id || ""} ${x.coin || x.title || x.token || x.to || ""} ${x.reason || ""} pnl=${x.pnl == null ? "-" : x.pnl.toFixed(2)}`),
  funding: t.funding.length,
  candidates: { kept: sel.candidates.map((c) => `${c.id} score=${c.score}`), pmMoves: pmMoves.candidates.map((c) => `${c.id} p=${c.metrics.price} score=${c.score}`), wakeLLM: dossier.wakeLLM, rejected: dossier.rejected.length },
  ai,
  regime: regime ? { regime: regime.regime, source: regime.source, reasons: regime.reasons, next: regime.calendar.next, cut: regime.policy.cut, risk: regime.risk } : null,
  openrouter: { voter: orModels.map((m) => m.id), routing: orRouting },
  orpheus: orpheus ? { convexityBugs: orpheus.convexity.length, hypnosis: Object.entries(orpheus.hypnosis).filter(([, x]) => x.state === "CROWD_HYPNOSIS").map(([k]) => k),
    mechanical: Object.entries(orpheus.acoustic).filter(([, x]) => x.mechanical).map(([k]) => k) } : null,
  dionysos: { thermo: Object.fromEntries(Object.entries(thermo).map(([k, x]) => [k, `${x.temperature} H=${x.hurst} ${x.phase}`])),
    traps: Object.entries(eco).filter(([, x]) => Math.abs(x.trap_score) >= 0.2).map(([c, x]) => `${c} ${x.trap_score}${x.dynamic ? "" : " (statique)"}`),
    redTeam: dionysosPub.redTeam.total ? `${dionysosPub.redTeam.vetoes} veto(s), ${dionysosPub.redTeam.halved} taille(s) ÷ 2 sur ${dionysosPub.redTeam.total}` : "aucun ordre examiné" },
  zephyr: zephyrSummary,
  capacity: capacity ? { frontier: capacity.frontier.length, rejected: capacity.rejected.count } : null,
  sonar: sonar ? { ...sonar.stats, shifts: Object.fromEntries(Object.entries(sonar.beta).map(([k, b]) => [k, b.shifts.length])) } : null,
  chimera: chimera ? { spectral: spectral?.regime ?? null, absorption: spectral?.absorption ?? null, blockTechShorts: !!spectral?.blockTechShorts, ...chimera.stats,
    top: chimera.top.map((a) => `${a.side} ${a.q.slice(0, 50)} ΔP=${a.dP} z=${a.z}`), injected: chimera.injected, bayes: bayesMult,
    levy: { pairs: (chimera.levy?.assets?.pairs || []).slice(0, 3).map((x) => `${x.leader} → ${x.follower} ${x.score}`), books: Object.entries(chimera.levy?.books || {}).filter(([, x]) => x.leader).map(([c, x]) => `${c} ${x.leader} ${x.score}`) } } : null,
  ranking: { active: ranking.active.length, target: ranking.target, cycle: ranking.applied ?? null, silent: ranking.models.filter((m) => m.cycleError).map((m) => `${m.model} : ${m.cycleError.code}`) },
  mainBook: mainBook ? "actif (--main-book)" : `retiré le ${CONFIG.mainBook.retiredAt}`,
  metrics: metrics ? { sharpe: metrics.performance.sharpe, maxDrawdown: metrics.performance.maxDrawdown, closedTrades: metrics.trades.closed, shadowOpen: shadow.open.length, shadowClosed: sh.closed.length } : null,
  leagues: { d1q: leagues.entries.filter((e) => e.division === "D1Q").length, d2: leagues.entries.filter((e) => e.division === "D2").length,
    d3: leagues.entries.filter((e) => e.division === "D3").length, out: leagues.entries.filter((e) => e.division === "OUT").length, ledger: ledger?.strategies?.length ?? null, llmWeight: leagues.meta?.llm ?? null, log: leagues.log.slice(0, 5).map((l) => l.msg) },
  x: xr.alpha ? { enabled: withX, status: xr.alpha.status, notes: xr.alpha.notes, collectedAt: xr.alpha.collectedAt, epsilon: Object.keys(xContext || {}), blueprints: xr.alpha.infinity?.blueprints?.length ?? 0, stats: xr.alpha.stats } : "désactivé",
  research: {
    ssrn: xr.alpha?.ssrn ? { status: xr.alpha.ssrn.status, records: xr.alpha.ssrn.recordCount ?? xr.alpha.ssrn.records.length, received: xr.alpha.ssrn.uniqueFetched, topics: xr.alpha.ssrn.topics } : null,
    d2Match: d2ArenaPublic ? { status: d2ArenaPublic.status, available: d2ArenaPublic.available, accounts: d2ArenaPublic.accounts.length } : null,
  },
  whales: { tracked: Object.keys(scores.whales).length, newOutcomes: sc.applied.length, skipped: sc.skipped.length, warmupEndsAt: scores.warmupEndsAt },
  enrich: noNet ? "désactivé" : { markets: Object.keys(extra.markets).length, hlBooks: Object.keys(extra.hlBooks).length, pmBooks: Object.keys(extra.pmBooks).length, resolutions: Object.keys(extra.resolutions).length, pmTitles: Object.keys(pmi.cache).length, gammaCalls: pmi.calls },
  problems,
};
console.log(JSON.stringify(summary, null, 1));

if (!dry) {
  // fichiers du livre principal : écrits seulement s'il est actif (retiré : historiques gardés, jamais réécrits)
  if (mainBook) {
    await store.appendJsonl(FILES.trades, trades);
    await store.appendJsonl(FILES.equity, point);
    await store.appendJsonl(FILES.votes, votesLog);
    await store.writeJson(FILES.shadow, shadow);
    await store.writeJson(FILES.metrics, metrics);
    await store.writeJson(FILES.llmRanking, ranking);
    if (orCache) await store.writeJson(FILES.openrouterModels, orCache);
  }
  await store.writeJson(FILES.whaleScores, scores);
  await store.writeJson(FILES.history, history);
  await store.writeJson(FILES.pmHistory, pmHist);
  if (pmCatalog) await store.writeJson(FILES.pmCatalog, pmCatalog);
  await store.writeJson(FILES.candidates, dossier);
  await store.writeJson(FILES.pmMarkets, pmi.cache);
  await store.writeJson(FILES.leagues, leagues);
  if (shadowOpt) await store.writeJson(FILES.shadowOpt, shadowOpt);
  if (d2Arena) try {
    const w = await witnessSeries(d2Arena, live?.series, (T, days) => fetchOhlc(COIN[T] ?? T, "1h", days), now);   // jamais bloquant
    for (const p of w.problems) console.warn(p);
    await saveCohort(store, FILES, d2Arena, d2ArenaPublic, now, w.series);
  } catch (e) { console.warn("Match D2 : sauvegarde incomplète", e.message || e); }
  await store.writeJson(FILES.leagueMarket, live);
  if (ledger) await store.writeJson(FILES.ledger, ledger);
  await store.writeJson(FILES.regimeCache, regimeCache);
  if (sonar) await store.writeJson(FILES.sonar, sonar);
  if (capacity) await store.writeJson(FILES.capacity, capacity);
  if (microTape) await store.writeJson(FILES.microTape, microTape, { compact: true });
  if (pmBookTape) await store.writeJson(FILES.pmBookTape, pmBookTape, { compact: true });
  if (chimera) await store.writeJson(FILES.crossVenue, { ...chimera, dionysos: dionysosPub, ...(orpheus ? { orpheus } : {}) });
  if (ecoState) await store.writeJson(FILES.ecology, ecoState);
  if (zephyr) await store.writeJson(FILES.zephyrState, zephyr);
  if (zephyrPub) await store.writeJson(FILES.zephyr, zephyrPub);
  if (xr.alpha) {
    if (xr.alpha.epsilon && !xr.alpha.epsilon.router.at && prevX?.epsilon?.router?.at) xr.alpha.epsilon.router = prevX.epsilon.router;   // dernier réveil connu
    await store.writeJson(FILES.xAlpha, xr.alpha);
  }
  if (xr.cache) await store.writeJson(FILES.xCache, xr.cache);
  if (mainBook) await store.savePortfolio(next);
}
