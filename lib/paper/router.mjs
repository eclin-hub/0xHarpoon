// Routeur LLM multi-fournisseurs (SPEC §4.1). Tous parlent le format « chat completions » d'OpenAI.
// Socle (nettoyé le 28/11/2026) : DeepSeek (deepseek-v4-pro, deepseek-flash), Groq (gpt-oss-120b, qwen3.8-27b) et
// OpenRouter (routeur openrouter/free + 1 modèle :free d'au moins 24 Md de paramètres découvert dans le catalogue).
// Retirés : Mistral (HTTP 402, abonnement), Gemini / Gemma via Google AI Studio (HTTP 429, JSON incomplets), Ernie
// (réponses vides), Cerebras et SambaNova (sans clé), GitHub Models (service retiré le 30/07/2026). Un fournisseur
// sans clé est ignoré.
// Routage par tâche :
//   vote (decide) : collectAll, TOUS les modèles du socle en parallèle, poids du classement dynamique (llm_ranking.mjs,
//     4 % à 30 % par modèle : deepseek-v4-pro ne peut jamais emporter seul le consensus) ;
//   arbitrage et synthèse du régime macro : deepseek-v4-pro d'abord (ARBITER_PREFER), sinon le n° 1 du classement ;
//   compilation des Blueprints et mutation Gen-2 : deepseek-flash d'abord (TASK_PREFER), le quota de Groq reste au vote.
// OpenRouter (palier gratuit) : 400 ms au moins entre deux requêtes vers openrouter.ai, même lancées en parallèle.
// Familles : deux copies d'un même modèle partagent une voix (llm_ranking.mjs). `shadowOnly: true` (aucun aujourd'hui)
// = poids nul, votes suivis à part dans le shadow book.
// Les identifiants de modèles changent souvent : la liste se remplace sans toucher au code avec la variable
// d'environnement PAPER_LLM_PROVIDERS (même format JSON que DEFAULT_PROVIDERS).
import { extractJson, salvageJson } from "./schema.mjs";

// deepseek-v4-pro raisonne longuement : budget propre (le raisonnement est décompté de max_tokens) et consigne de concision
export const DEEPSEEK_PRO_TOKENS = 6000;
// bilan du 03/12/2026 : malgré 6 000 tokens et la consigne, deepseek-v4-pro épuise encore tout son budget en raisonnement
// (content vide, finish_reason length) environ un cycle sur deux et manque le vote. Relance unique avec ce budget (le
// raisonnement n'est payé qu'aux cycles où il déborde ; cycle horaire de 2 à 4 min pour une limite de 15 min).
export const DEEPSEEK_PRO_RETRY_TOKENS = 12000;
export const DEEPSEEK_PRO_HINT = "Garde ton raisonnement interne ultra-concis (moins de 300 mots) et émets immédiatement le JSON final valide.";

export const QWEN_GROQ_TOKENS = 900;
// 4ᵉ siège décorrélé (Brique 4, adversarial.mjs) : critique contrarien sur deepseek-chat (non raisonnant), réponse compacte
// plafonnée à 180 tokens (~0,0002 $ par cycle) ; rôle « critic » : appelé à part par decide(), jamais par collectAll,
// l'arbitrage, la compilation ni une demande sans rôle. Identifiant de siège « deepseek-adversarial », modèle d'API
// « deepseek-chat » (apiModel) ; sans clé DeepSeek ou en cas d'échec, le siège est tenu par le critique pur-maths.
export const CRITIC_MODEL = "deepseek-adversarial";
export const CRITIC_TOKENS = 180;

