// Entonnoir évolutionnaire à 3 divisions, alimenté par le Flux ∞ (Blueprints X et arXiv, x_alpha.json).
//   D1 L1_SYNTHETIC_LAB : chaque nouveau Blueprint passe le benchmark synthétique (synthetic_market.mjs). Promotion vers D2
//      (calibrage v2, 28/11/2026 : 1 qualifiée sur 13 avec l'ancienne barre PF 1,25 / DD 12 % / survie 80 % / 25 trades) :
//      profitFactor ≥ 1,15, maxDrawdown ≤ 18 %, stressSurvivalRate ≥ 66 % (4 scénarios sur 5), au moins 12 trades simulés ;
//      sinon éliminé. Le risque réel reste borné en D2 (15 % par position, 60 % au total). Les éliminées de D1 sous
//      l'ancienne barre sont rejugées une fois sur leurs statistiques figées (recalibrateD1), sans nouveau benchmark.
//      Mutation (Gen-2) : une fois par 24 h, deepseek-flash (puis le reste du socle) fusionne les 2 meilleurs survivants en un Blueprint hybride,
//      qui repasse par D1.
//   D2 L2_LIVE_SHADOW (6 places) : paramètres gelés, 10 000 $ virtuels, trades simulés à chaque cycle sur les vrais prix
//      horaires de 0xHarpoon (frais et glissement compris), hors échantillon. Promotion vers D3 : gain net par trade certifié
//      à tout instant (lib/paper/verdict.mjs) sur au moins 30 trades couverts, corrélation des rendements < 0,60 avec chaque
//      champion de D3. Relégation (éliminé) :
//      observation de 45 trades clos ou 7 jours avant tout jugement de performance (PF < 1,0) ; avant, seul un drawdown
//      > 16 % élimine. Stratégie muette (0 trade après 24 h) : diagnostic et seuil d'entrée recalibré sur les scores
//      réellement observés (2 fois au plus, à 24 h d'écart) ; toujours muette après 7 jours et 2 recalibrages : éliminée.
//   D3 D3_MAIN_ENSEMBLE (3 places) : champions dont le signal est mêlé au vote des LLM (router.mjs, metaWeights).
//      Retour en D2 : perte nette certifiée, ou coupe-circuit de drawdown individuel > 8 % depuis l'entrée en D3. Une
//      nouvelle montée exige de nouveau un gain certifié, et pas avant 72 h.
//   Univers élargi (universe.mjs) : une stratégie vise tout Hyperliquid et tout Polymarket (groupes ALL_HL, HL_CRYPTO,
//      HL_TRADFI, ALL_PM ou liste ciblée). En D2/D3, l'univers est résolu à chaque cycle sur le catalogue (e.assets) et les
//      prix horaires de chaque actif retenu sont tenus dans league_market.json (amorçage par les bougies 1 h d'Hyperliquid,
//      cotes de market_history.json pour Polymarket). Les stratégies d'avant l'élargissement reçoivent le groupe de leur
//      classe (migrateUniverses).
//   Statistiques D1 (d1Stats) : figées à l'évaluation au labo, gardées après la promotion en D2 puis D3.
//   Carnet permanent (strategy_ledger.json, updateLedger) : une fiche par stratégie testée, jamais purgée, même quand
//      l'état des ligues ne garde plus que les 60 éliminées les plus récentes.
//   Régime macro (regime_agent.mjs) : chaque stratégie a une famille (inferFamily). En D2/D3, une famille coupée par le
//      régime n'ouvre plus de position (les sorties continuent) ; dans le meta-ensemble, le poids d'un champion D3 est
//      multiplié par familyWeight (0 coupé, 0,5 atténué, 1,25 favorisé) et ses signaux à contre-régime sont écartés.
import { causalQuotes, signalPoints, quoteState } from "./quotes.mjs";
import { microPrice } from "../math/microstructure.mjs";
import { TICKERS, validateBlueprint, coerceBlueprint, blueprintPrompt, inferFamily, FAMILY_V } from "./blueprint.mjs";
import { entryGate, familyWeight, trendDirAt } from "./regime_agent.mjs";
import { resolveUniverse, widenUniverse, UNIVERSE_V, isPmKey, assetLabel, catalogPrompt, pmBet } from "./universe.mjs";
import { runSyntheticBenchmark, runProtocol35 } from "./synthetic_market.mjs";
import { pocketVerdict, VERDICT_CFG } from "./verdict.mjs";
import { newBook, stepBook, bookMetrics, quantStats, tradeMetrics, scoreAt, returnCorrelation, SIM, enforceCaps, scoreProfile, checkStops, isPmSeries } from "./blueprint_eval.mjs";
import { PM_PROFILE, isPolymarket, isPmStrategy, pmStopTp, pmComplement, themeOf } from "./risk.mjs";
import { LLMRouter, DEFAULT_PROVIDERS, TASK_PREFER } from "./router.mjs";
import { spectralRegime } from "./spectral_regime.mjs";

const H = 3600e3;
export const LEAGUE = Object.freeze({
  // maxPerDay : nouveaux candidats Gen-1 admis au labo par 24 h glissantes (D1 tourne en simulation locale, sans appel LLM)
  // calibrationNotes[v] : note de ligue écrite une fois au passage à la version v (en plus d'un éventuel rejugement) ;
  // pmCostV : version du coût d'exécution Polymarket (v3 : spread) notée dans chaque évaluation D1 (d1.costV) — une
  // stratégie qui touche Polymarket n'est jamais requalifiée sur des statistiques mesurées sous un coût plus ancien
  d1: { minPF: 1.15, maxDD: 0.18, minSurvival: 0.66, minTrades: 12, maxPerDay: 15, calibrationV: 3, pmCostV: 3,
    calibrationNotes: { 3: "modèle de coût Polymarket v3 : un demi-spread payé à l'entrée et à la sortie (écart L2 observé du carnet CLOB ou du catalogue, sinon estimateur de Roll sur 48 variations horaires de cote, au moins un tick) à la place des 3 points de base relatifs et des frais Hyperliquid ; ouverture refusée au-delà de 4 points de spread (contrat mince, compté dans thin), sorties jamais bloquées. Livres D2/D3 conservés : seuls les trades à venir paient le nouveau coût ; verdicts D1 Polymarket antérieurs inchangés, les nouveaux candidats sont jugés au nouveau coût. Stratégies Hyperliquid identiques au bit près." } },
  // maxPerFamily : stratégies d'une même famille en D2 au plus (diversification sur 6 places) ; les familles absentes
  // de D2 passent en premier
  d2: { slots: 6, maxPerFamily: 3, capital: 10_000, promote: { minTrades: VERDICT_CFG.minTrades, maxCorr: 0.6 },   // montée : verdict.promotable (lib/paper/verdict.mjs)
    // maxDDpm : coupe-circuit des stratégies purement Polymarket (variance binaire des événements), risk.PM_PROFILE
    relegate: { graceTrades: 45, graceDays: 7, minPF: 1.0, maxDD: 0.16, maxDDpm: PM_PROFILE.relegateMaxDD,
      // faux départ : pendant l'observation, PF < 0,8 après au moins 20 trades clos ET gain net moyen négatif après coûts
      // (verdict.meanNetBp) → place rendue tout de suite au lieu d'attendre 45 trades ou 7 jours ; un ancien champion
      // rétrogradé de D3 garde l'observation complète
      falseStart: { minTrades: 20, maxPF: 0.8 } },
    // stratégie muette : recalibrage du seuil d'entrée sur le quantile 90 des |scores| des 24 dernières barres × 0,9
    silent: { afterH: 24, everyH: 24, max: 2, lastBars: 24, quantileMult: 0.9, minEntry: 0.05 } },
  // descente : perte nette certifiée (verdict.demote) ou drawdown depuis l'entrée en D3 > maxDD
  // sans délai, le coupe-circuit serait sans effet : le gain certifié d'avant la perte remonterait la stratégie au cycle suivant
  d3: { slots: 3, maxDD: 0.08, cooldownH: 72 },
  mutationEveryH: 24, outKeep: 60, liveKeep: 720, bootstrapBars: 200,
});
// ticker → actif Hyperliquid
export const COIN = Object.freeze({ BTC: "BTC", ETH: "ETH", SOL: "SOL", HYPE: "HYPE", ZEC: "ZEC", NVDA: "xyz:NVDA", SOXL: "xyz:SOXL", BRENTOIL: "xyz:BRENTOIL" });
export const TICKER_OF = Object.freeze(Object.fromEntries(Object.entries(COIN).map(([t, c]) => [c, t])));

