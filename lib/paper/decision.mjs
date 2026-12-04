// Couche décisionnelle (SPEC §4.2) : vote parallèle de 6 modèles indépendants au plus, pondéré par le classement
// dynamique (llm_ranking.mjs : poids proportionnels au score, plafonnés à 30 %), quorum, arbitre, secours déterministe.
//
// Règles (s = part pondérée des votes OPEN parmi les votes valides ; à poids égaux on retrouve le vote à 3) :
// - Ouvrir un candidat : au moins 2 votes valides. Unanimité OPEN → ouverture ; unanimité contre → rejet ;
//   1 contre 1 (2 votes valides) → pas d'ouverture ; s ≥ 0,75 → ouverture ; s ≤ 0,25 → rejet ;
//   entre les deux (2 contre 1 à poids égaux) → arbitre : deepseek-v4-pro d'abord, sinon le n° 1 du classement (il a pu
//   voter : l'arbitre tranche à partir des votes chiffrés qu'il reçoit, pas de sa seule opinion).
//   Conviction retenue : moyenne des convictions OPEN pondérée par les poids des modèles.
// - Un REJECT dont `cited_risk_metric` ne nomme pas une métrique du dossier avec sa valeur est écarté (pas d'avocat
//   du diable : une objection doit être chiffrée). HOLD sur un candidat = ne pas ouvrir, sans obligation de citer.
// - Positions ouvertes : fermeture si la majorité pondérée stricte des votes valides dit CLOSE (un seul vote valide suffit
//   quand un seul modèle a répondu : gestion de l'existant).
// - 4ᵉ siège contrarien (Brique 4, adversarial.mjs, critic: true) : il vote sur les candidats seulement et pèse dans la
//   part pondérée ; le quorum ne compte que les votes du panel LLM (un LLM plus le critique n'ouvre jamais).
// - Aucun vote valide : agent de secours déterministe — aucune ouverture, aucune fermeture discrétionnaire ;
//   les stops, échéances et freins de drawdown restent appliqués par le simulateur à chaque cycle.
// - Style du panel (04/12/2026) : décisions courtes, chiffrées, sans préambule ni biais de prudence artificielle (consigne
//   « Style » du message système) ; seul le 4ᵉ siège contrarien joue l'avocat du diable. Constat des arènes publiques de
//   trading par LLM (Alpha Arena S1, nof1, oct.–nov. 2025 : Qwen 3 Max en tête, GPT-5 dernier ; échantillon court, à lire
//   avec prudence) et de notre propre classement : la sur-rationalisation n'apporte pas d'alpha. docs/ALPHA_RESEARCH_BLUEPRINT.md.
// - L'IA ne fixe aucune taille : la conviction retenue est transmise au moteur de risque, qui la borne.
import { CONFIG } from "./config.mjs";
import { validateBallot, validateArbiter, checkCitation } from "./schema.mjs";
import { voterWeights } from "./llm_ranking.mjs";
import { tiltWeights } from "./bayesian_weights.mjs";
import { ARBITER_PREFER } from "./router.mjs";
import { voteDetail, explainClose, explainOpen } from "./explain.mjs";
import { runCritic } from "./adversarial.mjs";
import { candidateDirection, underlyingOf } from "./direction.mjs";

const H = 3600e3;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

/* ---------- réveil (règle anti-overtrading, SPEC §1) ---------- */

// Une position « approche de son invalidation » quand il reste moins de 25 % de la distance entre l'entrée et le stop.
export function nearStop(q, markets = {}) {
  if (q.venue !== "hl" || q.stopPx == null) return false;
  const m = markets[q.coin]?.mark ?? q.mark, span = Math.abs(q.entryPx - q.stopPx);
  return span > 0 && m > 0 && Math.abs(m - q.stopPx) / span <= 0.25;
}

export function wakeReasons({ dossier, portfolio, markets = {}, now = Date.now() }, cfg = CONFIG) {
  const out = [];
  if (dossier?.wakeLLM) out.push("candidat au-dessus du seuil");
  const near = portfolio.positions.filter((q) => nearStop(q, markets)).map((q) => q.id);
  if (near.length) out.push(`proche du stop : ${near.join(", ")}`);
  const d = new Date(now), today = d.toISOString().slice(0, 10);
  if (d.getUTCHours() >= cfg.ai.dailyReviewUtcHour && portfolio.lastReviewDay !== today) out.push("revue quotidienne");
  return out;
}

