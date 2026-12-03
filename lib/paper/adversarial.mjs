// Brique 4 · 4ᵉ siège décorrélé : « Contrarian Red-Team Voter » (siège deepseek-adversarial).
//
// But : casser le biais de groupe du panel (gpt-oss-120b, qwen3.8-27b, deepseek-v4-pro), qui reçoit le même dossier, le
// même message système et vote souvent à l'unanimité. Le critique est décorrélé par construction :
//   - persona opposée (avocat du diable) et message système propre, sans les règles du panel ;
//   - dossier réduit aux candidats (jamais les positions ouvertes : il ne vote ni HOLD ni CLOSE sur l'existant) ;
//   - modèle rapide non raisonnant deepseek-chat (router.mjs, rôle « critic »), réponse compacte ≤ 180 tokens :
//     {"v":[["c1","R",80,"range_pos_7d = 0.91"], …]} (clé courte, O / R / H, conviction, métrique citée avec sa valeur) ;
//   - secours déterministe 0 $ (math_critic) : sans clé DeepSeek, si l'appel échoue, ou pour un candidat que la réponse
//     n'a pas couvert, le siège vote sur les seules métriques du candidat (range_pos_7d, funding_apr, hurst, trap_score,
//     et pour Polymarket price, confidence, z_score, days_to_end, liquidity_usd). Le siège est donc toujours tenu.
// Les votes sont convertis au format du panel (schema.validateVote), marqués critic: true et engine (« llm » ou
// « math_critic ») ; un REJECT sans métrique chiffrée du dossier est écarté comme pour les autres votants (annotate).
// Dépouillement (decision.mjs) : le siège compte dans la part pondérée des OPEN, PAS dans le quorum (2 votes du panel
// LLM au moins) : un seul LLM plus le critique ne peut jamais ouvrir. Poids, shadow book, classement et table
// bayésienne par régime : suivis sous le nom du siège, à part des autres votants.
import { CRITIC_MODEL, CRITIC_TOKENS } from "./router.mjs";
import { validateVote } from "./schema.mjs";

export const CRITIC_CFG = Object.freeze({ maxCandidates: 8, horizon: 24, openConviction: 65, holdConviction: 40,
  hl: { rangeLong: 0.8, rangeShort: 0.2, trap: 0.4, fundingApr: 0.25, noise: [0.45, 0.55] },
  pm: { maxPrice: 0.85, minPrice: 0.12, minConfidence: 0.65, minZ: 1.5, minDays: 0.5, minLiquidity: 5000, goodConfidence: 0.75, goodZ: 2 },
  pair: { minRho: 0.6 } });
export const CRITIC_SEAT = Object.freeze({ provider: "deepseek", model: CRITIC_MODEL, family: "deepseek-adversarial" });

export const CRITIC_PROMPT = `Tu es un gestionnaire de risque sceptique (Devil's Advocate). Ton unique mission est d'identifier la faille fatale de chaque candidat (piège de liquidité, sur-extension de prix, divergence cross-venue, ou faible ratio rendement/risque). Si tu détectes un défaut crédible avec métrique chiffrée, vote REJECT ; ne valide OPEN que si la configuration est irréprochable.
Repères : range_pos_7d (0 = plus bas 7 j, 1 = plus haut), trap_score (-1 cascade de longs, +1 squeeze de shorts), hurst 0,45-0,55 = bruit, funding_apr = coût annuel du portage, price = cote payée (au-delà de 0,85 le gain est maigre).
Réponds UNIQUEMENT en JSON compact, sans aucun texte : {"v":[["c1","R",80,"range_pos_7d = 0.91"]]}
Un élément par candidat : clé du dossier, "O" (OPEN), "R" (REJECT) ou "H" (HOLD), conviction 0-100, une métrique du candidat avec sa valeur exacte.`;

const rnd = (x) => (typeof x !== "number" || !Number.isFinite(x) ? x : Math.abs(x) >= 1000 ? Math.round(x) : Number(x.toPrecision(3)));
const flat = (m = {}) => Object.fromEntries(Object.entries(m || {}).filter(([, v]) => v != null && (typeof v !== "object")).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 40) : rnd(v)]));