// d2ResetV : version de la remise à zéro de D2 déjà appliquée (un état neuf n'a rien à remettre à zéro)
export const D2_RESET_V = 1;
export const emptyLeagues = () => ({ version: 1, updatedAt: null, lastMutationAt: null, entries: [], meta: null, log: [], d2ResetV: D2_RESET_V });
const iso = (t) => new Date(t).toISOString();
const CAPS_V = 4;   // v3 (30/11/2026) : profil Polymarket (stop 16 points, objectif aux bornes, pari ≤ 10 %) ; v4 : un pari par marché   // version des plafonds de taille des ligues (mise aux plafonds une fois par carnet)
// statistiques D1 figées (évaluation au labo synthétique), copiées une fois et jamais réécrites
const D1_KEYS = ["trades", "profitFactor", "winRate", "maxDrawdown", "sharpe", "psr", "stressSurvivalRate"];
const d1StatsOf = (d1) => (d1 ? { ...Object.fromEntries(D1_KEYS.map((k) => [k, d1[k] ?? null])), evaluatedAt: d1.at ?? null } : null);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);
const note = (st, t, msg) => { st.log.unshift({ at: iso(t), msg }); st.log = st.log.slice(0, 80); };
const inDiv = (st, d) => st.entries.filter((e) => e.division === d);

/* ---------------- Division 1 ---------------- */

export function d1Verdict(m, cfg = LEAGUE) {
  const c = cfg.d1, why = [];
  if (!(m.trades >= c.minTrades)) why.push(`${m.trades} trades < ${c.minTrades}`);
  if (!(m.profitFactor >= c.minPF)) why.push(`PF ${r3(m.profitFactor)} < ${c.minPF}`);
  if (!(m.maxDrawdown <= c.maxDD)) why.push(`DD ${(m.maxDrawdown * 100).toFixed(1)} % > ${c.maxDD * 100} %`);
  if (!(m.stressSurvivalRate >= c.minSurvival)) why.push(`survie au stress ${(m.stressSurvivalRate * 100).toFixed(0)} % < ${c.minSurvival * 100} %`);
  return { pass: !why.length, why };
}
// progression vers la promotion (0 à 1) : le critère le plus en retard
export function d1Progress(m, cfg = LEAGUE) {
  const c = cfg.d1;
  return r3(Math.min(1, (m.trades || 0) / c.minTrades, (m.profitFactor || 0) / c.minPF, m.maxDrawdown > 0 ? c.maxDD / m.maxDrawdown : 1, (m.stressSurvivalRate || 0) / c.minSurvival));
}

function evaluateD1(st, entry, now, bench, cfg) {
  const raw = bench({ ...entry.blueprint, family: entry.family ?? inferFamily(entry.blueprint) });   // la famille règle l'équilibrage stat-arb
  const m = { trades: raw.trades, profitFactor: r3(raw.profitFactor), winRate: r3(raw.winRate), maxDrawdown: r3(raw.maxDrawdown), sharpe: r3(raw.sharpe), psr: r3(raw.psr), stressSurvivalRate: r3(raw.stressSurvivalRate) };
  let v = d1Verdict(m, cfg);
  // protocole 35 graines exigé par l'entrée (Blueprints Chimera) : il conditionne la qualification en plus du verdict D1
  if (entry.protocol === "35" && v.pass) {
    const p = runProtocol35({ ...entry.blueprint, family: entry.family ?? inferFamily(entry.blueprint) });
    m.protocol35 = { pass: p.pass, oosPF: r3(p.oosPooled.profitFactor), oosTrades: p.oosPooled.trades, maxDrawdown: r3(p.maxDrawdown), survival: r3(p.survival),
      sets: Object.fromEntries(Object.entries(p.sets).map(([k, x]) => [k, { trades: x.trades, profitFactor: r3(x.profitFactor), maxDrawdown: r3(x.maxDrawdown), survival: r3(x.survival) }])) };
    if (!p.pass) v = { pass: false, why: p.why.map((w) => `protocole 35 graines : ${w}`) };
  }
  Object.assign(entry, { d1: { ...m, at: iso(now), costV: cfg.d1.pmCostV ?? 1, progress: d1Progress(m, cfg) }, division: v.pass ? "D1Q" : "OUT", outReason: v.pass ? null : `D1 : ${v.why.join(", ")}`, ...(v.pass ? {} : { outAt: iso(now) }) });
  entry.d1Stats ??= d1StatsOf(entry.d1);
  note(st, now, `${entry.name} (${entry.gen}) ${v.pass ? "qualifié en D1" : "éliminé en D1 : " + v.why.join(", ")}`);
  return entry;
}

// Remise à zéro unique (idempotente : st.d2ResetV) des stratégies présentes en D2, après la mise en place des garde-fous
// Polymarket (un pari par marché, pas de SHORT sur une issue, 25 % par sous-jacent) : positions ouvertes purgées sans
// trade, historique D2 vidé, capital et courbe à 10 000 $ (0 %), observation (45 trades / 7 jours) repartie de
// maintenant, recalibrages effacés. Le bilan précédent est gardé dans e.d2Resets. Les champions de D3 ne sont pas touchés.
export function resetD2(state, { now = Date.now(), cfg = LEAGUE, v = D2_RESET_V, reason = "garde-fous Polymarket (un pari par marché, pas de SHORT, 25 % par sous-jacent)" } = {}) {
  const st = structuredClone(state);
  if ((st.d2ResetV ?? 0) >= v) return st;
  st.d2ResetV = v;
  const done = [];
  for (const e of st.entries.filter((x) => x.division === "D2")) {
    const b = e.d2?.book;
    (e.d2Resets ??= []).push({ at: iso(now), reason, previous: e.d2?.metrics ?? null, openPositions: Object.keys(b?.positions || {}).length, trades: b?.trades?.length ?? 0, equity: b?.equity ?? null });
    e.d2 = { since: iso(now), book: newBook(cfg.d2.capital), metrics: null };
    delete e.recalib; delete e.diagnostic; delete e.lastSilentNote;
    done.push(e.name);
  }
  if (done.length) note(st, now, `remise à zéro de D2 (${reason}) : ${done.join(", ")} repartent de ${cfg.d2.capital} $, observation 45 trades / 7 jours à partir de maintenant`);
  return st;
}

// Repêchage (une fois, idempotent : st.rescueV) des stratégies éliminées de D2 avec moins de graceTrades trades clos sous
// l'ancienne règle (au-delà de 20 trades, PSR < 0,35) et dont le drawdown n'a pas dépassé maxDD : retour immédiat en D2,
// carnet neuf (compteur de grâce remis à zéro : 45 trades / 7 jours), bilan précédent gardé dans rescue. Une stratégie
// purgée de leagues.json est reconstruite depuis le carnet permanent (ledger : Blueprint, statistiques D1).
export const RESCUE_V = 1;
export function rescueRelegated(state, ledger = null, { now = Date.now(), cfg = LEAGUE } = {}) {
  const st = structuredClone(state || emptyLeagues());
  if ((st.rescueV ?? 0) >= RESCUE_V) return st;
  st.rescueV = RESCUE_V;
  const r = cfg.d2.relegate, ok = (m) => m && (m.trades ?? 0) < r.graceTrades && (m.maxDrawdown ?? 0) <= r.maxDD;
  const back = (e, prev, reason) => {
    Object.assign(e, { division: "D2", outAt: null, outReason: null, rescuedAt: iso(now), rescue: { at: iso(now), previous: prev, reason }, d2: { since: iso(now), book: newBook(cfg.d2.capital), metrics: null } });
    note(st, now, `${e.name} repêchée en D2 (éliminée après ${prev?.trades ?? "?"} trades sous l'ancienne règle : ${reason || "—"}) ; observation remise à zéro`);
  };
  for (const e of st.entries) if (e.division === "OUT" && e.d2 && /^D2 :/.test(e.outReason || "") && ok(e.d2.metrics)) back(e, e.d2.metrics, e.outReason);
  const known = new Set(st.entries.map((e) => e.id));
  for (const s of ledger?.strategies || []) {
    if (known.has(s.id) || s.status !== "D2_OUT" || !s.blueprint || !ok(s.d2Stats) || !validateBlueprint(s.blueprint).ok) continue;
    const e = { id: s.id, name: s.name, gen: s.generation || "Gen-1", family: s.family || inferFamily(s.blueprint), src: s.src || "x", author: s.author ?? null, url: s.url ?? null,
      blueprint: s.blueprint, parents: s.parents || [], createdAt: s.dates?.createdAt ?? iso(now), d1: s.d1Stats ? { ...s.d1Stats, at: s.d1Stats.evaluatedAt ?? null } : null, d1Stats: s.d1Stats ?? null, division: "OUT" };
    st.entries.push(e);
    back(e, s.d2Stats, s.exitReason);
  }
  return st;
}