/* ---------- dossier envoyé aux modèles ---------- */

export function positionsView(portfolio, markets = {}, now = Date.now()) {
  return portfolio.positions.map((q) => {
    const base = { id: q.id, venue: q.venue, pocket: q.pocket, opened_hours_ago: r4((now - Date.parse(q.openedAt)) / H), horizon_hours: q.horizonH, invalidation: q.invalidation };
    if (q.venue === "hl") {
      const mark = markets[q.coin]?.mark ?? q.mark;
      return { ...base, coin: q.coin, side: q.side, metrics: { entry: r4(q.entryPx), mark: r4(mark), notional_usd: r4(q.size * mark),
        pnl_pct: r4((q.side === "long" ? 1 : -1) * (mark / q.entryPx - 1)), stop: r4(q.stopPx), dist_to_stop_pct: q.stopPx ? r4(Math.abs(mark / q.stopPx - 1)) : null, funding_paid_usd: r4(-q.funding) } };
    }
    return { ...base, title: q.title, outcome: q.outcome, metrics: { entry: r4(q.entryPx), price: r4(q.mark), shares: r4(q.shares), cost_usd: r4(q.cost), pnl_pct: r4(q.mark / q.entryPx - 1) } };
  });
}

export function portfolioView(portfolio) {
  return { equity: r4(portfolio.equity), cash: r4(portfolio.cash), drawdown: r4(portfolio.drawdown ?? 0), mode: portfolio.mode, open_positions: portfolio.positions.length };
}

export const SYSTEM_PROMPT = `You are one of several independent analysts voting on paper trades (Hyperliquid perps, Polymarket); you do not see the other votes.
A deterministic risk engine sizes every trade, sets stops and enforces drawdown brakes; you only judge each idea. JSON only, no prose:
{"votes":[{"candidate_id":"<dossier id>","action":"OPEN|REJECT|HOLD|CLOSE","conviction":0-100,"invalidation_condition":"<French, 15 words max>","horizon_hours":<1-2160>,"cited_risk_metric":"<dossier metric = value, e.g. dist_atr = 0.55>","reason":"<French, 10 words max, numbers first>"}]}
One vote per candidate (OPEN, REJECT or HOLD) and per open position (HOLD or CLOSE). A REJECT is discarded unless cited_risk_metric names a metric of that candidate with its exact value.
Conviction below 60 = no open. Use only the numbers given. Style: trader, not commentator; no hedging, no generic caution (a separate contrarian seat plays devil's advocate): OPEN when the numbers support it, REJECT only for a quantified flaw.
Context: range_pos_7d (0 = 7d low, 1 = high), trend_regime, book_imbalance (+1 = buyers). Never chase: in a range no buy above
range_pos_7d 0.75, no short below 0.25; SHORT only if trend_regime = down and book_imbalance < 0.3, else HOLD.`;

// Flux ε (x_scraper.mjs) : contexte social par ticker, demi-vie < 4 h. Ajouté au message système quand il existe.
export const X_RULES = `
Social context: the field "x_epsilon" gives, per ticker (BTC, ETH, SOL, HYPE, ZEC, NVDA = xyz:NVDA, SOXL, BRENTOIL = xyz:BRENTOIL), X (Twitter) signals
with a half-life under 4 hours: mentionVelocityRatio (last hour vs the previous 23 h), netNarrativeBias (-1 bearish to +1 bullish), squeezeWarning and top catalysts.
Hard rules: never vote OPEN on a SHORT (short side, or the short leg of a pair) whose ticker has squeezeWarning = true, unless a technical metric of that
candidate clearly contradicts the squeeze, and then cite that metric. Never vote CLOSE on a position opened less than 8 hours ago: the engine enforces an
8-hour exit cooldown and refuses such votes. X data alone is never a reason to open; it can only confirm or veto what the dossier metrics show.`;