export const DEFAULT_PROVIDERS = [
  // DeepSeek, payant à l'usage (pas de palier gratuit). Identifiants vérifiés dans la documentation le 28/11/2026 :
  // deepseek-v4-pro (DeepSeek-V4-Pro-0813) et deepseek-flash (DeepSeek-V4.1-Flash-1017). Mode JSON pris en charge.
  // Les deux raisonnent par défaut avant de répondre : délai de 200 s. Coût (29/11/2026) : max_tokens plafonné à 2 500
  // (le raisonnement en est décompté : une réponse tronquée est signalée « réponse tronquée ») ; la compilation des
  // Blueprints garde 4 096 (compileProviders). Le préfixe statique des messages système permet le cache de contexte.
  // deepseek-v4-pro (30/11/2026) : 2 500 tokens ne suffisaient pas à son reasoning_content (JSON coupé à chaque vote,
  // panel réduit à 3 votants) → 6 000 tokens pour ce modèle seul, consigne de raisonnement court ajoutée à son message
  // système (systemHint), et bulletin tronqué malgré tout récupéré vote par vote (schema.salvageJson).
  // deepseek-v4-pro : rôle « arbiter » — hors du vote horaire routinier, gardé pour l'arbitrage (part pondérée entre
  // 25 % et 75 %), la synthèse du régime macro (cache 4 h) et la mutation Gen-2.
  // fallback : alias historique essayé si l'identifiant est refusé (HTTP 404, ou 400 « model not exist »).
  { name: "deepseek", url: "https://api.deepseek.com/chat/completions", keyEnv: "DEEPSEEK_API_KEY", timeoutMs: 200_000, maxTokens: 2500, models: [
    // panel du 30/11/2026 : deepseek-v4-pro vote seulement quand le dossier a au moins un candidat (rôle « signal-voter »,
    // 0 $ aux heures calmes) et arbitre ; deepseek-flash (Sharpe de vote négatif) ne vote plus : compilateur de Blueprints.
    { id: "deepseek-v4-pro", family: "deepseek-v4-pro", fallback: "deepseek-reasoner", role: ["arbiter", "signal-voter"], maxTokens: DEEPSEEK_PRO_TOKENS, retryTokens: DEEPSEEK_PRO_RETRY_TOKENS, systemHint: DEEPSEEK_PRO_HINT },
    { id: "deepseek-flash", family: "deepseek-flash", fallback: "deepseek-chat", role: "compiler" },
    { id: CRITIC_MODEL, apiModel: "deepseek-chat", family: "deepseek-adversarial", role: "critic", maxTokens: CRITIC_TOKENS },
  ] },
  // Groq, vérifié en réel le 24/11/2026 (~2,5 s) ; quota gratuit de 8 000 tokens/min par modèle (réservé au vote)
  // Groq compte dans le quota par minute (8 000 tokens) l'entrée ET le max_tokens demandé : dossier ≤ 2 500 tokens
  // (decision.PROMPT_BUDGET) et réponse plafonnée à 1 400 tokens, soit ~3 900 par appel. gpt-oss : raisonnement court
  // (reasoning_effort « low ») pour que le bulletin tienne dans ces 1 400 tokens.
  { name: "groq", url: "https://api.groq.com/openai/v1/chat/completions", keyEnv: "GROQ_API_KEY", maxTokens: 1400, models: [
    // json: false : pas de response_format (Groq rend HTTP 400 json_validate_failed quand le raisonnement précède « { ») ;
    // le bloc {...} est extrait de la réponse texte
    { id: "openai/gpt-oss-120b", family: "gpt-oss", json: false, extra: { reasoning_effort: "low" } },
    // qwen3.8-27b : Groq plafonne désormais ses tokens de SORTIE à 1 000 par minute (OTPM) ; 1 400 demandés → HTTP 429
    // « Request too large » à chaque appel (audit du 02/12/2026, absent de 6 cycles sur 38). 900 tokens suffisent au bulletin.
    { id: "qwen/qwen3.8-27b", family: "qwen3.8", maxTokens: QWEN_GROQ_TOKENS },
  ] },
  // OpenRouter (compte gratuit). Les modèles :free changent sans prévenir (28/11/2026 : llama-3.3-70b-instruct:free et
  // qwen3-235b-a22b:free en 404) : 1 modèle est découvert dans le catalogue (discoverOpenRouter, gardé 6 h), en plus du
  // routeur automatique openrouter/free. Délai : 60 s (openrouter/free choisit parfois un modèle lent).
  // Bilan du 03/12/2026 : openrouter/free dépassait le délai à presque chaque cycle (50 échecs sur 96, taux lissé 0,9999) et
  // retardait le vote de 60 s → rôle « compiler » : plus de vote, d'arbitrage ni de classement ; dernier secours des tâches
  // lourdes (TASK_PREFER). Le panel de vote : gpt-oss-120b, qwen3.8-27b, deepseek-v4-pro (sur signal), + un :free découvert.
  { name: "openrouter", url: "https://openrouter.ai/api/v1/chat/completions", keyEnv: "OPENROUTER_API_KEY", timeoutMs: 60_000, models: [
    { id: "openrouter/free", family: "openrouter-auto", role: "compiler" },
  ] },
];
// Préférences par tâche (le reste suit dans l'ordre du classement, puis l'ordre par défaut)
export const ARBITER_PREFER = Object.freeze(["deepseek-v4-pro"]);
export const TASK_PREFER = Object.freeze(["deepseek-flash", "deepseek-v4-pro", "qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openrouter/free"]);
// Compilation des Blueprints (posts ∞ et lots « Builders ») : chaîne de repli ordonnée, chaque modèle essayé si le
// précédent échoue (HTTP, réponse vide, JSON invalide ou rejeté par le validateur). deepseek-chat (nom officiel de l'API)
// n'existe que pour cette tâche (pas de voix au vote) ; DeepSeek y répond avec max_tokens 4 096.
export const COMPILE_PREFER = Object.freeze(["deepseek-flash", "deepseek-chat", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"]);
export const COMPILE_DEEPSEEK_TOKENS = 4096;
export function compileProviders(providers = DEFAULT_PROVIDERS, chain = COMPILE_PREFER) {
  return providers.map((p) => {
    const models = p.name === "deepseek" && chain.includes("deepseek-chat") && !p.models.some((m) => m.id === "deepseek-chat") ? [...p.models, { id: "deepseek-chat", family: "deepseek-chat" }] : p.models;
    // famille propre à chaque modèle de la chaîne : collect(1) les essaie l'un après l'autre
    // DeepSeek : 4 096 tokens pour la compilation, budget propre à un modèle (deepseek-v4-pro : 6 000) compris
    return { ...p, ...(p.name === "deepseek" ? { maxTokens: COMPILE_DEEPSEEK_TOKENS } : {}),
      models: models.filter((m) => chain.includes(m.id)).sort((a, b) => chain.indexOf(a.id) - chain.indexOf(b.id))
        .map((m) => ({ ...m, ...(p.name === "deepseek" ? { maxTokens: COMPILE_DEEPSEEK_TOKENS } : {}), family: `compile:${m.id}` })) };
  }).filter((p) => p.models.length);
}

/* ---------------- découverte des modèles gratuits d'OpenRouter ---------------- */
// Catalogue public (GET /api/v1/models, sans clé). Retenus : identifiant « :free » ou prix d'entrée et de sortie nuls,
// sortie texte seule, entrée texte, pas expiré, et AU MOINS 24 milliards de paramètres d'après l'identifiant (taille
// inconnue : écarté, pour éviter les petits modèles faibles) ; écartés aussi : le routeur openrouter/free (déjà fixe),
// les familles déjà présentes (gpt-oss, qwen3.8, deepseek…) et la liste noire (trop lents ou réponses vides).
// Tri : mode JSON supporté d'abord, puis le plus gros, puis le plus récent ; 1 modèle au plus.
export const OPENROUTER_CFG = Object.freeze({
  url: "https://openrouter.ai/api/v1/models", max: 2, cacheH: 6, minParamsB: 24, requireSize: true,
  // modèles à réflexion verbeuse qui épuisent leurs tokens avant le JSON (« réponse tronquée ») : toute la famille
  // Nemotron, DeepSeek-R1, QwQ, Gemma 4 (et son pool gratuit saturé, 429) ; Ernie : réponses vides
  deny: [/nemotron/i, /deepseek-r1/i, /\bqwq\b/i, /gemma-4/i, /ernie/i],
  // modèles instruct rapides et propres au format JSON, retenus en premier s'ils sont au catalogue (absents le 30/11/2026)
  // 04/12/2026 : modèles directs à faible sur-refus en tête (Hermes 4 / 3 de Nous Research, Qwen3 instruct) — retenus
  // seulement s'ils sont au catalogue gratuit (Hermes 4 70B n'y avait plus de fournisseur fin 2026) ; sinon l'ordre d'avant.
  prefer: ["nousresearch/hermes-4-70b:free", "nousresearch/hermes-3-llama-3.1-405b:free", "qwen/qwen3-235b-a22b-2507:free",
    "meta-llama/llama-3.3-70b-instruct:free", "qwen/qwen-2.5-72b-instruct:free", "mistralai/mistral-small-3.1-24b-instruct:free"],
  routing: 3,   // modèles :free passés à openrouter/free (champ « models »), taille connue ou non
});
// famille d'un modèle OpenRouter : éditeur + premier mot du nom (nvidia/nemotron-3.5-super-vl → nvidia/nemotron)
export const openrouterFamily = (id) => { const [vendor, name = ""] = String(id).toLowerCase().replace(/:free$/, "").split("/"); return `${vendor}/${name.split(/[-_.:]/)[0]}`; };
const isFree = (m) => /:free$/.test(m.id) || (String(m.pricing?.prompt) === "0" && String(m.pricing?.completion) === "0");
const paramsB = (id) => { const m = String(id).toLowerCase().match(/(?:^|[-_/])(\d+(?:\.\d+)?)b(?:[-_:]|$)/); return m ? Number(m[1]) : null; };

// catalog : réponse de /api/v1/models ({ data: [...] }) ; providers : liste des fournisseurs (familles déjà présentes)
export function selectFreeModels(catalog, providers = DEFAULT_PROVIDERS, { now = Date.now(), cfg = OPENROUTER_CFG } = {}) {
  const fixed = new Set(providers.flatMap((p) => p.models.map((m) => m.id)));
  const known = [...new Set(providers.flatMap((p) => p.models.map((m) => String(m.family || "").toLowerCase())).filter((f) => f && f !== "openrouter-auto"))];
  const rows = (catalog?.data || []).filter((m) => m?.id && isFree(m) && !fixed.has(m.id) && m.id !== "openrouter/free"
    && (m.architecture?.output_modalities ?? ["text"]).every((x) => x === "text")
    && (m.architecture?.input_modalities ?? ["text"]).includes("text")
    && !(m.expiration_date && Date.parse(m.expiration_date) <= now)
    && !cfg.deny.some((re) => re.test(m.id))
    && !known.some((f) => m.id.toLowerCase().includes(f))
    && ((cfg.prefer || []).includes(m.id) || (paramsB(m.id) != null ? paramsB(m.id) >= cfg.minParamsB : !cfg.requireSize)));
  const json = (m) => Number((m.supported_parameters || []).includes("response_format"));
  const pref = (m) => { const i = (cfg.prefer || []).indexOf(m.id); return i < 0 ? Infinity : i; };
  rows.sort((a, b) => pref(a) - pref(b) || json(b) - json(a) || (paramsB(b.id) ?? 0) - (paramsB(a.id) ?? 0) || (b.created ?? 0) - (a.created ?? 0));
  const out = [], fams = new Set();
  for (const m of rows) {
    const f = openrouterFamily(m.id);
    if (fams.has(f)) continue;
    fams.add(f); out.push({ id: m.id, family: `or:${f}`, name: m.name ?? m.id, params: paramsB(m.id), created: m.created ?? null, json: !!json(m) });
    if (out.length >= cfg.max) break;
  }
  return out;
}

// → { models, cache, source: "réseau" | "cache" | "cache périmé" | "aucun", error }. Jamais d'exception.
// cache : { at, models, catalogSize } (data/paper/openrouter_models.json) ; relu tant qu'il a moins de 6 h.
export async function discoverOpenRouter({ fetch: f = globalThis.fetch, cache = null, now = Date.now(), net = true, providers = DEFAULT_PROVIDERS, cfg = OPENROUTER_CFG } = {}) {
  // un cache qui contient un modèle désormais refusé (ex. google/gemma-4-31b-it:free) est rafraîchi tout de suite
  const denied = [...(cache?.models || []).map((m) => m.id), ...(cache?.routing || [])].some((id) => cfg.deny.some((re) => re.test(id)));
  const fresh = !denied && cache?.at && now - Date.parse(cache.at) < cfg.cacheH * 3600e3 && now >= Date.parse(cache.at);
  if (denied) cache = { ...cache, models: (cache.models || []).filter((m) => !cfg.deny.some((re) => re.test(m.id))), routing: (cache.routing || []).filter((id) => !cfg.deny.some((re) => re.test(id))) };
  if (fresh) return { models: cache.models || [], routing: cache.routing || [], cache, source: "cache" };
  if (!net) return { models: cache?.models || [], routing: cache?.routing || [], cache, source: cache?.models ? "cache périmé" : "aucun" };
  try {
    const r = await f(cfg.url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const cat = await r.json(), models = selectFreeModels(cat, providers, { now, cfg });
    // liste de routage d'openrouter/free : les meilleurs modèles :free du catalogue (mode JSON d'abord), même de taille inconnue
    const routing = selectFreeModels(cat, providers, { now, cfg: { ...cfg, max: cfg.routing ?? 3, requireSize: false } }).map((m) => m.id);
    const c = { at: new Date(now).toISOString(), models, routing, catalogSize: cat?.data?.length ?? 0, free: (cat?.data || []).filter(isFree).length };
    return { models, routing, cache: c, source: "réseau" };
  } catch (e) {
    return { models: cache?.models || [], routing: cache?.routing || [], cache, source: cache?.models ? "cache périmé" : "aucun", error: `catalogue OpenRouter : ${String(e.message || e).slice(0, 120)}` };
  }
}

// Ajoute les modèles découverts au fournisseur OpenRouter (sans doublon). routing : 3 identifiants :free au plus ;
// openrouter/free les reçoit dans le champ « models » (routage direct, essayés dans l'ordre) au lieu de chercher seul
// un modèle libre, ce qui dépassait parfois 60 s.
// openrouter/free ne vote plus (rôle « compiler », bilan du 03/12/2026) ; les modèles découverts, eux, votent.
export function withDiscovered(providers = DEFAULT_PROVIDERS, models = [], routing = [], cfg = OPENROUTER_CFG) {
  return providers.map((p) => (p.name !== "openrouter" ? p : { ...p, models: [
    ...p.models.map((m) => (m.id === "openrouter/free" ? { ...m, ...(routing.length ? { extra: { ...(m.extra || {}), model: routing[0], models: routing.slice(0, 3) } } : {}) } : m)),
    ...models.filter((m) => !p.models.some((x) => x.id === m.id)).map(({ id, family }) => ({ id, family }))] }));
}

// Rôles : null (tous), "voter", "arbiter", "signal-voter" (vote seulement sur signal), "compiler" (Blueprints, mutation,
// régime), "critic" (4ᵉ siège contrarien : seulement sur demande explicite) ; un modèle peut en avoir plusieurs (tableau).
// Demande sans rôle : tous les modèles sauf le critique.
const isCritic = (e) => (Array.isArray(e.role) ? e.role.includes("critic") : e.role === "critic");
export const hasRole = (e, role) => (!role ? !isCritic(e) : !e.role || (Array.isArray(e.role) ? e.role.includes(role) : e.role === role));
// votants classés (llm_ranking) : le critique y est, pour avoir son propre poids et son propre suivi
const VOTING = ["voter", "signal-voter", "critic"];
export const canVote = (e) => !e.role || VOTING.some((r) => hasRole(e, r));

export class LLMRouter {
  // env : variables d'environnement (clés) ; fetch injectable pour les tests
  // spacingMs : délai minimal entre deux requêtes vers un même hôte (anti-collision du palier gratuit d'OpenRouter)
  constructor({ env = process.env, providers = null, fetch: f = globalThis.fetch, timeoutMs = 60_000, spacingMs = { "openrouter.ai": 400 }, sleep = null } = {}) {
    const list = providers ?? (env.PAPER_LLM_PROVIDERS ? JSON.parse(env.PAPER_LLM_PROVIDERS) : DEFAULT_PROVIDERS);
    this.entries = list.flatMap((p) => (env[p.keyEnv] ? p.models.map((m) => ({ provider: p.name, url: p.url, api: p.api || "openai", key: env[p.keyEnv], model: m.id, apiModel: m.apiModel ?? null, family: m.family, role: m.role ?? null, shadowOnly: !!m.shadowOnly, timeoutMs: p.timeoutMs ?? null, maxTokens: m.maxTokens ?? p.maxTokens ?? null, retryTokens: m.retryTokens ?? null, systemHint: m.systemHint ?? null, extra: m.extra ?? null, json: m.json ?? p.json ?? true, fallback: m.fallback ?? null })) : []));
    this.fetch = f; this.timeoutMs = timeoutMs; this.failed = new Set(); this.log = [];
    this.spacingMs = spacingMs || {}; this.nextSlot = {}; this.sleep = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }
  // modèles qui comptent dans les décisions (les modèles « ombre » sont à part : shadowModels)
  available() { return this.entries.filter((e) => !e.shadowOnly).map(({ provider, model, family, role }) => ({ provider, model, family, role })); }
  shadowModels() { return this.entries.filter((e) => e.shadowOnly).map(({ provider, model, family }) => ({ provider, model, family })); }
  // modèles classables (votants possibles, modèles ombre compris ; arbitres exclus), une ligne par identifiant
  rankable() {
    const seen = new Set();
    return this.entries.filter((e) => canVote(e) && !seen.has(e.model) && seen.add(e.model)).map(({ provider, model, family, shadowOnly }) => ({ provider, model, family, shadowOnly }));
  }

  // Requête « chat completions » (OpenAI). max_tokens : 4 000 par défaut (marge pour les modèles qui raisonnent avant de
  // répondre, comme gpt-oss), réglable par fournisseur (DeepSeek : 8 000).
  // extra : champs propres au modèle (reasoning_effort, routage « models » d'openrouter/free), retirés si le serveur les refuse
  // json : mode JSON demandé ; jamais pour un modèle marqué json: false. Avec response_format, l'API DeepSeek exige le mot
  // « json » dans les messages (sinon content revient vide) : une consigne est ajoutée au message système s'il manque.
  // model : identifiant envoyé (alias de repli), e.model par défaut.
  // systemHint : consigne propre au modèle, ajoutée à la fin du message système (deepseek-v4-pro : raisonnement court)
  // maxTokens : budget de cette requête (e.maxTokens par défaut ; relance à e.retryTokens après un raisonnement débordant)
  request(e, messages, json, extra = true, model = e.apiModel ?? e.model, maxTokens = e.maxTokens) {
    const useJson = json && e.json !== false;
    let msgs = messages;
    if (e.systemHint) {
      const i = msgs.findIndex((m) => m.role === "system");
      msgs = i >= 0 ? msgs.map((m, k) => (k === i ? { ...m, content: `${m.content}\n${e.systemHint}` } : m)) : [{ role: "system", content: e.systemHint }, ...msgs];
    }
    if (useJson && !msgs.some((m) => /json/i.test(String(m.content ?? "")))) {
      const i = msgs.findIndex((m) => m.role === "system"), hint = "Answer with a single valid JSON object.";
      msgs = i >= 0 ? msgs.map((m, k) => (k === i ? { ...m, content: `${m.content}\n${hint}` } : m)) : [{ role: "system", content: hint }, ...msgs];
    }
    return { url: e.url, headers: { "content-type": "application/json", authorization: `Bearer ${e.key}` },
      body: { model, messages: msgs, temperature: 0.2, max_tokens: maxTokens ?? 4000, ...(useJson ? { response_format: { type: "json_object" } } : {}), ...(extra && e.extra ? e.extra : {}) } };
  }
  // texte de la réponse ; content vide → repli sur le raisonnement (reasoning_content de DeepSeek, reasoning de Groq) s'il
  // contient un objet JSON
  static textOf(e, body) {
    const m = body?.choices?.[0]?.message || {};
    if (typeof m.content === "string" && m.content.trim()) return m.content;
    const r = [m.reasoning_content, m.reasoning].find((x) => typeof x === "string" && /\{[\s\S]*\}/.test(x));
    return r ?? m.content;
  }

  // Réserve le prochain créneau d'envoi vers l'hôte de e (appels parallèles décalés de spacingMs)
  async throttle(e) {
    const host = Object.keys(this.spacingMs).find((h) => String(e.url).includes(h));
    if (!host) return 0;
    const now = Date.now(), at = Math.max(now, this.nextSlot[host] ?? 0);
    this.nextSlot[host] = at + this.spacingMs[host];
    if (at > now) await this.sleep(at - now);
    return at - now;
  }

  async call(e, messages) {
    const model0 = e.apiModel ?? e.model;
    let model = model0, budget = e.maxTokens, json0 = true, extra0 = true;
    const send = async (json, extra = true) => { json0 = json; extra0 = extra; const q = this.request(e, messages, json, extra, model, budget); await this.throttle(e);
      const r = await this.fetch(q.url, { method: "POST", signal: AbortSignal.timeout(e.timeoutMs ?? this.timeoutMs), headers: q.headers, body: JSON.stringify(q.body) });
      return { r, raw: await r.text() }; };
    const unknownModel = ({ r, raw }) => r.status === 404 || (r.status === 400 && /model.{0,40}(not.?exist|not.?found|unknown|invalid|does not)|(invalid|unknown).{0,20}model/i.test(raw));
    let res = await send(true);
    const exhausted = ({ r, raw }) => { if (!r.ok) return false; try { const b = JSON.parse(raw); return b?.choices?.[0]?.finish_reason === "length" && !LLMRouter.textOf(e, b); } catch { return false; } };
    // identifiant refusé (modèle renommé) : alias de repli (deepseek-chat, deepseek-reasoner)
    if (unknownModel(res) && e.fallback) { model = e.fallback; res = await send(true); }
    if (res.r.status === 400 && e.extra) res = await send(true, false);                 // option propre au modèle refusée : sans elle
    if (res.r.status === 400 && e.json !== false) res = await send(false, false);       // certains modèles gratuits refusent le mode JSON
    // raisonnement qui a consommé tout le budget sans rien émettre : une relance, budget relevé (e.retryTokens)
    e.retried = null;
    if (e.retryTokens > (budget ?? 4000) && exhausted(res)) { e.retried = { from: budget, to: e.retryTokens }; budget = e.retryTokens; res = await send(json0, extra0); }
    const { r, raw } = res, excerpt = raw.replace(/\s+/g, " ").trim().slice(0, 200), via = model !== model0 ? ` (repli ${model})` : "";
    // le début du corps dit pourquoi (modèle retiré ou renommé, quota, clé…), au lieu d'un simple code HTTP
    if (!r.ok) throw new Error(`HTTP ${r.status}${via} : ${excerpt || "(corps vide)"}`);
    let body;
    try { body = JSON.parse(raw); } catch { throw new Error(`réponse non JSON (HTTP ${r.status}) : ${excerpt || "(corps vide)"}`); }
    const text = LLMRouter.textOf(e, body);
    const fin = body?.choices?.[0]?.finish_reason;
    if (!text) throw new Error(fin === "length" ? `réponse tronquée (finish_reason length, max_tokens ${budget ?? 4000} épuisé par le raisonnement${e.retried ? `, après relance à ${budget}` : ""})${via}` : `réponse sans contenu${fin ? ` (finish_reason ${fin})` : ""}${via} : ${excerpt}`);
    if (via) e.resolvedModel = model;
    e.salvaged = null;
    // JSON coupé par max_tokens : votes complets (objets déjà fermés) récupérés avant la coupure ; le vote en cours est perdu.
    // Avant extractJson, qui ne rendrait que le premier vote fermé.
    if (fin === "length") {
      const part = salvageJson(text);
      if (part) { e.salvaged = part.votes.length; return part; }
    }
    try { return extractJson(text); }
    catch (err) { throw fin === "length" ? new Error(`réponse tronquée (finish_reason length, max_tokens ${budget ?? 4000}) : ${err.message}${via}`) : err; }
  }

  // Obtient n réponses valides de familles distinctes. validate(json) → { ok, value?, error? }.
  // Les appels d'une vague partent en parallèle ; un échec (réseau, limite, JSON invalide) passe au modèle suivant.
  // role : "voter" ou "arbiter" (les modèles sans rôle servent aux deux) ; les modèles shadowOnly n'y sont jamais.
  // prefer : identifiants de modèles dans l'ordre voulu (classement dynamique), les autres suivent dans l'ordre par défaut ;
  // exclude : modèles à ne pas interroger ici.
  async collect(n, messages, validate, { excludeFamilies = [], role = null, prefer = null, exclude = [] } = {}) {
    const used = new Set(excludeFamilies), results = [], errors = [], skip = new Set(exclude);
    const rank = (e) => { const i = prefer ? prefer.indexOf(e.model) : -1; return i < 0 ? Infinity : i; };
    const queue = this.entries.filter((e) => !e.shadowOnly && !skip.has(e.model) && hasRole(e, role) && !this.failed.has(e.provider + "/" + e.model))
      .map((e, i) => [e, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([e]) => e);
    while (results.length < n) {
      const wave = [];
      for (const e of queue) {
        if (wave.length >= n - results.length) break;
        if (used.has(e.family) || wave.some((w) => w.family === e.family) || e.tried) continue;
        wave.push(e);
      }
      if (!wave.length) break;
      const out = await Promise.all(wave.map(async (e) => {
        e.tried = true;
        const t0 = Date.now();
        try {
          const v = validate(await this.call(e, messages));
          this.log.push({ provider: e.provider, model: e.model, ms: Date.now() - t0, ok: v.ok, error: v.ok ? null : v.error, ...(e.salvaged ? { salvaged: e.salvaged } : {}), ...(e.retried ? { retried: e.retried } : {}) });
          return v.ok ? { e, value: v.value } : { e, error: `réponse invalide : ${v.error}` };
        } catch (err) {
          this.failed.add(e.provider + "/" + e.model);
          this.log.push({ provider: e.provider, model: e.model, ms: Date.now() - t0, ok: false, error: String(err.message || err) });
          return { e, error: String(err.message || err) };
        }
      }));
      for (const o of out) {
        if (o.value !== undefined && !used.has(o.e.family)) { used.add(o.e.family); results.push({ provider: o.e.provider, model: o.e.model, family: o.e.family, value: o.value, ...(o.e.resolvedModel ? { resolved: o.e.resolvedModel } : {}) }); }
        else if (o.error) errors.push(`${o.e.provider}/${o.e.model} : ${o.error}`);
      }
    }
    for (const e of queue) delete e.tried;
    return { results, errors };
  }

  // Vote : tous les modèles décisionnels (non shadowOnly, rôle votant) en parallèle, sans contrainte de famille ni de nombre.
  // prefer : ordre d'affichage / d'enregistrement (classement). → { results: [{ provider, model, family, value }], errors }
  // alsoRoles : rôles admis en plus pour ce vote (ex. « signal-voter » quand le dossier a un candidat)
  async collectAll(messages, validate, { role = "voter", prefer = null, alsoRoles = [] } = {}) {
    const rank = (e) => { const i = prefer ? prefer.indexOf(e.model) : -1; return i < 0 ? Infinity : i; };
    const seen = new Set(), list = this.entries.filter((e) => !e.shadowOnly && (hasRole(e, role) || alsoRoles.some((r) => hasRole(e, r) && e.role)) && !this.failed.has(e.provider + "/" + e.model) && !seen.has(e.model) && seen.add(e.model))
      .map((e, i) => [e, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([e]) => e);
    const out = await Promise.all(list.map(async (e) => {
      const t0 = Date.now();
      try {
        const v = validate(await this.call(e, messages));
        this.log.push({ provider: e.provider, model: e.model, ms: Date.now() - t0, ok: v.ok, error: v.ok ? null : v.error, ...(e.salvaged ? { salvaged: e.salvaged } : {}), ...(e.retried ? { retried: e.retried } : {}) });
        return v.ok ? { e, value: v.value } : { e, error: `réponse invalide : ${v.error}` };
      } catch (err) {
        this.failed.add(e.provider + "/" + e.model);
        this.log.push({ provider: e.provider, model: e.model, ms: Date.now() - t0, ok: false, error: String(err.message || err) });
        return { e, error: String(err.message || err) };
      }
    }));
    return { results: out.filter((o) => o.value !== undefined).map((o) => ({ provider: o.e.provider, model: o.e.model, family: o.e.family, value: o.value })),
      errors: out.filter((o) => o.error).map((o) => `${o.e.provider}/${o.e.model} : ${o.error}`) };
  }

  // Modèles « ombre » (poids nul) : tous interrogés en parallèle, sans contrainte de famille. Leurs réponses servent
  // uniquement au PnL contrefactuel par modèle. extra : modèles décisionnels à interroger aussi en ombre (poids nul).
  async collectShadow(messages, validate, { extra = [] } = {}) {
    const list = this.entries.filter((e) => (e.shadowOnly || extra.includes(e.model)) && !this.failed.has(e.provider + "/" + e.model)), results = [], errors = [];
    await Promise.all(list.map(async (e) => {
      const t0 = Date.now();
      try {
        const v = validate(await this.call(e, messages));
        this.log.push({ provider: e.provider, model: e.model, ms: Date.now() - t0, ok: v.ok, error: v.ok ? null : v.error, shadowOnly: true });
        if (v.ok) results.push({ provider: e.provider, model: e.model, family: e.family, value: v.value, shadowOnly: true, ...(e.shadowOnly ? {} : { probe: true }) });
        else errors.push(`${e.provider}/${e.model} : réponse invalide : ${v.error}`);
      } catch (err) {
        this.failed.add(e.provider + "/" + e.model);
        this.log.push({ provider: e.provider, model: e.model, ms: Date.now() - t0, ok: false, error: String(err.message || err), shadowOnly: true });
        errors.push(`${e.provider}/${e.model} : ${err.message || err}`);
      }
    }));
    return { results, errors };
  }
}

/* ---------------- Meta-Ensemble : panel LLM + champions de la Division 3 (league_engine.mjs) ---------------- */
// Le panel LLM garde 65 % du poids ; les champions actifs de D3 se partagent 35 %, au prorata de leur PSR multiplié par un
// bonus d'orthogonalité (jusqu'à +50 % quand leur signal penche contre le biais directionnel net du portefeuille).
// Sans champion en D3, les LLM gardent 100 % : rien n'est bloqué. Le mélange porte sur la conviction des ouvertures
// Hyperliquid à un seul actif : conviction = w_LLM × conviction des LLM + w_D3 × (50 + 50 × accord des champions).
// Les champions qui ne couvrent pas l'actif ne comptent pas (leur part revient aux LLM). Sous la conviction minimale (60),
// l'ouverture est écartée. Le moteur de risque s'applique ensuite comme toujours (délai de 8 h, stop 2 × ATR, panier
// corrélé, freins de drawdown).
export const META = Object.freeze({ llmWeight: 0.65, d3Weight: 0.35, orthBonus: 0.5, minConviction: 60 });

// Biais directionnel net des positions Hyperliquid (−1 tout short, +1 tout long), pondéré par le notionnel d'entrée.
export function portfolioBias(portfolio) {
  let net = 0, gross = 0;
  for (const q of portfolio?.positions || []) if (q.venue === "hl") { const n = Math.abs(q.entryUsd ?? q.size * q.entryPx ?? 0); net += (q.side === "long" ? 1 : -1) * n; gross += n; }
  return gross > 0 ? net / gross : 0;
}

// champions : [{ id, psr, signals: { TICKER: score }, regimeMult?, family? }] → { llm, d3, champions: [{ id, weight, psr, orth, lean, regimeMult }] }
// regimeMult (regime_agent.familyWeight) : 0 coupe le champion (poids 0), 0,5 l'atténue, 1,25 le favorise face aux autres.
// Tous coupés : les LLM reprennent 100 %.
export function metaWeights(champions = [], portfolio = null, cfg = META) {
  if (!champions.length) return { llm: 1, d3: 0, bias: r4(portfolioBias(portfolio)), champions: [] };
  const B = portfolioBias(portfolio);
  const rows = champions.map((c) => {
    const vals = Object.values(c.signals || {}), lean = vals.length ? vals.reduce((a, b) => a + Math.sign(b), 0) / vals.length : 0;
    const orth = 1 + cfg.orthBonus * Math.max(0, -lean * B), mult = c.regimeMult ?? 1;
    return { id: c.id, name: c.name, family: c.family ?? null, psr: c.psr ?? 0, lean: r4(lean), orth: r4(orth), regimeMult: mult, raw: Math.max(c.psr ?? 0, 0.01) * orth * mult };
  });
  const tot = rows.reduce((a, r) => a + r.raw, 0);
  if (!(tot > 0)) return { llm: 1, d3: 0, bias: r4(B), champions: rows.map(({ raw, ...r }) => ({ ...r, weight: 0 })) };
  return { llm: cfg.llmWeight, d3: cfg.d3Weight, bias: r4(B), champions: rows.map(({ raw, ...r }) => ({ ...r, weight: r4((cfg.d3Weight * raw) / tot) })) };
}

// Mélange la conviction des décisions OPEN. tickerOf(coin) → ticker suivi par les ligues (ou undefined).
// → { decisions (gardées), vetoed: [{ id, reason }], mixed: [{ id, llm, d3, wLLM, wD3, conviction, champions }] }
export function mixDecisions(decisions, dossier, champions, weights, { tickerOf = (c) => c, cfg = META } = {}) {
  const out = [], vetoed = [], mixed = [];
  const W = Object.fromEntries((weights?.champions || []).map((c) => [c.id, c.weight]));
  for (const d of decisions) {
    const c = d.action === "OPEN" ? dossier.candidates.find((x) => x.id === d.id) : null;
    const T = c && c.venue === "hl" && c.type !== "pair" ? tickerOf(c.coin) : undefined;
    const cover = T ? champions.filter((h) => h.signals?.[T] != null && W[h.id] > 0) : [];
    if (!cover.length || d.conviction == null) { out.push(d); continue; }
    const dir = c.side === "long" ? 1 : -1, wD3 = cover.reduce((a, h) => a + W[h.id], 0);
    const agree = cover.reduce((a, h) => a + W[h.id] * Math.max(-1, Math.min(1, h.signals[T] * dir)), 0) / wD3;
    const cD3 = 50 + 50 * agree, conviction = Math.round((1 - wD3) * d.conviction + wD3 * cD3);
    const rec = { id: d.id, llm: d.conviction, d3: r4(cD3), wLLM: r4(1 - wD3), wD3: r4(wD3), conviction, champions: cover.map((h) => ({ id: h.id, signal: h.signals[T], weight: W[h.id] })) };
    mixed.push(rec);
    if (conviction < cfg.minConviction) { vetoed.push({ id: d.id, reason: `meta-ensemble : conviction ${conviction} < ${cfg.minConviction} (LLM ${d.conviction}, champions D3 ${Math.round(cD3)})` }); continue; }
    out.push({ ...d, conviction, via: `${d.via} + D3` });
  }
  return { decisions: out, vetoed, mixed };
}
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