// Barre D1 recalibrée : les éliminées de D1 (jamais passées en D2) sont rejugées une fois sur leurs statistiques figées.
// Jamais rejugées : une élimination par le protocole 35 graines (la barre D1 ne la concerne pas) ; une stratégie qui touche
// Polymarket dont les statistiques datent d'un coût d'exécution antérieur (cfg.d1.pmCostV) — elles surestiment son PF.
export function recalibrateD1(state, { now = Date.now(), cfg = LEAGUE } = {}) {
  const st = structuredClone(state), v = cfg.d1.calibrationV ?? 1;
  if ((st.d1CalibrationV ?? 1) >= v) return st;
  st.d1CalibrationV = v;
  if (cfg.d1.calibrationNotes?.[v] && st.entries.length) note(st, now, cfg.d1.calibrationNotes[v]);
  let n = 0;
  for (const e of st.entries) {
    if (e.division !== "OUT" || e.d2 || !e.d1) continue;
    if (e.d1.protocol35?.pass === false || /protocole 35/.test(e.outReason || "")) continue;
    if (e.blueprint?.universe?.some(isPolymarket) && (e.d1.costV ?? 1) < (cfg.d1.pmCostV ?? 1)) continue;
    const x = e.d1Stats ?? e.d1, verdict = d1Verdict(x, cfg);
    e.d1.progress = d1Progress(x, cfg);
    if (!verdict.pass) { e.outReason = `D1 : ${verdict.why.join(", ")}`; continue; }
    Object.assign(e, { division: "D1Q", outReason: null, outAt: null, requalifiedAt: iso(now) });
    n++;
  }
  if (n) note(st, now, `barre D1 recalibrée (v${v} : PF ≥ ${cfg.d1.minPF}, DD ≤ ${cfg.d1.maxDD * 100} %, survie ≥ ${Math.round(cfg.d1.minSurvival * 100)} %, ≥ ${cfg.d1.minTrades} trades) : ${n} éliminée(s) requalifiée(s)`);
  return st;
}

// Nouveaux Blueprints de la bibliothèque ∞ → benchmark D1, au plus cfg.d1.maxPerDay candidats Gen-1 par 24 h glissantes
// (les plus intéressants d'abord) ; les autres attendent dans la bibliothèque (st.d1Queue). Les hybrides Gen-2 ne comptent pas.
export function admitBlueprints(state, library = [], { now = Date.now(), bench = runSyntheticBenchmark, cfg = LEAGUE } = {}) {
  const st = recalibrateD1(state || emptyLeagues(), { now, cfg }), known = new Set(st.entries.map((e) => e.id));
  // quota réservé aux découvertes externes : les équipes internes Quant Vault (src « vault ») n'en consomment pas ;
  // parmi les externes, les idées X passent en premier, puis par intérêt
  const cap = cfg.d1.maxPerDay ?? Infinity, isVault = (x) => ["vault", "immune"].includes(x.source?.src ?? x.src), isX = (x) => (x.source?.src ?? x.src) === "x";
  let used = st.entries.filter((e) => e.gen === "Gen-1" && !isVault(e) && now - Date.parse(e.createdAt || 0) < 24 * H && now >= Date.parse(e.createdAt || 0)).length;
  const fresh = library.filter((item) => !known.has(item.id) && validateBlueprint(item.blueprint).ok)
    .sort((a, b) => isVault(b) - isVault(a) || isX(b) - isX(a) || (b.interest ?? 0) - (a.interest ?? 0));
  let waiting = 0, vault = 0, xAdmitted = 0;
  for (const item of fresh) {
    if (!isVault(item)) { if (used >= cap) { waiting++; continue; } used++; if (isX(item)) xAdmitted++; } else vault++;
    const s = item.source || {};
    st.entries.push(evaluateD1(st, { id: item.id, name: item.name || item.blueprint.name, gen: item.gen || "Gen-1", family: item.family || inferFamily(item.blueprint), src: s.src || "x", author: s.author || null,
      url: s.url || null, badge: s.badge || null, excerpt: s.excerpt || null, fingerprint: s.fingerprint || null, testability: item.testability ?? null,
      parents: item.parents || [], ...(item.protocol ? { protocol: item.protocol } : {}), blueprint: item.blueprint, createdAt: iso(now), division: "D1" }, now, bench, cfg));
  }
  st.d1Queue = { at: iso(now), admitted24h: used, cap: Number.isFinite(cap) ? cap : null, waiting, vault, x: xAdmitted };
  return st;
}

/* ---------------- mutation (Gen-2) ---------------- */

const rank = (e) => (e.d2?.metrics?.psr ?? 0) * 2 + (e.d1?.profitFactor ?? 0);
export const mutationPrompt = (catalog = null) => `You breed trading strategies. You receive two parent blueprints that survived a synthetic stress lab and their scores.
Write ONE hybrid blueprint that keeps the strongest blocks and weights of each parent (you may adjust weights, thresholds and exits).
${blueprintPrompt(catalogPrompt(catalog))}`;
export const MUTATION_PROMPT = mutationPrompt(null);

// mutator(parentA, parentB) → Promise<blueprint brut> ; deepseek-flash d'abord (tâche lourde, hors quota de Groq), puis
// deepseek-v4-pro, qwen3.8, gpt-oss-120b, openrouter/free.
export function defaultMutator({ env = process.env, fetch: f = globalThis.fetch, providers = DEFAULT_PROVIDERS, catalog = null } = {}) {
  const system = mutationPrompt(catalog);
  const router = new LLMRouter({ env, providers, fetch: f });
  if (!router.available().length) return null;
  return async (a, b) => {
    const msg = [{ role: "system", content: system }, { role: "user", content: JSON.stringify({ parents: [a, b].map((e) => ({ name: e.name, blueprint: e.blueprint, lab: e.d1, live: e.d2?.metrics ?? null })) }) }];
    const r = await router.collect(1, msg, (json) => { const v = validateBlueprint(coerceBlueprint(json)); return v.ok ? { ok: true, value: v.value } : { ok: false, error: v.errors.slice(0, 3).join(" ; ") }; }, { prefer: [...TASK_PREFER] });
    if (!r.results.length) throw new Error(r.errors.at(-1) || "aucun modèle");
    return { blueprint: r.results[0].value, model: r.results[0].model };
  };
}

// Parents d'une mutation Gen-2 : le meilleur survivant (rank), puis le meilleur d'une AUTRE famille s'il en existe un
// (sinon le suivant), pour casser la monoculture des hybrides. Une stratégie qui perd en D2 (PF < 1 après 20 trades
// clos) n'est jamais parent : ses défauts se transmettraient aux hybrides.
export function pickParents(entries) {
  const losing = (e) => (e.d2?.metrics?.trades ?? 0) >= 20 && (e.d2.metrics.profitFactor ?? 1) < 1;
  const pool = entries.filter((e) => ["D1Q", "D2", "D3"].includes(e.division) && !losing(e)).sort((a, b) => rank(b) - rank(a));
  if (pool.length < 2) return pool;
  const fam = (e) => e.family ?? inferFamily(e.blueprint);
  return [pool[0], pool.slice(1).find((e) => fam(e) !== fam(pool[0])) ?? pool[1]];
}

export async function maybeMutate(state, { now = Date.now(), mutator = null, bench = runSyntheticBenchmark, cfg = LEAGUE, force = false } = {}) {
  const st = structuredClone(state);
  if (!mutator) return st;
  if (!force && st.lastMutationAt && now - Date.parse(st.lastMutationAt) < cfg.mutationEveryH * H) return st;
  const parents = pickParents(st.entries);
  if (parents.length < 2) return st;
  st.lastMutationAt = iso(now);
  try {
    const out = await mutator(parents[0], parents[1]);
    const v = validateBlueprint(coerceBlueprint(out.blueprint ?? out));
    if (!v.ok) { note(st, now, `mutation rejetée : ${v.errors.slice(0, 2).join(", ")}`); return st; }
    const id = `gen2-${parents[0].id.slice(-6)}-${parents[1].id.slice(-6)}-${Math.floor(now / 1000).toString(36)}`;
    st.entries.push(evaluateD1(st, { id, name: v.value.name || `Hybride ${parents[0].name} × ${parents[1].name}`, gen: "Gen-2", family: inferFamily(v.value), src: "mutation", author: out.model || "gemma-4-26b-a4b-it",
      parents: parents.map((p) => p.id), parentSrc: [...new Set(parents.map((p) => p.src))], blueprint: v.value, createdAt: iso(now), division: "D1" }, now, bench, cfg));
  } catch (e) { note(st, now, `mutation impossible : ${String(e.message || e).slice(0, 120)}`); }
  return st;
}

/* ---------------- données live (Divisions 2 et 3) ---------------- */