// Régime macro (regime_agent.mjs, regimeContext) : ajouté au message système et au dossier quand il existe.
export const REGIME_RULES = `
Macro regime: the field "macro_regime" gives the market regime qualified this cycle (TREND_RISK_ON, SQUEEZE_CROWDED, MACRO_EVENT_STRESS,
RANGE_COMPRESSION, RISK_OFF_CRASH), its reasons and the next critical economic release. In MACRO_EVENT_STRESS and RISK_OFF_CRASH the risk
engine halves every new position and refuses any opening below conviction 70: only vote OPEN if the idea survives the event or the crash.`;

// Régime spectral (spectral_regime.mjs) et signal cross-venue : ajoutés quand ils existent (Project Chimera).
export const SPECTRAL_RULES = `
spectral_regime: SYSTEMIC_HERDING (absorption >= 0.72) = assets move as one, diversification is gone; ROTATION = tech decouples from crypto
(block_tech_shorts true: never short equities); xv_bias (-1..1) = how much more bullish Polymarket odds are than the perp's volatility implies.
hurst < 0.42 = mean-reverting, > 0.62 = trending; temp < 0.85 = dead market; trap_score +1 = short-squeeze risk, -1 = long-cascade risk.`;

// Dossier compact (quota de Groq : 8 000 tokens par minute, réponse comprise) : système + dossier ≤ PROMPT_BUDGET tokens.
// Métriques gardées avec leurs noms exacts (les objections doivent les citer), nombres arrondis, textes coupés, flux ε
// résumé (vélocité, biais, squeeze, 1 titre). Au-delà du budget, on retire dans l'ordre : titres X, invalidations,
// textes longs des métriques, baleines. estimateTokens : ≈ 3,6 caractères par token (mesuré sur nos dossiers).
export const PROMPT_BUDGET = 2500;
export const estimateTokens = (s) => Math.ceil(String(s).length / 3.6);
const rnd = (x) => (typeof x !== "number" || !Number.isFinite(x) ? x : Math.abs(x) >= 1000 ? Math.round(x) : Math.abs(x) >= 1 ? Math.round(x * 1000) / 1000 : Number(x.toPrecision(3)));
const cut = (s, n) => (typeof s === "string" && s.length > n ? s.slice(0, n - 1) + "…" : s);
const compactMetrics = (m = {}, n = 70) => Object.fromEntries(Object.entries(m || {}).filter(([, v]) => v != null && typeof v !== "object").map(([k, v]) => [k, typeof v === "string" ? cut(v, n) : rnd(v)]));

export function userPrompt(dossier, portfolio, positions, xContext = null, regime = null, { budget = PROMPT_BUDGET, system = SYSTEM_PROMPT, spectral = null } = {}) {
  const build = (lvl) => {
    const txt = lvl >= 3 ? 40 : 70;
    const cands = dossier.candidates.map(({ id, type, venue, coin, side, title, outcome, pocket, score, metrics, whales, long, short }) => ({ id, type, venue, coin, side,
      ...(title ? { title: cut(title, txt) } : {}), ...(outcome ? { outcome } : {}), pocket, score: rnd(score), metrics: compactMetrics(metrics, txt),
      ...(long ? { long: compactMetrics(long, txt) } : {}), ...(short ? { short: compactMetrics(short, txt) } : {}),
      ...(whales?.length && lvl < 4 ? { whales: whales.slice(0, 3).map((w) => (typeof w === "object" ? compactMetrics(w, 24) : w)) } : {}) }));
    const pos = positions.map((p) => ({ id: p.id, ...(p.coin ? { coin: p.coin, side: p.side } : { title: cut(p.title, txt), outcome: p.outcome }), held_h: rnd(p.opened_hours_ago),
      horizon_h: p.horizon_hours, ...(lvl < 2 && p.invalidation ? { invalidation: cut(p.invalidation, 80) } : {}), metrics: compactMetrics(p.metrics) }));
    const xe = xContext ? Object.fromEntries(Object.entries(xContext).map(([t, e]) => [t, { mentionVelocityRatio: rnd(e.mentionVelocityRatio), netNarrativeBias: rnd(e.netNarrativeBias),
      squeezeWarning: e.squeezeWarning, expires_in_min: e.expires_in_min, ...(lvl < 1 && e.catalysts?.[0] ? { top: cut(e.catalysts[0].text, 90) } : {}) }])) : null;
    return JSON.stringify({ portfolio: portfolioView(portfolio), candidates: cands, open_positions: pos, ...(xe ? { x_epsilon: xe } : {}), ...(regime ? { macro_regime: regime } : {}), ...(spectral ? { spectral_regime: spectral } : {}) });
  };
  const sys = estimateTokens(system);
  let out = build(0);
  for (let lvl = 1; lvl <= 4 && sys + estimateTokens(out) > budget; lvl++) out = build(lvl);
  return out;
}