// Dossier du critique : candidats seulement, clés courtes (c1, c2…) → { keys: { c1: id }, message, ids }
export function criticDossier(candidates = [], { regime = null, cfg = CRITIC_CFG } = {}) {
  const list = candidates.slice(0, cfg.maxCandidates), keys = {};
  const cands = list.map((c, i) => { const k = `c${i + 1}`; keys[k] = c.id;
    return { k, type: c.type, venue: c.venue, ...(c.coin ? { coin: c.coin } : {}), ...(c.side ? { side: c.side } : {}), ...(c.outcome ? { outcome: c.outcome } : {}),
      ...(c.title ? { title: String(c.title).slice(0, 60) } : {}), metrics: flat(c.metrics), ...(c.long ? { long: flat(c.long) } : {}), ...(c.short ? { short: flat(c.short) } : {}) }; });
  const message = JSON.stringify({ ...(regime ? { macro_regime: regime?.regime ?? regime } : {}), candidates: cands });
  return { keys, ids: list.map((c) => c.id), messages: [{ role: "system", content: CRITIC_PROMPT }, { role: "user", content: message }] };
}

const ACT = { O: "OPEN", R: "REJECT", H: "HOLD", OPEN: "OPEN", REJECT: "REJECT", HOLD: "HOLD" };
// vote du siège au format du panel (schema.validateVote) ; null si invalide
function toVote(id, action, conviction, cited, engine, why = null, cfg = CRITIC_CFG) {
  const r = validateVote({ candidate_id: id, action, conviction, horizon_hours: cfg.horizon, cited_risk_metric: String(cited || "non citée").slice(0, 120),
    invalidation_condition: action === "OPEN" ? "Avis du critique contrarien : configuration jugée sans faille" : `Faille relevée par le critique contrarien : ${String(cited || "—").slice(0, 80)}`,
    reason: (why ?? (action === "REJECT" ? `Critique : faille ${cited}` : action === "OPEN" ? "Critique : configuration irréprochable" : "Critique : pas de faille nette, pas irréprochable")).slice(0, 120) }, [id]);
  return r.ok ? { ...r.vote, critic: true, engine } : null;
}

// Réponse compacte du critique → votes au format du panel (clés inconnues, doublons et lignes mal formées écartés)
export function parseCritic(json, keys) {
  const rows = Array.isArray(json?.v) ? json.v : Array.isArray(json) ? json : null;
  if (!rows) return { ok: false, votes: [], error: "format {\"v\":[[clé, O|R|H, conviction, métrique]]} attendu" };
  const votes = [], seen = new Set();
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 3) continue;
    const id = keys[String(r[0])], action = ACT[String(r[1] ?? "").trim().toUpperCase()], conv = Number(r[2]);
    if (!id || !action || !Number.isFinite(conv) || seen.has(id)) continue;
    const v = toVote(id, action, Math.max(0, Math.min(100, conv)), r[3], "llm");
    if (v) { seen.add(id); votes.push(v); }
  }
  return votes.length ? { ok: true, votes } : { ok: false, votes, error: "aucun vote exploitable" };
}