// Prix horaires réels par ticker, gardés 30 jours : clôture = prix mark du cycle ; amorçage par les bougies 1 h d'Hyperliquid.
// live : { series: { TICKER: { t, c, h, l, funding, xVel, xBias, pm } } }
// assets : clés d'actifs hors des 8 tickers (symboles Hyperliquid, PM:<cid>|<issue>) utilisées par les stratégies actives ;
// candles[clé] : bougies 1 h d'amorçage ; une série non utilisée depuis 7 jours est effacée.
// minGapMin : écart minimal entre deux barres (30 min ; le tick rapide passe 55 pour garder des barres horaires).
// Séries Polymarket : kind « pm » (indicateurs en points de probabilité, blueprint_eval) ; reconstruites depuis
// l'historique (pm_history.json) tant qu'il est plus long que la série.
export function updateLiveMarket(live, { markets = {}, xTickers = {}, history = null, now = Date.now(), candles = {}, assets = [], cfg = LEAGUE, minGapMin = 30 } = {}) {
  const GAP = minGapMin * 60e3;
  const L = structuredClone(live || { series: {} });
  L.lastRef = { ...(L.lastRef || {}) };
  for (const T of TICKERS) {
    const coin = COIN[T], m = markets[coin];
    let s = L.series[T];
    const boot = candles[T];
    if ((!s || s.c.length < cfg.bootstrapBars) && boot?.length) {
      s = { t: [], c: [], h: [], l: [], funding: [], xVel: [], xBias: [], pm: [] };
      for (const k of boot) { s.t.push(k.t); s.c.push(k.c); s.h.push(k.h); s.l.push(k.l); s.funding.push(m?.funding ?? 0); s.xVel.push(1); s.xBias.push(0); s.pm.push(0); }
    }
    if (!(m?.mark > 0)) { if (s) L.series[T] = s; continue; }
    s ??= { t: [], c: [], h: [], l: [], funding: [], xVel: [], xBias: [], pm: [] };
    if (s.t.length && now - s.t.at(-1) < GAP) { L.series[T] = s; continue; }   // une barre par heure au plus
    const x = xTickers[T]?.active ? xTickers[T] : null;
    let pm = 0;   // plus fort mouvement de cote Polymarket (2 h), orienté dans le sens du sous-jacent
    for (const e of Object.values(history?.pm || {})) {
      if (e.coin !== coin) continue;
      const win = signalPoints(e.pts, now).filter(([t]) => t >= now - 2 * H);
      if (win.length >= 2) { const d = (win.at(-1)[1] - win[0][1]) * (e.view || 0); if (Math.abs(d) > Math.abs(pm)) pm = d; }
    }
    s.t.push(now); s.c.push(m.mark); s.h.push(m.mark); s.l.push(m.mark); s.funding.push(m.funding ?? 0);
    s.xVel.push(x?.mentionVelocityRatio ?? 1); s.xBias.push(x?.netNarrativeBias ?? 0); s.pm.push(Math.round(pm * 1e4) / 1e4);
    if (Array.isArray(s.imb)) { while (s.imb.length < s.c.length - 1) s.imb.push(null); s.imb.push(null); }
    if (Array.isArray(s.mps)) { while (s.mps.length < s.c.length - 1) s.mps.push(null); s.mps.push(null); }   // posé ensuite par setLiveImbalance
    for (const k of Object.keys(s)) if (s[k].length > cfg.liveKeep) s[k] = s[k].slice(-cfg.liveKeep);
    L.series[T] = s;
  }
  // actifs élargis : perps Hyperliquid hors des 8 tickers, et cotes Polymarket
  const blank = () => ({ t: [], c: [], h: [], l: [], funding: [], xVel: [], xBias: [], pm: [] });
  const push = (s, t, c, hi = c, lo = c, f = 0) => { s.t.push(t); s.c.push(c); s.h.push(hi); s.l.push(lo); s.funding.push(f); s.xVel.push(1); s.xBias.push(0); s.pm.push(0); };
  const trim = (s) => { for (const k of Object.keys(s)) if (Array.isArray(s[k]) && s[k].length > cfg.liveKeep) s[k] = s[k].slice(-cfg.liveKeep); return s; };
  for (const k of new Set(assets)) {
    if (TICKERS.includes(k)) continue;
    L.lastRef[k] = iso(now);
    if (isPmKey(k)) {
      const [, cid, outcome] = k.match(/^PM:(0x[0-9a-fA-F]+)\|(.+)$/) || [];
      const own = history?.pm?.[`${cid}|${outcome}`], comp = own?.pts?.length ? null : history?.pm?.[String(pmComplement(k) || "").replace(/^PM:/, "")];
      const e = own?.pts?.length ? own : comp?.pts?.length ? { ...comp, pts: causalQuotes(comp.pts, now).pts.map(([t, p]) => [t, Math.round((1 - p) * 1e6) / 1e6]) } : null;
      if (!e) continue;
      let s = L.series[k] ?? blank();
      const pts = causalQuotes(e.pts, now).pts;   // jamais une cote datée du futur : elle avancerait l'horloge de tous les carnets
      if (s.c.length < cfg.bootstrapBars && pts.length > s.c.length + 1) { s = blank(); }   // historique plus long : reconstruction
      for (const [t, p] of pts) if (!s.t.length || t - s.t.at(-1) >= 30 * 60e3) push(s, t, p);
      s.kind = "pm"; if (e.title) s.title = e.title; if (comp) s.mirrorOf = pmComplement(k);
      s = trim(s);
      // dernier relevé du marché à 0, à 1 ou ambigu : signalé ici, aucune barre inventée. Lu par la seule cohorte séparée.
      const q = quoteState(history, k, now);
      if (q?.halted) s.halt = { t: q.t, p: q.p }; else delete s.halt;
      // écart bid-ask observé (pm_history.spr, le même pour l'issue complémentaire) aligné sur les barres : dernière valeur
      // de moins de 2 h ; null sinon (blueprint_eval retombe sur l'estimateur de Roll)
      const spr = e.spr || [];
      if (spr.length) { let j = 0; s.spread = s.t.map((t) => { while (j < spr.length && spr[j][0] <= t) j++; const x = spr[j - 1]; return x && t - x[0] <= 2 * H ? x[1] : null; }); }
      else delete s.spread;
      L.series[k] = s;
      continue;
    }
    const m = markets[k], boot = candles[k];
    let s = L.series[k];
    if ((!s || s.c.length < cfg.bootstrapBars) && boot?.length) { s = blank(); for (const b of boot) push(s, b.t, b.c, b.h, b.l, m?.funding ?? 0); }
    if (!(m?.mark > 0)) { if (s) L.series[k] = s; continue; }
    s ??= blank();
    if (!s.t.length || now - s.t.at(-1) >= GAP) push(s, now, m.mark, m.mark, m.mark, m.funding ?? 0);
    L.series[k] = trim(s);
  }
  for (const k of Object.keys(L.series)) if (!TICKERS.includes(k) && (!L.lastRef[k] || now - Date.parse(L.lastRef[k]) > 7 * 24 * H)) { delete L.series[k]; delete L.lastRef[k]; }
  L.updatedAt = iso(now);
  return L;
}

// Déséquilibre du carnet L2 du cycle ((bids − asks) / total, 10 niveaux) posé sur la dernière barre des 8 tickers
// (gène LevyPathLeadLag, blueprint_eval). Tableau s.imb aligné sur s.c (null où le carnet manquait). Seulement si la
// dernière barre date de moins de maxAgeMin : un carnet n'est jamais collé sur une barre ancienne.
export function setLiveImbalance(live, books = {}, { now = Date.now(), maxAgeMin = 30, levels = 10 } = {}) {
  const L = live || { series: {} };
  const depth = (side) => (side || []).slice(0, levels).reduce((a, [px, sz]) => a + Number(px) * Number(sz), 0);
  let n = 0;
  for (const T of TICKERS) {
    const s = L.series?.[T], b = books[COIN[T]];
    if (!s?.c?.length || !b || now - (s.t.at(-1) ?? 0) > maxAgeMin * 60e3) continue;
    const bid = depth(b.bids), ask = depth(b.asks);
    if (!(bid + ask > 0)) continue;
    if (!Array.isArray(s.imb)) s.imb = [];
    while (s.imb.length < s.c.length) s.imb.push(null);
    if (s.imb.length > s.c.length) s.imb = s.imb.slice(-s.c.length);
    s.imb[s.c.length - 1] = Math.round(((bid - ask) / (bid + ask)) * 1e4) / 1e4;
    // score micro-prix (gène MicroPriceSlope) : 5 premiers niveaux, même alignement
    const mp = microPrice(b, { levels: 5 });
    if (mp) {
      if (!Array.isArray(s.mps)) s.mps = [];
      while (s.mps.length < s.c.length) s.mps.push(null);
      if (s.mps.length > s.c.length) s.mps = s.mps.slice(-s.c.length);
      s.mps[s.c.length - 1] = mp.mps;
    }
    n++;
  }
  return n;
}

// Blueprints d'avant l'élargissement (univers limité aux 8 tickers) : on ajoute le groupe de leur classe (HL_CRYPTO,
// HL_TRADFI) pour qu'ils balaient toutes les paires liquides correspondantes. Une fois par stratégie (universeV).
export function migrateUniverses(state, now = Date.now()) {
  const st = structuredClone(state);
  for (const e of st.entries) {
    if ((e.universeV ?? 1) >= UNIVERSE_V) continue;
    e.universeV = UNIVERSE_V;
    if (e.division === "OUT" || !e.blueprint) continue;
    const u = widenUniverse(e.blueprint.universe);
    if (u.length === e.blueprint.universe.length) continue;
    e.originalUniverse = e.blueprint.universe;
    e.blueprint = { ...e.blueprint, universe: u };
    note(st, now, `${e.name} : univers élargi (${e.originalUniverse.join(", ")} → + ${u.slice(e.originalUniverse.length).join(", ")})`);
  }
  return st;
}