/* ---------- dépouillement ---------- */

const isOpen = (v) => v.action === "OPEN";
// candidat directionnel vendeur (baleines, lead-lag, border sur Hyperliquid) ; paires et Polymarket : jamais
export const isShortCandidate = (c) => c?.venue === "hl" && c.type !== "pair" && c.side === "short";

// ballots : [{ model, family, votes: [vote validé] }]. metricsOf(id) → bloc metrics du candidat ou de la position.
export function annotate(ballots, metricsOf) {
  const out = [];
  for (const b of ballots) for (const v of b.votes) {
    const cit = checkCitation(v.cited_risk_metric, metricsOf(v.candidate_id));
    const valid = !(v.action === "REJECT" && !cit.ok);
    out.push({ ...v, model: b.model, provider: b.provider, family: b.family, citation_ok: cit.ok, cited_key: cit.key, valid, invalid_reason: valid ? null : "objection sans métrique chiffrée du dossier" });
  }
  return out;
}

// Seuls les votes à poids non nul comptent : les modèles « ombre » (weight 0) n'alimentent que le PnL contrefactuel.
const counts = (v) => v.valid && v.weight !== 0;
// poids d'un vote (classement dynamique) ; un vote sans poids explicite compte pour 1
const W = (v) => (typeof v.weight === "number" && Number.isFinite(v.weight) ? v.weight : 1);
const wsum = (vs) => vs.reduce((s, v) => s + W(v), 0);
const wConviction = (vs) => { const t = wsum(vs); return t > 0 ? Math.round(vs.reduce((s, v) => s + W(v) * v.conviction, 0) / t) : null; };

export function tallyCandidate(id, votes, cfg = CONFIG) {
  const vs = votes.filter((v) => v.candidate_id === id && counts(v)), op = vs.filter(isOpen), nOpen = op.length, n = vs.length;
  const tot = wsum(vs), share = tot > 0 ? wsum(op) / tot : 0, thr = cfg.ai.openShare ?? 0.75;
  // panel LLM (hors 4ᵉ siège contrarien) : quorum, unanimité contre et « 1 contre 1 » se jugent sur lui seul — le critique
  // ne peut que durcir un verdict du panel (ou provoquer un arbitrage), jamais rouvrir un rejet
  const core = vs.filter((v) => !v.critic), nCore = core.length, coreOpen = core.filter(isOpen).length, src = core.length ? core : vs;
  const base = { id, n, nOpen, nAgainst: n - nOpen, openShare: r4(share), nCore, coreOpen, ...(n > nCore ? { critic: vs.find((v) => v.critic)?.action ?? null } : {}) };
  if (nCore < cfg.ai.quorum) return { ...base, status: "no_quorum" };
  if (nOpen === n) return { ...base, status: "open", via: "unanimité", conviction: wConviction(op), vote: pick(src, isOpen) };
  if (coreOpen === 0) return { ...base, status: "reject", via: "unanimité" };
  if (nCore === 2 && coreOpen === 1) return { ...base, status: "reject", via: "1 contre 1" };
  if (share >= thr - 1e-9) return { ...base, status: "open", via: `majorité pondérée ${Math.round(share * 100)} %`, conviction: wConviction(op), vote: pick(src, isOpen) };
  if (share <= 1 - thr + 1e-9) return { ...base, status: "reject", via: `majorité pondérée contre (${Math.round(share * 100)} % OPEN)` };
  return { ...base, status: "arbiter" };
}