/* ---------------- critique pur-maths (0 $) ---------------- */
const num = (m, k) => (typeof m?.[k] === "number" && Number.isFinite(m[k]) ? m[k] : null);
const cite = (k, v) => `${k} = ${v}`;
// → { action, conviction, cited, why } pour un candidat
export function mathCriticVote(c, cfg = CRITIC_CFG) {
  const m = c?.metrics || {}, flaw = (k, why, conv = 75) => ({ action: "REJECT", conviction: conv, cited: cite(k, m[k]), why: `Critique : ${why}` });
  if (c?.type === "pair") {
    const rho = num(m, "rho_30d");
    if (rho != null && rho < cfg.pair.minRho) return flaw("rho_30d", "paire trop peu corrélée");
    return { action: "HOLD", conviction: cfg.holdConviction, cited: rho != null ? cite("rho_30d", rho) : "non citée", why: null };
  }
  if (c?.venue === "pm") {
    const p = num(m, "price"), conf = num(m, "confidence"), z = num(m, "z_score"), days = num(m, "days_to_end"), liq = num(m, "liquidity_usd");
    if (p != null && p >= cfg.pm.maxPrice) return flaw("price", "rendement/risque maigre (cote trop chère)");
    if (p != null && p < cfg.pm.minPrice) return flaw("price", "issue quasi perdue (cote trop basse)", 65);
    if (conf != null && conf < cfg.pm.minConfidence) return flaw("confidence", "écart cross-venue peu fiable");
    if (z != null && Math.abs(z) < cfg.pm.minZ) return flaw("z_score", "divergence cross-venue dans le bruit");
    if (days != null && days < cfg.pm.minDays) return flaw("days_to_end", "échéance trop proche");
    if (liq != null && liq < cfg.pm.minLiquidity) return flaw("liquidity_usd", "piège de liquidité");
    const clean = p != null && conf != null && z != null && conf >= cfg.pm.goodConfidence && Math.abs(z) >= cfg.pm.goodZ;
    return clean ? { action: "OPEN", conviction: cfg.openConviction, cited: cite("z_score", z), why: null }
      : { action: "HOLD", conviction: cfg.holdConviction, cited: p != null ? cite("price", p) : "non citée", why: null };
  }
  // Hyperliquid directionnel (baleines, lead-lag, border) : sens du pari
  const dir = c?.side === "short" ? -1 : 1, h = cfg.hl;
  const rp = num(m, "range_pos_7d"), trap = num(m, "trap_score"), fa = num(m, "funding_apr"), hu = num(m, "hurst");
  if (trap != null && trap * dir <= -h.trap) return flaw("trap_score", dir > 0 ? "piège à acheteurs (cascade de longs)" : "piège à vendeurs (squeeze)");
  if (rp != null && (dir > 0 ? rp >= h.rangeLong : rp <= h.rangeShort)) return flaw("range_pos_7d", dir > 0 ? "achat en haut de range (sur-extension)" : "vente en bas de range");
  if (fa != null && fa * dir >= h.fundingApr) return flaw("funding_apr", "portage trop cher, troupeau encombré", 70);
  const noise = hu != null && hu >= h.noise[0] && hu <= h.noise[1];
  const aligned = m.trend_regime === (dir > 0 ? "up" : "down");
  const clean = !noise && aligned && rp != null && rp > h.rangeShort && rp < h.rangeLong && (trap == null || Math.abs(trap) < 0.2);
  if (clean) return { action: "OPEN", conviction: cfg.openConviction, cited: cite("range_pos_7d", rp), why: null };
  return { action: "HOLD", conviction: cfg.holdConviction, cited: noise ? cite("hurst", hu) : rp != null ? cite("range_pos_7d", rp) : "non citée", why: noise ? "Critique : marché sans mémoire (Hurst ≈ 0,5)" : null };
}
export function mathCritic(candidates = [], cfg = CRITIC_CFG) {
  return candidates.slice(0, cfg.maxCandidates).map((c) => { const x = mathCriticVote(c, cfg); return toVote(c.id, x.action, x.conviction, x.cited, "math_critic", x.why, cfg); }).filter(Boolean);
}

/* ---------------- siège complet ---------------- */
// router : LLMRouter (collect avec role « critic ») ou null. → { ballot: { provider, model, family, engine, votes }, error }
// Le LLM vote d'abord ; les candidats qu'il n'a pas couverts (réponse coupée, ligne invalide) et tout le dossier en cas
// d'échec ou sans clé reçoivent le vote du critique pur-maths. Jamais d'exception.
export async function runCritic({ router = null, candidates = [], regime = null, cfg = CRITIC_CFG } = {}) {
  const list = candidates.slice(0, cfg.maxCandidates);
  if (!list.length) return { ballot: null, error: null };
  let llm = [], error = null;
  const d = criticDossier(list, { regime, cfg });
  const hasSeat = router?.entries?.some?.((e) => e.model === CRITIC_MODEL) ?? false;
  if (hasSeat && router.collect) {
    try {
      const r = await router.collect(1, d.messages, (json) => { const p = parseCritic(json, d.keys); return p.ok ? { ok: true, value: p.votes } : { ok: false, error: p.error }; }, { role: "critic" });
      if (r.results[0]) llm = r.results[0].value; else error = r.errors.at(-1) ?? "critique : aucune réponse";
    } catch (e) { error = `critique : ${e.message || e}`; }
  }   // pas de clé DeepSeek : critique pur-maths, sans erreur
  const covered = new Set(llm.map((v) => v.candidate_id));
  const math = mathCritic(list.filter((c) => !covered.has(c.id)), cfg);
  const votes = [...llm, ...math];
  const engine = !llm.length ? "math_critic" : math.length ? "mixte" : "llm";
  return { ballot: votes.length ? { ...CRITIC_SEAT, engine, votes } : null, error };
}

// Taille d'une réponse compacte complète (estimation ≈ 3,6 caractères par token, decision.estimateTokens)
export const compactAnswerTokens = (n, cited = "range_pos_7d = 0.9123") =>
  Math.ceil(JSON.stringify({ v: Array.from({ length: n }, (_, i) => [`c${i + 1}`, "R", 80, cited]) }).length / 3.6);
export { CRITIC_TOKENS };