// Marchés Polymarket morts dans un univers explicite (audit du 02/12/2026) : « Mean reversion des cotes Polymarket
// BTC/ETH » visait 10 issues fixes dont 8 marchés de novembre résolus (cote 0,9995) ; il ne restait que 2 séries et la
// stratégie ne tradait plus. Une issue morte (absente du catalogue du cycle ET résolue — cote ≥ 0,98 ou ≤ 0,02 —,
// sans cote depuis 24 h ou inconnue) est remplacée par le marché vivant le plus suivi du même thème (BTC, ETH, SOL…,
// d'après la question) et de la même issue (Yes / No), absent de l'univers. Les paramètres gelés ne changent pas, seuls
// les marchés suivis : la thèse (ex. « BTC dip to $X » côté No) continue sur les échéances suivantes. Positions déjà
// ouvertes sur une issue retirée : toujours gérées (leagueAssets suit les carnets). Univers d'origine gardé
// (originalUniverse) et chaque remplacement daté (universeRolls). Dernière cote = dernier relevé causal ; deux prix au même
// dernier instant ne disent rien : pas de remplacement, sauf cote de plus de 24 h.
export const ROLL_CFG = Object.freeze({ deadHi: 0.98, deadLo: 0.02, staleH: 24 });
export function rollPmUniverses(state, catalog, history = null, now = Date.now(), cfg = ROLL_CFG) {
  if (!catalog?.pm?.length) return state;
  const st = structuredClone(state);
  const histOf = (k) => { const [, cid = "", out = ""] = String(k).match(/^PM:(0x[0-9a-fA-F]+)\|(.+)$/i) || [];
    return Object.values(history?.pm || {}).find((e) => String(e.cid).toLowerCase().startsWith(cid.toLowerCase()) && String(e.outcome).toLowerCase() === out.toLowerCase()) ?? null; };
  const cidOf = (k) => String(k).match(/^PM:(0x[0-9a-fA-F]+)\|/i)?.[1]?.toLowerCase() ?? null;
  for (const e of st.entries) {
    if (!["D1Q", "D2", "D3"].includes(e.division) || !e.blueprint?.universe?.some(isPmKey)) continue;
    const u = [...e.blueprint.universe], rolls = [];
    for (let i = 0; i < u.length; i++) {
      const k = u[i];
      if (!isPmKey(k) || resolveUniverse([k], catalog).length) continue;
      const h = histOf(k), last = causalQuotes(h?.pts, now).last;
      const dead = !last || (last[1] !== null && (last[1] >= cfg.deadHi || last[1] <= cfg.deadLo)) || now - last[0] > cfg.staleH * H;
      if (!dead) continue;
      const theme = themeOf(k, h?.title), outcome = k.split("|").pop().toLowerCase();
      if (/^PM:/.test(theme)) continue;                                  // thème inconnu : pas de remplacement à l'aveugle
      const used = new Set(u.map(cidOf));
      const rep = catalog.pm.find((m) => m.outcome.toLowerCase() === outcome && !used.has(m.cid.toLowerCase()) && !u.some((x) => cidOf(x) && m.cid.toLowerCase().startsWith(cidOf(x))) && themeOf(m.key, m.title) === theme);
      if (!rep) continue;
      u[i] = rep.key;
      rolls.push({ at: iso(now), from: k, to: rep.key, theme, why: !last ? "inconnu" : now - last[0] > cfg.staleH * H ? `sans cote depuis ${Math.round((now - last[0]) / H)} h` : `résolu (cote ${last[1]})`, title: rep.title?.slice(0, 80) ?? null });
    }
    if (!rolls.length) continue;
    e.originalUniverse ??= e.blueprint.universe;
    e.blueprint = { ...e.blueprint, universe: u };
    e.universeRolls = [...(e.universeRolls || []), ...rolls].slice(-40);
    note(st, now, `${e.name} : ${rolls.length} marché(s) Polymarket résolu(s) ou figé(s) remplacé(s) par des marchés vivants du même thème (${[...new Set(rolls.map((r) => r.theme))].join(", ")})`);
  }
  return st;
}

// Actifs (hors 8 tickers) à suivre ce cycle : univers résolus des stratégies qualifiées, en D2 et en D3
export function leagueAssets(state, catalog) {
  const out = new Set();
  for (const e of state?.entries || []) if (["D1Q", "D2", "D3"].includes(e.division)) {
    for (const k of resolveUniverse(e.blueprint.universe, catalog)) if (!TICKERS.includes(k)) out.add(k);
    for (const k of Object.keys(e.d2?.book?.positions || {})) if (!TICKERS.includes(k)) out.add(k);
  }
  return [...out];
}
const lastIdx = (live) => (T) => (live.series[T]?.c.length ? live.series[T].c.length - 1 : null);
const lastT = (live) => Math.max(0, ...Object.values(live.series).map((s) => s.t.at(-1) || 0));

/* ---------------- Divisions 2 et 3 ---------------- */

// Motif de relégation d'une stratégie D2 (null : elle reste). Observation : moins de graceTrades trades clos ET moins de
// graceDays jours en D2 → seul le drawdown élimine. Après : PF < minPF (au moins un trade), ou muette malgré les recalibrages.
export function relegationReason(e, now = Date.now(), cfg = LEAGUE) {
  const m = e.d2?.metrics, r = cfg.d2.relegate;
  if (!m) return null;
  const days = (now - Date.parse(e.d2.since)) / (24 * H), inGrace = m.trades < r.graceTrades && days < r.graceDays;
  const maxDD = isPmStrategy(e.blueprint) ? r.maxDDpm ?? r.maxDD : r.maxDD;
  if (m.maxDrawdown > maxDD) return `DD ${(m.maxDrawdown * 100).toFixed(1)} % > ${Math.round(maxDD * 100)} % après ${m.trades} trades${maxDD !== r.maxDD ? " (profil Polymarket)" : ""}`;
  const fs = r.falseStart, net = e.verdict?.meanNetBp;
  if (inGrace && fs && !e.demotedAt && m.trades >= fs.minTrades && (m.profitFactor ?? 1) < fs.maxPF && net != null && net < 0)
    return `faux départ : PF ${m.profitFactor} < ${fs.maxPF} et ${String(net.toFixed(1)).replace(".", ",")} pb nets par trade après ${m.trades} trades (observation écourtée)`;
  if (inGrace) return null;
  if (m.trades > 0 && (m.profitFactor ?? 0) < r.minPF) return `PF ${m.profitFactor} < ${r.minPF} après ${m.trades} trades et ${days.toFixed(1)} jours`;
  if (m.trades === 0 && (e.recalib?.length ?? 0) >= cfg.d2.silent.max) return `aucun trade en ${days.toFixed(1)} jours malgré ${e.recalib.length} recalibrages`;
  return null;
}

// Stratégie muette en D2 (0 trade, aucune position, depuis afterH heures) : diagnostic, puis seuil d'entrée recalibré
// sur la distribution réelle de ses scores (et seuil de mouvement de cote de polymarket_edge sur les vrais mouvements
// des cotes de son univers). Rien n'est recalibré si la cause est ailleurs (pas de prix, historique trop court, régime).
export function silentCheck(st, e, live, now = Date.now(), cfg = LEAGUE) {
  const c = cfg.d2.silent, b = e.d2?.book, last = e.recalib?.at(-1);
  if (!b || (e.d2.metrics?.trades ?? 0) > 0 || b.trades.length || Object.keys(b.positions).length) return null;
  if (now - Date.parse(e.d2.since) < c.afterH * H || (last && now - Date.parse(last.at) < c.everyH * H) || (e.recalib?.length ?? 0) >= c.max) return null;
  const keys = (e.assets?.length ? e.assets : e.blueprint.universe).filter((k) => live.series?.[k]?.c?.length);
  const prof = scoreProfile(e.blueprint, live.series, keys, c.lastBars), en = e.blueprint.entry.score_above;
  const diag = { at: iso(now), assets: prof.assets, bars: prof.bars, p90: r3(prof.p90), maxAbs: r3(prof.maxAbs), nullShare: r3(prof.nullShare), gated: b.gated ?? 0, capped: b.capped ?? 0, thin: b.thin ?? 0, from: en };
  let cause = null;
  if (!prof.assets) cause = "aucune série de prix pour son univers";
  else if (!prof.scored) cause = `historique insuffisant (${prof.bars} barres par actif, indicateurs encore nuls)`;
  else if ((b.gated ?? 0) > 0) cause = `${b.gated} ouverture(s) bloquée(s) par le régime macro`;
  e.diagnostic = { ...diag, cause: cause ?? "seuil d'entrée jamais atteint" };
  if (cause) { if (!e.lastSilentNote || now - Date.parse(e.lastSilentNote) >= c.everyH * H) { e.lastSilentNote = iso(now); note(st, now, `${e.name} : 0 trade en D2, ${cause}`); } return e.diagnostic; }
  const to = Math.max(c.minEntry, Math.round(prof.p90 * c.quantileMult * 1000) / 1000);
  if (!(to < en)) { e.diagnostic.cause = `seuil ${en} déjà sous le quantile 90 des scores (${diag.p90}) : refus de plafonds ou de sens`; return e.diagnostic; }
  const bp = structuredClone(e.blueprint), changes = [`entrée ${en} → ${to}`];
  bp.entry.score_above = to;
  // polymarket_edge : seuil de mouvement ramené au quantile 75 des mouvements de 2 barres observés (0,01 à 0,5)
  const moves = keys.flatMap((k) => { const s = live.series[k], out = []; for (let i = Math.max(2, s.c.length - c.lastBars); i < s.c.length; i++) out.push(Math.abs(isPmSeries(s) ? s.c[i] - s.c[i - 2] : s.pm?.[i] ?? 0)); return out; }).filter((x) => x > 0).sort((x, y) => x - y);
  for (const blk of bp.blocks) if (blk.type === "polymarket_edge" && moves.length) {
    const q75 = moves[Math.floor(0.75 * (moves.length - 1))], mm = blk.params?.min_move ?? 0.1, nv = Math.min(0.5, Math.max(0.01, Math.round(q75 * 1000) / 1000));
    if (nv < mm) { blk.params = { ...(blk.params || {}), min_move: nv }; changes.push(`polymarket_edge.min_move ${mm} → ${nv}`); }
  }
  e.blueprint = bp;
  (e.recalib ??= []).push({ ...diag, to, changes });
  e.diagnostic.cause = `seuil d'entrée jamais atteint : recalibré (${changes.join(", ")})`;
  note(st, now, `${e.name} : 0 trade en 24 h en D2, recalibrée sur les scores observés (${changes.join(", ")}, ${prof.assets} actif(s), ${prof.bars} barres)`);
  return e.diagnostic;
}