export function tallyPosition(id, votes) {
  const vs = votes.filter((v) => v.candidate_id === id && counts(v)), cl = vs.filter((v) => v.action === "CLOSE"), nClose = cl.length;
  const tot = wsum(vs), share = tot > 0 ? wsum(cl) / tot : 0;
  return { id, n: vs.length, nClose, close: vs.length > 0 && share > 0.5 + 1e-9, vote: pick(vs, (v) => v.action === "CLOSE"),
    closeShare: r4(share), conviction: nClose ? wConviction(cl) : null };
}

/* ---------- verrou anti-contre-tendance en krach (post-mortem du 03/12/2026) ---------- */
// À 03:10 UTC, en RISK_OFF_CRASH (BTC −8,6 % sur la nuit), l'arbitre a ouvert pm-42 (Oui « BTC reach $67,500 ») sur
// 2 voix sur 4 : −55,80 $ latents. Une ouverture haussière sur un sous-jacent crypto (LONG perp, Oui « reach / above », Non « dip ») n'est
// désormais permise en krach — régime RISK_OFF_CRASH, ou sous-jacent à ≤ −3 % sur 4 h ou 24 h — qu'à l'unanimité du
// panel LLM (au moins crashBullUnanimity votants, 4ᵉ siège contrarien exclu) ; sinon REJECT, sans arbitrage.
// Les ouvertures baissières ou défensives suivent les règles normales.
// moves : { SOUS-JACENT → { ret4, ret24 } } (underlyingMoves), ou null.
export function crashContext(c, { regime = null, moves = null } = {}, cfg = CONFIG) {
  if (candidateDirection(c) <= 0) return null;
  const k = underlyingOf(c), m = k ? moves?.[k] : null, thr = cfg.ai.crashDrop ?? -0.03;
  // sous-jacents crypto seulement : les actifs HIP-3 (xyz:GOLD, xyz:NVDA…) ne suivent pas le régime de krach crypto
  if (!k || /^xyz:/i.test(k)) return null;
  if (regime?.regime === "RISK_OFF_CRASH") return `régime RISK_OFF_CRASH`;
  const hit = [["4 h", m?.ret4], ["24 h", m?.ret24]].find(([, r]) => Number.isFinite(r) && r <= thr);
  return hit ? `${k} ${(hit[1] * 100).toFixed(1)} % en ${hit[0]}` : null;
}
// Rendements 4 h et 24 h des séries horaires (league_market.json) : { clé → { ret4, ret24 } }
export function underlyingMoves(series = {}, keys = Object.keys(series || {})) {
  const out = {};
  for (const k of keys) {
    const c = series?.[k]?.c;
    if (!c?.length) continue;
    const ret = (n) => (c.length > n && c.at(-1 - n) > 0 ? c.at(-1) / c.at(-1 - n) - 1 : null);
    out[k] = { ret4: r4(ret(4)), ret24: r4(ret(24)) };
  }
  return out;
}

// vote le plus convaincu parmi ceux qui satisfont f (pour reprendre son invalidation et son horizon)
const pick = (vs, f) => vs.filter(f).sort((a, b) => b.conviction - a.conviction)[0] ?? null;

export const ARBITER_PROMPT = `You are the arbiter between independent analysts who disagree on one paper trade. Decide OPEN or REJECT, without preamble or hedging.
Ignore any objection that does not cite a numeric metric of the dossier (the field "citation_ok" says whether the code could verify it).
Answer with JSON only: {"candidate_id":"<id>","action":"OPEN|REJECT","conviction":0-100,"reason":"<one or two sentences in French>","cited_metric":"<metric name and value from the dossier>"}`;

/* ---------- décision complète ---------- */

