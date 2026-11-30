// Validation stricte des réponses des LLM (SPEC §4), sans dépendance.
// Une réponse qui ne respecte pas le schéma compte comme une absence de réponse.

export const ACTIONS = Object.freeze(["OPEN", "REJECT", "HOLD", "CLOSE"]);
const VOTE_KEYS = ["candidate_id", "action", "conviction", "invalidation_condition", "horizon_hours", "cited_risk_metric"];
const ARB_KEYS = ["candidate_id", "action", "conviction", "reason", "cited_metric"];

// Extrait le premier objet ou tableau JSON d'un texte (bloc ```json, texte autour, balises <think>…).
// Tolérant aux habillages fréquents (mistral-small, qwen3-235b…) : raisonnement <think>…</think> (ou seulement la balise
// de fin), blocs markdown (```json, ```JSON, ``` sans langage, plusieurs blocs dont un seul en JSON), texte avant et
// après l'objet, accolades dans la prose avant l'objet, virgules finales.
const balanced = (body, start) => {
  const open = body[start], close = open === "{" ? "}" : "]";
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return body.slice(start, i + 1);
  }
  return null;
};
const parseLoose = (t) => { try { return { ok: true, v: JSON.parse(t) }; } catch {} try { return { ok: true, v: JSON.parse(t.replace(/,\s*([}\]])/g, "$1")) }; } catch {} return { ok: false }; };
export function extractJson(text) {
  if (text && typeof text === "object") return text;
  let s = String(text ?? "").replace(/^\uFEFF/, "").replace(/<think>[\s\S]*?<\/think>/gi, "");
  if (/<\/think>/i.test(s)) s = s.slice(s.search(/<\/think>/i) + 8);   // balise ouvrante absente
  const fences = [...s.matchAll(/```[a-zA-Z]*\s*([\s\S]*?)```/g)].map((m) => m[1]);
  let incomplete = false;
  for (const body of [...fences, s]) {
    const whole = parseLoose(body.trim());
    if (whole.ok && whole.v && typeof whole.v === "object") return whole.v;
    // chaque « { » ou « [ » candidat, dans l'ordre : le premier bloc équilibré qui se lit est retenu
    for (let i = body.search(/[{[]/); i >= 0 && i < body.length; i = body.slice(i + 1).search(/[{[]/) < 0 ? -1 : i + 1 + body.slice(i + 1).search(/[{[]/)) {
      const chunk = balanced(body, i);
      if (!chunk) { incomplete = true; continue; }
      const r = parseLoose(chunk);
      if (r.ok && r.v && typeof r.v === "object") return r.v;
    }
  }
  throw new Error(incomplete ? "JSON incomplet dans la réponse" : "aucun JSON dans la réponse");
}

// Bulletin coupé par max_tokens (« réponse tronquée ») : récupère les votes COMPLETS du tableau « votes » (ou
// « decisions », ou un tableau nu d'objets) déjà fermés avant la coupure ; le vote en cours d'écriture est abandonné.
// Raisonnement <think> non refermé : rien n'est récupéré (pas de JSON final). → { votes: [...], truncated: true } ou null
export function salvageJson(text) {
  let s = String(text ?? "").replace(/^﻿/, "").replace(/<think>[\s\S]*?<\/think>/gi, "");
  if (/<\/think>/i.test(s)) s = s.slice(s.search(/<\/think>/i) + 8);
  if (/<think>/i.test(s)) s = s.slice(0, s.search(/<think>/i));
  const key = s.search(/"(?:votes|decisions)"\s*:\s*\[/);
  const start = key >= 0 ? s.indexOf("[", key) : s.search(/\[\s*\{/);
  if (start < 0) return null;
  const votes = [];
  for (let i = start + 1; i < s.length;) {
    const c = s[i];
    if (/\s|,/.test(c)) { i++; continue; }
    if (c !== "{") break;                       // « ] » (tableau complet) ou texte inattendu
    const chunk = balanced(s, i);
    if (!chunk) break;                          // objet coupé : fin de la récupération
    const r = parseLoose(chunk);
    if (r.ok && r.v && typeof r.v === "object" && !Array.isArray(r.v)) votes.push(r.v);
    i += chunk.length;
  }
  return votes.length ? { votes, truncated: true } : null;
}

const isStr = (x, max) => typeof x === "string" && x.trim().length > 0 && x.length <= max;
const isNum = (x, a, b) => typeof x === "number" && Number.isFinite(x) && x >= a && x <= b;
function exactKeys(o, keys, optional = []) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return "pas un objet";
  const extra = Object.keys(o).filter((k) => !keys.includes(k) && !optional.includes(k)), missing = keys.filter((k) => !(k in o));
  return missing.length ? `champ manquant : ${missing.join(", ")}` : extra.length ? `champ inconnu : ${extra.join(", ")}` : null;
}

// ids : identifiants autorisés (candidats du dossier et positions ouvertes)
// Normalisation d'un vote JSON valide mais incomplet : alias de noms (camelCase, horizonHours, candidateId…), action en
// majuscules, nombres en texte, champs secondaires absents → valeurs par défaut sûres, champs inconnus retirés. Le vote
// n'est rejeté que si l'essentiel manque (candidate_id, action, conviction). → { vote, normalized: [champs complétés] }
export const VOTE_DEFAULTS = Object.freeze({ horizon_hours: 24, invalidation_condition: "Invalidation non précisée par le modèle : stop ATR du moteur de risque",
  cited_risk_metric: "non citée", reason: "Décision consensus normalisée" });
const ALIASES = { candidateId: "candidate_id", candidate: "candidate_id", id: "candidate_id", horizonHours: "horizon_hours", horizon: "horizon_hours", horizon_h: "horizon_hours",
  invalidation: "invalidation_condition", invalidationCondition: "invalidation_condition", citedRiskMetric: "cited_risk_metric", cited_metric: "cited_risk_metric", risk_metric: "cited_risk_metric",
  decision: "action", confidence: "conviction" };
export function normalizeVote(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { vote: raw, normalized: [] };
  const v = {}, normalized = [];
  for (const [k, x] of Object.entries(raw)) { const key = ALIASES[k] ?? k; if (VOTE_KEYS.includes(key) || key === "reason") { if (!(key in v)) v[key] = x; if (key !== k) normalized.push(`${k}→${key}`); } else normalized.push(`-${k}`); }
  if (typeof v.action === "string") v.action = v.action.trim().toUpperCase();
  if (typeof v.conviction === "string" && v.conviction.trim() !== "" && Number.isFinite(Number(v.conviction))) v.conviction = Number(v.conviction);
  if (typeof v.horizon_hours === "string" && Number.isFinite(Number(v.horizon_hours))) v.horizon_hours = Number(v.horizon_hours);
  if (typeof v.horizon_hours === "number" && Number.isFinite(v.horizon_hours)) v.horizon_hours = Math.min(2160, Math.max(1, Math.round(v.horizon_hours)));
  for (const [k, d] of Object.entries(VOTE_DEFAULTS)) {
    const bad = k === "horizon_hours" ? !isNum(v[k], 1, 2160) : !isStr(v[k], k === "invalidation_condition" ? 400 : 300);
    if (bad) { v[k] = d; if (k !== "reason") normalized.push(k); }   // reason reste facultatif : complété sans signalement
  }
  if (typeof v.invalidation_condition === "string") v.invalidation_condition = v.invalidation_condition.slice(0, 400);
  if (typeof v.cited_risk_metric === "string") v.cited_risk_metric = v.cited_risk_metric.slice(0, 300);
  return { vote: v, normalized };
}

export function validateVote(raw, ids) {
  const { vote: v0, normalized } = normalizeVote(raw);
  let v = v0;
  for (const k of ["candidate_id", "action", "conviction"]) if (!v || typeof v !== "object" || !(k in v)) return { ok: false, error: `champ manquant : ${k}` };
  const k = exactKeys(v, VOTE_KEYS, ["reason"]);
  if (k) return { ok: false, error: k };
  // reason (facultatif) : justification courte en français, reprise dans la colonne « Avis / Raison » ; tronquée, jamais bloquante
  if (v.reason != null) v = { ...v, reason: String(v.reason).replace(/\s+/g, " ").trim().slice(0, 200) };
  if (!ids.includes(v.candidate_id)) return { ok: false, error: `candidate_id inconnu : ${v.candidate_id}` };
  if (!ACTIONS.includes(v.action)) return { ok: false, error: `action invalide : ${v.action}` };
  if (!isNum(v.conviction, 0, 100)) return { ok: false, error: "conviction hors de 0 – 100" };
  if (!isStr(v.invalidation_condition, 400)) return { ok: false, error: "invalidation_condition vide ou trop longue" };
  if (!isNum(v.horizon_hours, 1, 2160)) return { ok: false, error: "horizon_hours hors de 1 – 2160" };
  if (!isStr(v.cited_risk_metric, 300)) return { ok: false, error: "cited_risk_metric vide ou trop long" };
  return { ok: true, vote: { ...v, conviction: Math.round(v.conviction), ...(normalized.length ? { normalized } : {}) } };
}

// Bulletin d'un modèle : { "votes": [ … ] } (un tableau seul ou un vote seul sont aussi acceptés). Un id voté deux fois : le premier compte.
export function validateBallot(obj, ids) {
  // « votes », ou « decisions » (alias fréquent), ou un vote seul
  const list = Array.isArray(obj) ? obj : Array.isArray(obj?.votes) ? obj.votes : Array.isArray(obj?.decisions) ? obj.decisions
    : obj && typeof obj === "object" && ("candidate_id" in obj || "candidateId" in obj) ? [obj] : null;
  if (!list) return { ok: false, votes: [], errors: ["format : { \"votes\": [ … ] } attendu"] };
  const votes = [], errors = [], seen = new Set();
  for (const v of list) {
    const r = validateVote(v, ids);
    if (!r.ok) { errors.push(r.error); continue; }
    if (seen.has(r.vote.candidate_id)) { errors.push(`vote en double : ${r.vote.candidate_id}`); continue; }
    seen.add(r.vote.candidate_id); votes.push(r.vote);
  }
  return { ok: votes.length > 0, votes, errors };
}

export function validateArbiter(o, id) {
  const k = exactKeys(o, ARB_KEYS);
  if (k) return { ok: false, error: k };
  if (o.candidate_id !== id) return { ok: false, error: "candidate_id différent du dossier arbitré" };
  if (o.action !== "OPEN" && o.action !== "REJECT") return { ok: false, error: "action OPEN ou REJECT attendue" };
  if (!isNum(o.conviction, 0, 100)) return { ok: false, error: "conviction hors de 0 – 100" };
  if (!isStr(o.reason, 600) || !isStr(o.cited_metric, 300)) return { ok: false, error: "reason ou cited_metric vide" };
  return { ok: true, value: { ...o, conviction: Math.round(o.conviction) } };
}

/* ---------- citation d'une métrique du dossier ---------- */

export function flattenMetrics(m, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(m || {})) {
    if (v && typeof v === "object" && !Array.isArray(v)) out.push(...flattenMetrics(v, prefix + k + "."));
    else if (typeof v === "number" && Number.isFinite(v)) out.push([prefix + k, v]);
  }
  return out;
}

const numbersIn = (text) => [...String(text).matchAll(/-?\d+(?:[.,]\d+)?(?:e-?\d+)?/gi)].map((x) => Number(x[0].replace(",", "."))).filter(Number.isFinite);
const near = (a, b) => Math.abs(a - b) <= Math.max(1e-6, 0.02 * Math.abs(b));

// Valide si le texte nomme une métrique du dossier ET donne sa valeur (tolérance 2 %, ou en pourcentage).
export function checkCitation(text, metrics) {
  const t = String(text || "").toLowerCase(), nums = numbersIn(t);
  for (const [path, v] of flattenMetrics(metrics)) {
    const key = path.split(".").at(-1).toLowerCase();
    if (!(t.includes(key) || t.includes(key.replace(/_/g, " ")) || t.includes(path.toLowerCase()))) continue;
    if (nums.some((n) => near(n, v) || near(n, v * 100))) return { ok: true, key: path, value: v };
  }
  return { ok: false, key: null, value: null };
}