// Tick rapide (toutes les 5 à 10 min, 0 appel LLM) : stops et objectifs des carnets D2 / D3 au prix courant.
// marks : { clé → prix } (perps : prix mark ; Polymarket : dernière cote connue). → trades clos [{ id, T, reason, pnl }]
export function leagueStops(state, marks, now = Date.now()) {
  const st = structuredClone(state), out = [];
  for (const e of st.entries.filter((x) => (x.division === "D2" || x.division === "D3") && x.d2?.book)) {
    for (const tr of checkStops(e.d2.book, marks, now)) out.push({ id: e.id, name: e.name, T: tr.T, reason: tr.reason, pnl: Math.round(tr.pnl * 100) / 100 });
  }
  if (out.length) note(st, now, `tick rapide : ${out.length} sortie(s) D2/D3 (${out.map((x) => `${x.name} ${x.T} ${x.reason}`).join(", ").slice(0, 200)})`);
  return { state: st, closed: out };
}

// Élimination d'une stratégie de D2 (relégation ordinaire ou anticipée) : autopsie immunitaire (immune_evolution.mjs) des
// 5 pires trades perdants, gardés avant que le carnet ne soit allégé ; positions ouvertes abandonnées avec le carnet.
// Depuis D3 (relégation anticipée seulement) : motif « D3 : … », état D3 gardé dans lastD3 comme au coupe-circuit.
export function relegateEntry(st, e, why, now = Date.now()) {
  const from = e.division === "D3" ? "D3" : "D2";
  const worst = (e.d2?.book?.trades || []).filter((x) => x.pnl < 0).sort((a, b) => a.pnl - b.pnl).slice(0, 5)
    .map(({ T, side, entry, exit, pnl, tOpen, tClose, reason }) => ({ T, side, entry, exit, pnl, tOpen, tClose, reason }));
  Object.assign(e, { division: "OUT", outAt: iso(now), outReason: `${from} : ${why}`, autopsy: { at: iso(now), trades: worst },
    ...(from === "D3" ? { lastD3: { ...e.d3, until: iso(now) }, d3: null } : {}) });
  note(st, now, `${e.name} éliminé de ${from} (${why})`);
  return e;
}

// Relégations anticipées décidées hors du verdict automatique (pendant l'observation de 45 trades / 7 jours), appliquées
// une seule fois chacune (st.earlyRelegations garde les identifiants des ordres exécutés) et seulement si la stratégie est
// encore en D2. Même chemin que la relégation ordinaire (relegateEntry : autopsie, puis vaccin Gen-4 au protocole 35
// graines par immuneLibrary) ; la place libérée est remplie au cycle même par stepLeagues (D1Q, famille la moins
// représentée d'abord). Le motif cite les métriques D2 du moment. divisions : divisions d'où l'ordre peut sortir la
// stratégie (D2 seulement par défaut ; ["D2", "D3"] pour un champion) ; ailleurs, l'ordre est clos sans effet.
// La paire Shadow-Opt d'une stratégie sortie est gelée au même cycle (stepShadow) et la file d'attente purgée (refreshQueue).
const PM_V3_AUDIT = "audit du coût Polymarket v3 (06/12/2026 : spread L2 / Roll, pmMaxSpread 0,04) — replay de pm_history réel sur l'univers historique de la ligue";
export const EARLY_RELEGATIONS = Object.freeze([
  Object.freeze({ order: "2026-12-03-fm-odds", id: "vault-fm-odds", why: "relégation anticipée (bilan du 03/12/2026 : sous-performance pendant l'observation, place libérée pour un qualifié D1)" }),
  Object.freeze({ order: "2026-12-06-pm-v3-alphapolybot", id: "bp-gh:Deegan4/alphapolybot", divisions: ["D2", "D3"],
    why: `relégation anticipée (${PM_V3_AUDIT} : PF brut 0,806, PF net 0,473 sur 30 trades, spread moyen payé 2,5 points ; aucun réglage min_move × pmMaxSpread ne repasse au-dessus de 1, pilote lookback 14 / hold 24 compris)` }),
  Object.freeze({ order: "2026-12-06-pm-v3-hybride2", id: "vault-h3-pm-mean-reversion",
    why: `relégation anticipée (${PM_V3_AUDIT} : PF brut 0,445, PF net 0,232 sur 26 trades ; perd avant tout coût)` }),
]);
export function applyEarlyRelegations(state, orders = EARLY_RELEGATIONS, { now = Date.now() } = {}) {
  const st = structuredClone(state), done = new Set(st.earlyRelegations || []);
  for (const o of orders) {
    if (done.has(o.order)) continue;
    const e = st.entries.find((x) => x.id === o.id);
    done.add(o.order);
    if (!e || !(o.divisions ?? ["D2"]).includes(e.division)) continue;   // déjà sortie, promue ou absente : ordre clos sans effet
    const m = e.d2?.metrics ?? (e.d2?.book ? (({ trades, profitFactor, psr }) => ({ trades, profitFactor: r3(profitFactor), psr: r3(psr) }))(bookMetrics(e.d2.book)) : null);
    relegateEntry(st, e, `${o.why}${m ? ` ; livre live : ${m.trades} trades, PF ${m.profitFactor ?? "—"}, PSR ${m.psr ?? "—"}` : ""}`, now);
  }
  st.earlyRelegations = [...done];
  return st;
}