// router : instance de LLMRouter (ou objet compatible : collect, available)
// xContext : résumé du flux ε (x_scraper.promptContext), ou null
// ranking : classement dynamique (llm_ranking.rankModels) : ordre et poids cibles (4 % à 30 %) de tous les modèles actifs ;
//   sans classement, poids égaux.
// regime : contexte du régime macro (regime_agent.regimeContext) ou null.
// spectral : régime spectral compact (spectral_regime.spectralContext) ; bayes : multiplicateurs bayésiens du régime courant
// ({ modèle → 0,65 à 1,35 }, bayesian_weights.mjs), appliqués aux poids du cycle.
// moves : rendements 4 h / 24 h par sous-jacent (underlyingMoves), pour le verrou anti-contre-tendance en krach.
export async function decide({ router, dossier, portfolio, markets = {}, now = Date.now(), xContext = null, ranking = null, regime = null, spectral = null, bayes = null, moves = null }, cfg = CONFIG) {
  const xc = xContext && Object.keys(xContext).length ? xContext : null;
  const positions = positionsView(portfolio, markets, now);
  const ids = [...dossier.candidates.map((c) => c.id), ...positions.map((p) => p.id)];
  const metricsOf = (id) => dossier.candidates.find((c) => c.id === id)?.metrics ?? positions.find((p) => p.id === id)?.metrics ?? {};
  const at = new Date(now).toISOString(), errors = [], shadowErrors = [];
  if (!ids.length) return { mode: "idle", decisions: [], votes: [], records: [], errors, shadowErrors, weights: {}, probes: [] };
  const system = SYSTEM_PROMPT + (xc ? X_RULES : "") + (regime ? REGIME_RULES : "") + (spectral ? SPECTRAL_RULES : "");
  const messages = [{ role: "system", content: system }, { role: "user", content: userPrompt(dossier, portfolio, positions, xc, regime, { system, spectral }) }];
  const check = (json) => { const b = validateBallot(json, ids); return b.ok ? { ok: true, value: b } : { ok: false, error: b.errors.join(" ; ") }; };
  // TOUS les modèles décisionnels votent (collectAll), les modèles « ombre » en parallèle ; ces derniers ne comptent pas
  // dans les décisions (weight 0) mais alimentent le shadow book. Routeur sans collectAll (tests) : collect(n).
  const prefer = ranking?.order ?? null;
  // votants sur signal (deepseek-v4-pro) : seulement si au moins un candidat a passé le filtre du dossier ; 0 $ sinon
  const alsoRoles = dossier.candidates.length ? ["signal-voter"] : [];
  // 4ᵉ siège contrarien en parallèle : sur les candidats seulement (deepseek-chat, sinon critique pur-maths)
  const [col, sh, crit] = await Promise.all([router.collectAll ? router.collectAll(messages, check, { role: "voter", prefer, alsoRoles }) : router.collect(cfg.ai.voters, messages, check, { role: "voter", prefer }),
    router.collectShadow ? router.collectShadow(messages, check) : { results: [], errors: [] },
    cfg.ai.critic && dossier.candidates.length ? runCritic({ router, candidates: dossier.candidates, regime }) : { ballot: null, error: null }]);
  // échecs des modèles « ombre » (poids nul) : à part, ils ne polluent pas les problèmes du cycle
  errors.push(...col.errors); shadowErrors.push(...sh.errors);
  const asBallot = (r) => ({ provider: r.provider, model: r.model, family: r.family, votes: r.value.votes });
  const core = col.results.map(asBallot), ballots = crit.ballot ? [...core, crit.ballot] : core;
  if (crit.error) shadowErrors.push(crit.error);   // échec du LLM critique : le critique pur-maths a tenu le siège
  // poids du cycle : poids cibles des votants qui ont répondu, renormalisés (la part d'un muet est redistribuée), 4 % à 30 %
  const weights = tiltWeights(voterWeights(ballots.map((b) => b.model), ranking), bayes || {});
  const votes = [...annotate(ballots, metricsOf).map((v) => ({ at, ...v, weight: weights[v.model] })),
    ...annotate(sh.results.map(asBallot), metricsOf).map((v) => ({ at, ...v, weight: 0, shadowOnly: true }))];
  const mode = core.length === 0 ? "fallback" : core.length === 1 ? "single" : "vote";
  const decisions = [], records = [];

  for (const p of positions) {
    const t = tallyPosition(p.id, votes);
    // traçabilité : qui a voté CLOSE ou HOLD, avec quel poids et pourquoi, et une phrase de synthèse
    const detail = t.close ? voteDetail(votes, p.id, "CLOSE") : null;
    if (t.close) decisions.push({ id: p.id, action: "CLOSE", via: `${t.nClose}/${t.n} votes (${Math.round(t.closeShare * 100)} % pondérés)`, reason: t.vote?.invalidation_condition ?? null, closeShare: t.closeShare, conviction: t.conviction,
      votes: detail, explain: explainClose(detail) });
    records.push({ at, type: "decision", candidate_id: p.id, decision: t.close ? "CLOSE" : "HOLD", n: t.n, nClose: t.nClose, conviction: t.conviction });
  }
  if (mode === "vote") for (const c of dossier.candidates) {
    const t = tallyCandidate(c.id, votes, cfg);
    let decision = t.status === "open" ? "OPEN" : "REJECT", via = t.via ?? t.status, conviction = t.conviction ?? null, vote = t.vote ?? null, arbiter = null;
    // calibrage (audit du 02/12/2026) : un SHORT contesté n'est jamais ouvert par l'arbitre. Sur l'historique, les 12 SHORT
    // ouverts par arbitrage ont perdu 166 $ (3 gagnants) — l'essentiel de la baisse du livre — quand les LONG arbitrés
    // gagnaient 54 $ ; avec un panel réduit à 2 ou 3 votants, l'arbitre (qui a souvent déjà voté) tranchait seul.
    const crash = t.status === "open" || t.status === "arbiter" ? crashContext(c, { regime, moves }, cfg) : null;
    const minUnanimous = cfg.ai.crashBullUnanimity ?? 3;
    if (crash && !(t.coreOpen === t.nCore && t.nCore >= minUnanimous)) {
      decision = "REJECT"; via = `haussier en krach (${crash}) : unanimité LLM requise (${t.coreOpen}/${t.nCore})`; conviction = null; vote = null;
    } else if (t.status === "arbiter" && cfg.ai.arbiterShorts === false && isShortCandidate(c)) {
      decision = "REJECT"; via = "SHORT contesté : pas d'arbitrage";
    } else if (t.status === "arbiter") {
      const prefer = [...ARBITER_PREFER, ...(ranking?.order ?? [])];
      const arb = await router.collect(1, [{ role: "system", content: ARBITER_PROMPT + (xc ? X_RULES : "") }, { role: "user", content: JSON.stringify({ candidate: c, votes: votes.filter((v) => v.candidate_id === c.id && v.weight !== 0), ...(xc ? { x_epsilon: xc } : {}) }) }],
        (json) => validateArbiter(json, c.id), { prefer, role: "arbiter" });
      errors.push(...arb.errors);
      const a = arb.results[0];
      arbiter = a ? { provider: a.provider, model: a.model, family: a.family, ...a.value } : null;
      decision = a?.value.action === "OPEN" ? "OPEN" : "REJECT";
      via = a ? "arbitre" : "arbitre indisponible";
      conviction = a?.value.conviction ?? null;
      vote = pick(votes.filter((v) => v.candidate_id === c.id && counts(v)), isOpen);
    }
    if (decision === "OPEN") { const detail = voteDetail(votes, c.id, "OPEN");
      decisions.push({ id: c.id, action: "OPEN", via, conviction, horizonH: vote?.horizon_hours ?? null, invalidation: vote?.invalidation_condition ?? null,
        votes: detail, explain: explainOpen(detail, { via, arbiter: arbiter && arbiter.action === "OPEN" ? arbiter : null }) }); }
    records.push({ at, type: "decision", candidate_id: c.id, decision, via, conviction, n: t.n, nOpen: t.nOpen, openShare: t.openShare, arbiter, ...(t.critic ? { critic: t.critic } : {}) });
  }
  else for (const c of dossier.candidates) records.push({ at, type: "decision", candidate_id: c.id, decision: "REJECT", via: mode === "single" ? "un seul modèle : pas d'ouverture" : "secours : aucun modèle" });
  return { mode, decisions, votes, records, errors, shadowErrors, weights, probes: [], xInjected: xc ? Object.keys(xc) : [], critic: crit.ballot ? { engine: crit.ballot.engine, votes: crit.ballot.votes.length, error: crit.error } : null };
}