// Un cycle live : remplit D2, fait trader D2 et D3 sur la dernière barre, applique promotions, relégations et coupe-circuit.
// regime : régime macro du cycle (evaluateMacroRegime) ou null ; il filtre les ouvertures par famille.
// catalog : catalogue du cycle (universe.buildCatalog) pour résoudre les univers ; null : actifs déjà présents dans live.
export function stepLeagues(state, live, { now = Date.now(), cfg = LEAGUE, regime = null, catalog = null, traps = null } = {}) {
  const st = resetD2(state, { now, cfg });
  for (const e of st.entries) {   // famille (retypée une fois si les règles d'inférence ont changé) et d1Stats
    if (!e.family || (e.familyV ?? 1) < FAMILY_V) { e.family = inferFamily(e.blueprint); e.familyV = FAMILY_V; }
    e.d1Stats ??= d1StatsOf(e.d1);
  }   // stratégies d'avant le typage et d1Stats
  st.regime = regime?.regime ? { regime: regime.regime, at: regime.at ?? iso(now) } : null;
  // places libres en D2 : les qualifiés de D1, famille la moins représentée en D2 d'abord, puis meilleur PF ; au plus
  // maxPerFamily stratégies d'une même famille
  const famCount = () => { const c = {}; for (const x of inDiv(st, "D2")) c[x.family] = (c[x.family] || 0) + 1; return c; };
  for (;;) {
    if (inDiv(st, "D2").length >= cfg.d2.slots) break;
    const fc = famCount(), maxF = cfg.d2.maxPerFamily ?? Infinity;
    const e = inDiv(st, "D1Q").filter((x) => (fc[x.family] || 0) < maxF)
      .sort((a, b) => (fc[a.family] || 0) - (fc[b.family] || 0) || (b.d1.profitFactor ?? 0) - (a.d1.profitFactor ?? 0))[0];
    if (!e) break;
    Object.assign(e, { division: "D2", d2: { since: iso(now), book: newBook(cfg.d2.capital), metrics: null } });
    note(st, now, `${e.name} entre en D2 (${e.family}, paramètres gelés, ${cfg.d2.capital} $ virtuels)`);
  }
  const t = lastT(live);
  let absNow = null;
  if (st.entries.some((x) => (x.division === "D2" || x.division === "D3") && x.blueprint?.blocks?.some((b) => b.type === "spectral_gate"))) {
    try { absNow = spectralRegime(live.series).absorption ?? null; } catch { absNow = null; }
  }
  for (const e of st.entries.filter((x) => x.division === "D2" || x.division === "D3")) {
    const b = e.d2.book, side = e.blueprint.side;
    // univers résolu du cycle : actifs dont la série de prix existe
    e.assets = (catalog ? resolveUniverse(e.blueprint.universe, catalog) : e.blueprint.universe).filter((k) => live.series?.[k]?.c?.length);
    const gate = regime?.regime ? (T, dir, s, i) => entryGate(regime.regime, e.family, dir, trendDirAt(s, i), side) : null;
    e.regimeWeight = familyWeight(regime?.regime, e.family, side);
    // carnets ouverts sous les anciennes règles (positions de 5 000 à 7 000 $) : mis aux plafonds une fois, au dernier prix
    if ((e.capsV ?? 1) < CAPS_V) {
      for (const [K, pos] of Object.entries(b.positions)) if (isPolymarket(K) || isPmSeries(live.series?.[K])) {
        const ex = e.blueprint.exit, q = pmStopTp(pos.entry, pos.dir, { atrStop: Math.abs(pos.entry - pos.stop), rr: ex.take_profit_atr ? ex.take_profit_atr / ex.stop_atr : null });
        if (Math.abs(q.stop - pos.stop) > 1e-9) { note(st, now, `${e.name} : ${K.slice(0, 22)} stop ${pos.stop.toFixed(3)} → ${q.stop.toFixed(3)}, objectif ${q.tp?.toFixed(3) ?? "—"} (profil Polymarket)`); Object.assign(pos, { stop: q.stop, tp: q.tp, pm: true }); }
      }
      const before = Object.keys(b.positions).length, n = t ? enforceCaps(b, { ...e.blueprint, family: e.family }, live.series, lastIdx(live), t, SIM) : 0;
      e.capsV = CAPS_V;
      if (n) note(st, now, `${e.name} : positions mises aux plafonds (15 % par position, 10 % par pari Polymarket, 60 % au total, concentration, un pari par marché) — ${before} → ${Object.keys(b.positions).length} position(s)`);
    }
    // spectral_gate : absorption systémique du cycle posée sur la dernière barre de chaque série (propriété non
    // énumérable : jamais écrite dans league_market.json)
    if (absNow != null && e.blueprint.blocks?.some((x) => x.type === "spectral_gate")) for (const k of e.assets) { const s = live.series[k]; if (!s) continue;
      const arr = []; arr[s.c.length - 1] = absNow; Object.defineProperty(s, "absorption", { value: arr, enumerable: false, configurable: true, writable: true }); }
    // trap_veto (Dionysos) : trap_score du cycle posé sur la dernière barre (non énumérable, jamais écrit)
    if (traps && e.blueprint.blocks?.some((x) => x.type === "trap_veto")) for (const k of e.assets) { const s = live.series[k]; if (!s || traps[k] == null) continue;
      const arr = []; arr[s.c.length - 1] = traps[k]; Object.defineProperty(s, "trap", { value: arr, enumerable: false, configurable: true, writable: true }); }
    if (t && (!b.lastT || t > b.lastT)) stepBook(b, { ...e.blueprint, universe: e.assets, family: e.family }, live.series, lastIdx(live), t, SIM, gate);
    const m = bookMetrics(b), q = quantStats(b);
    e.d2.metrics = { trades: m.trades, winRate: r3(m.winRate), profitFactor: r3(m.profitFactor), psr: r3(m.psr), sharpe: r3(m.sharpe), maxDrawdown: r3(m.maxDrawdown), equity: r3(m.equity), totalReturn: r3(m.totalReturn),
      sortino: r3(q.sortino), calmar: r3(q.calmar), recovery: r3(q.recovery), expectancy: r3(q.expectancy), expectancyPct: r3(q.expectancyPct), payoff: r3(q.payoff) };
    e.verdict = pocketVerdict(b.trades, { capital: b.capital });
    if (e.division === "D3") { e.d3.peak = Math.max(e.d3.peak, b.equity); e.d3.drawdown = r3(1 - b.equity / e.d3.peak); delete e.d3.rollingPsr; }
  }
  for (const e of inDiv(st, "D2")) silentCheck(st, e, live, now, cfg);
  // descente de D3 : coupe-circuit de drawdown, ou perte nette certifiée
  for (const e of inDiv(st, "D3")) {
    const dd = e.d3.drawdown ?? 0, v = e.verdict;
    if (dd > cfg.d3.maxDD || v?.demote) {
      const why = dd > cfg.d3.maxDD ? `drawdown ${(dd * 100).toFixed(1)} % > ${cfg.d3.maxDD * 100} %` : `perte nette certifiée : ${v.meanNetBp} pb par trade, IC [${v.csLowBp} ; ${v.csHighBp}] sur ${v.n} trades`;
      Object.assign(e, { division: "D2", demotedAt: iso(now), demotedReason: why, lastD3: { ...e.d3, until: iso(now) }, d3: null });
      note(st, now, `${e.name} rétrogradé de D3 en D2 (${why})`);
    }
  }
  // relégations D2 : risque à tout moment ; performance seulement après l'observation (45 trades clos ou 7 jours)
  for (const e of inDiv(st, "D2")) {
    const why = relegationReason(e, now, cfg);
    if (why) relegateEntry(st, e, why, now);
  }
  // montée D2 → D3 : gain net certifié sur au moins 30 trades couverts (verdict.promotable), places libres, et
  // corrélation des rendements < 0,60 avec chaque champion (diversification du portefeuille, pas un test de performance)
  const p = cfg.d2.promote;
  for (const e of inDiv(st, "D2").filter((x) => x.verdict?.promotable).sort((a, b) => (b.verdict.csLowBp ?? 0) - (a.verdict.csLowBp ?? 0))) {
    if (inDiv(st, "D3").length >= cfg.d3.slots) break;
    if (e.demotedAt && now - Date.parse(e.demotedAt) < cfg.d3.cooldownH * H) continue;
    const corr = inDiv(st, "D3").map((c) => returnCorrelation(e.d2.book.returns, c.d2.book.returns)).filter((x) => x != null);
    if (corr.some((c) => c >= p.maxCorr)) continue;
    const v = e.verdict;
    Object.assign(e, { division: "D3", d3: { since: iso(now), peak: e.d2.book.equity, drawdown: 0, maxCorr: corr.length ? r3(Math.max(...corr)) : null } });
    note(st, now, `${e.name} promu en D3 (gain net certifié : ${v.meanNetBp} pb par trade, IC [${v.csLowBp} ; ${v.csHighBp}] sur ${v.n} trades)`);
  }
  // éliminés : on garde les plus récents (date d'élimination, pas l'ordre d'arrivée), sans carnet. Une éliminée de D2
  // dont l'autopsie n'a pas encore été vaccinée (immuneLibrary, juste après ce cycle) n'est jamais purgée : une ancienne
  // stratégie (rang 0 du tableau, comme le champion D3 actuel) éliminée ce cycle perdait sinon son autopsie.
  const out = st.entries.filter((e) => e.division === "OUT");
  for (const e of out) if (e.d2) e.d2 = { since: e.d2.since, metrics: e.d2.metrics, curve: e.d2.book?.curve?.slice(-200) ?? e.d2.curve ?? [] };
  const purgeable = out.filter((e) => !(e.autopsy && !e.vaccinatedAt)).sort((a, b) => Date.parse(a.outAt || 0) - Date.parse(b.outAt || 0));
  const drop = new Set(purgeable.slice(0, Math.max(0, out.length - cfg.outKeep)).map((e) => e.id));
  st.entries = st.entries.filter((e) => !drop.has(e.id));
  st.updatedAt = iso(now);
  return st;
}

// Signal courant des champions de D3 : { id, family, regimeMult, psr, signals: { TICKER: score −1..1 }, gated }
// regime : un signal que le régime interdit (contre-tendance, achat en krach…) est écarté (gated), pas mis à 0 : un 0
// tirerait la conviction du meta-ensemble vers 50.
export function championSignals(state, live, regime = null) {
  const R = regime?.regime ?? regime ?? null;
  return inDiv(state, "D3").map((e) => {
    const signals = {}, gated = [], family = e.family || inferFamily(e.blueprint), side = e.blueprint.side;
    for (const T of e.assets?.length ? e.assets : e.blueprint.universe) {
      const s = live.series[T]; if (!s?.c.length) continue;
      const i = s.c.length - 1, sc = scoreAt(e.blueprint, s, i);
      if (sc == null) continue;
      if (R && sc !== 0 && !(entryGate(R, family, Math.sign(sc), trendDirAt(s, i), side) > 0)) { gated.push(T); continue; }
      signals[T] = r3(sc);
    }
    return { id: e.id, name: e.name, family, regimeMult: familyWeight(R, family, side), psr: e.d2.metrics?.psr ?? 0, signals, gated };
  });
}

// Statut affiché dans la bibliothèque ∞ (x_alpha.json)
export function libraryStatus(state) {
  const out = {};
  for (const e of state.entries) out[e.id] = e.division === "D3" ? "Promu" : e.division === "D2" || e.division === "D1Q" ? "En test" : e.division === "OUT" ? (e.d2 ? "Éliminé D2" : "Éliminé D1") : "En attente D1";
  return out;
}

/* ---------------- carnet permanent des stratégies (strategy_ledger.json) ---------------- */
// Une fiche par stratégie jamais retirée : identité, famille, génération, source, statut, statistiques D1 (figées), D2 et
// D3 (dernier bilan connu, final après élimination), dates de passage, motif de sortie, Blueprint complet, historique.
// Statuts : D1_PENDING (en attente du labo), D1_QUALIFIED (qualifiée, en attente d'une place en D2), D1_OUT, D2_ACTIVE,
// D2_OUT, D3_CHAMPION, D3_RELEGATED (renvoyée de D3 en D2 par le coupe-circuit, toujours testée en D2).
export const LEDGER_STATUS = Object.freeze(["D1_PENDING", "D1_QUALIFIED", "D1_OUT", "D2_ACTIVE", "D2_OUT", "D3_CHAMPION", "D3_RELEGATED"]);
export const emptyLedger = () => ({ version: 1, updatedAt: null, strategies: [] });
const SOURCE = { x: "X", arxiv: "arXiv", rss: "RSS", mutation: "Mutation", reddit: "Reddit · Quant", github: "GitHub", substack: "Substack · Quant", hn: "HackerNews · Quant", medium: "Medium / TDS · Quant", vault: "Quant Vault" };

export function ledgerStatus(e) {
  if (e.division === "D3") return "D3_CHAMPION";
  if (e.division === "D2") return e.demotedAt ? "D3_RELEGATED" : "D2_ACTIVE";
  if (e.division === "D1Q") return "D1_QUALIFIED";
  if (e.division === "OUT") return e.d2 ? "D2_OUT" : "D1_OUT";
  return "D1_PENDING";
}

// Fusion non destructive : les fiches absentes de l'état des ligues (purgées) restent telles quelles ; une date de passage
// n'est écrite qu'une fois ; les bilans D2/D3 ne sont remplacés que par un bilan plus récent.
export function updateLedger(ledger, state, now = Date.now()) {
  const L = { ...emptyLedger(), ...(ledger || {}) }, byId = new Map((L.strategies || []).map((x) => [x.id, structuredClone(x)]));
  for (const e of state?.entries || []) {
    const prev = byId.get(e.id), status = ledgerStatus(e);
    const r = prev ?? { id: e.id, history: [], dates: {} };
    Object.assign(r, { name: e.name, family: e.family || inferFamily(e.blueprint), generation: e.gen || "Gen-1", source: e.badge || SOURCE[e.src] || e.src || "X", src: e.src || r.src || "x",
      author: e.author ?? r.author ?? null, url: e.url ?? r.url ?? null, excerpt: e.excerpt ?? r.excerpt ?? null, fingerprint: e.fingerprint ?? r.fingerprint ?? null, parents: e.parents?.length ? e.parents : r.parents ?? [], blueprint: e.blueprint ?? r.blueprint });
    r.d1Stats ??= e.d1Stats ?? d1StatsOf(e.d1);
    const d = (r.dates ??= {});
    d.createdAt ??= e.createdAt ?? iso(now);
    d.evaluatedD1At ??= e.d1?.at ?? null;
    if (e.d2?.since) d.promotedD2At ??= e.d2.since;
    if (e.d3?.since) d.promotedD3At ??= e.d3.since;
    if (e.demotedAt) d.relegatedD3At = e.demotedAt;
    if (e.d2?.metrics) r.d2Stats = { ...e.d2.metrics, since: e.d2.since, asOf: iso(now), final: status === "D2_OUT" };
    const d3 = e.d3 ?? e.lastD3;
    if (d3) r.d3Stats = { since: d3.since, drawdown: d3.drawdown ?? null, meanNetBp: e.verdict?.meanNetBp ?? null, maxCorr: d3.maxCorr ?? null, until: e.d3 ? null : d3.until ?? e.demotedAt ?? null, asOf: iso(now) };
    // éliminée puis revenue en compétition (barre D1 recalibrée, repêchage D2) : la clôture est levée
    if (/_OUT$/.test(r.status || "") && !/_OUT$/.test(status)) { delete d.closedAt; r.exitReason = null; if (r.d2Stats) r.d2Stats = { ...r.d2Stats, final: false }; }
    if (e.rescuedAt) { d.rescuedD2At ??= e.rescuedAt; r.rescue ??= e.rescue ?? null; }
    if (e.d2Resets?.length) { d.d2ResetAt = e.d2Resets.at(-1).at; r.d2Resets = e.d2Resets; if (e.division === "D2" && !e.d2?.metrics?.trades) r.d2Stats = { ...(e.d2.metrics || {}), trades: 0, since: e.d2.since, asOf: iso(now), final: false, reset: true }; }
    if (status === "D1_OUT" || status === "D2_OUT") { d.closedAt ??= e.outAt ?? (status === "D1_OUT" ? e.d1?.at : null) ?? iso(now); r.exitReason = e.outReason ?? r.exitReason ?? null; }
    else if (status === "D3_RELEGATED") r.exitReason = e.demotedReason ? `D3 → D2 : ${e.demotedReason}` : r.exitReason ?? null;
    if (r.status !== status) {
      r.history = [...(r.history || []), { at: r.status ? iso(now) : status === "D1_OUT" || status === "D1_QUALIFIED" ? e.d1?.at ?? iso(now) : iso(now), status, ...(status.endsWith("_OUT") || status === "D3_RELEGATED" ? { note: r.exitReason } : {}) }];
      r.status = status;
    }
    r.lastSeenAt = iso(now);
    byId.set(e.id, r);
  }
  L.strategies = [...byId.values()].sort((a, b) => Date.parse(b.dates?.createdAt || 0) - Date.parse(a.dates?.createdAt || 0));
  L.updatedAt = iso(now);
  L.counts = Object.fromEntries(LEDGER_STATUS.map((s) => [s, L.strategies.filter((x) => x.status === s).length]));
  return L;
}

/* ---------------- vue publiée des Divisions 2 et 3 (x_alpha.json → leagues) ---------------- */
// Pour chaque stratégie en D2 ou D3 : positions ouvertes (actif, sens, entrée, dernier prix, PnL latent, taille virtuelle)
// et derniers trades clos (actif, sens, entrée, sortie, PnL réalisé, motif), pour comprendre ce qui fait sa performance.
const EXIT_FR = { stop: "stop", objectif: "objectif", "durée": "durée maximale", "signal contraire": "signal contraire", "fin du test": "fin du test", "plafond de taille": "réduite au plafond de 15 %", "plafond de concentration": "fermée (plafond de concentration)", "plafond d'exposition": "réduite au plafond de 60 %", "même marché": "fermée (2e pari sur le même marché Polymarket)" };
export function leagueView(state, live, { catalog = null, history = null, now = Date.now(), recent = 12 } = {}) {
  const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
  const lbl = (k) => assetLabel(k, catalog, history);
  // Polymarket : la question, le pari (Oui / Non) et les prix dans la probabilité de l'issue pariée (le PnL ne change pas)
  const bet = (k, side, px) => {
    if (!isPmKey(k)) return {};
    const b = pmBet(k, side), l = lbl(k), q = b.outcome && l.endsWith(` · ${b.outcome}`) ? l.slice(0, -(b.outcome.length + 3)) : l;
    return { bet: b.bet, question: q, ...Object.fromEntries(Object.entries(px).map(([n, v]) => [`bet${n[0].toUpperCase()}${n.slice(1)}`, r4(b.conv(v))])) };
  };
  const strategies = (state?.entries || []).filter((e) => (e.division === "D2" || e.division === "D3") && e.d2?.book).map((e) => {
    const b = e.d2.book;
    const open = Object.entries(b.positions || {}).map(([T, p]) => {
      const mark = live?.series?.[T]?.c?.at(-1) ?? p.entry;
      const side = p.dir > 0 ? "long" : "short";
      return { asset: T, label: lbl(T), side, entry: r4(p.entry), mark: r4(mark), pnlPct: r4(p.dir * (mark / p.entry - 1)),
        notional: Math.round(p.qty * mark * 100) / 100, stop: r4(p.stop), tp: r4(p.tp), since: p.t0 ? iso(p.t0) : null, bars: p.bars,
        ...bet(T, side, { entry: p.entry, mark, stop: p.stop, tp: p.tp }) };
    });
    const closed = (b.trades || []).slice(-recent).reverse().map((t) => ({ asset: t.T, label: lbl(t.T), side: t.side, entry: r4(t.entry), exit: r4(t.exit),
      pnlPct: r4((t.side === "long" ? 1 : -1) * (t.exit / t.entry - 1)), pnlUsd: Math.round(t.pnl * 100) / 100, reason: EXIT_FR[t.reason] || t.reason,
      opened: t.tOpen ? iso(t.tOpen) : null, closed: t.tClose ? iso(t.tClose) : null, bars: t.bars, ...bet(t.T, t.side, { entry: t.entry, exit: t.exit }) }));
    return { id: e.id, name: e.name, division: e.division, universe: e.blueprint.universe, assets: e.assets?.length ?? null,
      equity: Math.round(b.equity * 100) / 100, capital: b.capital, trades: b.trades?.length ?? 0, open, closed };
  });
  return { at: iso(now), strategies };
}
