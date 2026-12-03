// Brique 4 · 4ᵉ siège décorrélé « Contrarian Red-Team Voter » (deepseek-chat ≤ 180 tokens + secours pur-maths 0 $).
import { test } from "node:test";
import assert from "node:assert/strict";
import { runCritic, mathCritic, mathCriticVote, parseCritic, criticDossier, compactAnswerTokens, CRITIC_PROMPT, CRITIC_CFG, CRITIC_SEAT } from "../../lib/paper/adversarial.mjs";
import { LLMRouter, CRITIC_MODEL, CRITIC_TOKENS } from "../../lib/paper/router.mjs";
import { decide, tallyCandidate, SYSTEM_PROMPT } from "../../lib/paper/decision.mjs";
import { CONFIG } from "../../lib/paper/config.mjs";
import { initialPortfolio } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 11, 3, 20), iso = (t) => new Date(t).toISOString();
const hot = { id: "hl:BTC", venue: "hl", type: "whale", coin: "BTC", side: "long", score: 80, metrics: { score: 80, range_pos_7d: 0.91, hurst: 0.6, funding_apr: 0.05, trend_regime: "up" } };
const clean = { id: "hl:ETH", venue: "hl", type: "whale", coin: "ETH", side: "long", score: 70, metrics: { score: 70, range_pos_7d: 0.5, hurst: 0.62, trap_score: 0.05, funding_apr: 0.03, trend_regime: "up" } };
const pm = { id: "pm:abc:Yes", venue: "pm", type: "cross_venue", outcome: "Yes", title: "BTC above 100k?", metrics: { price: 0.9, confidence: 0.8, z_score: 2.4, days_to_end: 5, liquidity_usd: 20000 } };

/* ---------------- format compact ≤ 180 tokens ---------------- */

test("critique : réponse compacte d'un dossier plein (8 candidats) ≤ 180 tokens ; appel deepseek-chat, max_tokens 180, persona sans le dossier du panel", async () => {
  assert.equal(CRITIC_TOKENS, 180);
  assert.ok(compactAnswerTokens(CRITIC_CFG.maxCandidates) <= CRITIC_TOKENS, `${compactAnswerTokens(CRITIC_CFG.maxCandidates)} tokens`);
  const bodies = [];
  const fetch = async (url, init) => { const b = JSON.parse(init.body); bodies.push(b);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ v: [["c1", "R", 82, "range_pos_7d = 0.91"], ["c2", "O", 60, "range_pos_7d = 0.5"]] }) } }] }), { status: 200 }); };
  const router = new LLMRouter({ env: { DEEPSEEK_API_KEY: "d" }, fetch });
  const { ballot, error } = await runCritic({ router, candidates: [hot, clean], regime: { regime: "DISPERSION" } });
  assert.equal(error, null);
  assert.equal(bodies.length, 1);                                                      // un seul appel, rôle « critic » seulement
  assert.equal(bodies[0].model, "deepseek-chat"); assert.equal(bodies[0].max_tokens, 180);
  const [sys, user] = bodies[0].messages;
  assert.equal(sys.content, CRITIC_PROMPT); assert.match(sys.content, /Devil's Advocate/); assert.notEqual(sys.content, SYSTEM_PROMPT);
  assert.ok(!/open_positions|positions/.test(user.content));                         // candidats seulement
  assert.deepEqual(JSON.parse(user.content).candidates.map((c) => c.k), ["c1", "c2"]);  // clés courtes
  assert.equal(ballot.engine, "llm"); assert.equal(ballot.model, CRITIC_MODEL); assert.equal(ballot.family, "deepseek-adversarial");
  assert.deepEqual(ballot.votes.map((v) => [v.candidate_id, v.action, v.critic, v.engine]), [["hl:BTC", "REJECT", true, "llm"], ["hl:ETH", "OPEN", true, "llm"]]);
});

test("critique : parseCritic écarte clés inconnues, doublons et lignes mal formées", () => {
  const keys = { c1: "a", c2: "b" };
  const p = parseCritic({ v: [["c1", "R", 90, "price = 0.9"], ["c1", "O", 50, "x"], ["c9", "O", 50, "x"], ["c2"], ["c2", "Z", 50, "x"]] }, keys);
  assert.ok(p.ok); assert.deepEqual(p.votes.map((v) => [v.candidate_id, v.action]), [["a", "REJECT"]]);
  assert.equal(parseCritic({ votes: [] }, keys).ok, false);
});

/* ---------------- secours pur-maths ---------------- */

test("critique pur-maths : sans clé DeepSeek ou si l'appel échoue, le siège vote quand même (math_critic) ; réponse partielle → mixte", async () => {
  const none = await runCritic({ router: new LLMRouter({ env: {} }), candidates: [hot, clean] });
  assert.equal(none.error, null); assert.equal(none.ballot.engine, "math_critic"); assert.equal(none.ballot.votes.length, 2);
  const noRouter = await runCritic({ candidates: [hot] });
  assert.equal(noRouter.ballot.engine, "math_critic");
  const down = await runCritic({ router: new LLMRouter({ env: { DEEPSEEK_API_KEY: "d" }, fetch: async () => new Response("boom", { status: 500 }) }), candidates: [hot, clean] });
  assert.ok(down.error); assert.equal(down.ballot.engine, "math_critic");
  assert.deepEqual(down.ballot.votes.map((v) => v.engine), ["math_critic", "math_critic"]);
  const partial = await runCritic({ router: new LLMRouter({ env: { DEEPSEEK_API_KEY: "d" },
    fetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ v: [["c1", "R", 80, "range_pos_7d = 0.91"]] }) } }] }), { status: 200 }) }), candidates: [hot, clean] });
  assert.equal(partial.ballot.engine, "mixte");
  assert.deepEqual(partial.ballot.votes.map((v) => [v.candidate_id, v.engine]), [["hl:BTC", "llm"], ["hl:ETH", "math_critic"]]);
  assert.deepEqual(await runCritic({ candidates: [] }), { ballot: null, error: null });
});

test("critique pur-maths : règles range_pos_7d, trap_score, funding_apr, hurst, Polymarket et paires", () => {
  const v = (metrics, extra = {}) => mathCriticVote({ venue: "hl", side: "long", ...extra, metrics });
  assert.deepEqual([v({ range_pos_7d: 0.91 }).action, v({ range_pos_7d: 0.91 }).cited], ["REJECT", "range_pos_7d = 0.91"]);
  assert.equal(v({ range_pos_7d: 0.1 }, { side: "short" }).action, "REJECT");               // vente en bas de range
  assert.deepEqual([v({ trap_score: -0.6, range_pos_7d: 0.5 }).action, v({ trap_score: -0.6 }).cited], ["REJECT", "trap_score = -0.6"]);
  assert.equal(v({ trap_score: 0.6 }, { side: "short" }).action, "REJECT");                 // squeeze contre un short
  assert.deepEqual([v({ funding_apr: 0.4, range_pos_7d: 0.5 }).action, v({ funding_apr: 0.4, range_pos_7d: 0.5 }).cited], ["REJECT", "funding_apr = 0.4"]);
  assert.deepEqual([v({ range_pos_7d: 0.5, hurst: 0.5, trend_regime: "up" }).action, v({ range_pos_7d: 0.5, hurst: 0.5 }).cited], ["HOLD", "hurst = 0.5"]);
  assert.equal(mathCriticVote(clean).action, "OPEN");                                       // seulement si irréprochable
  assert.deepEqual([mathCriticVote(pm).action, mathCriticVote(pm).cited], ["REJECT", "price = 0.9"]);
  assert.equal(mathCriticVote({ ...pm, metrics: { ...pm.metrics, price: 0.55, liquidity_usd: 1000 } }).cited, "liquidity_usd = 1000");
  assert.equal(mathCriticVote({ ...pm, metrics: { ...pm.metrics, price: 0.55 } }).action, "OPEN");
  assert.equal(mathCriticVote({ type: "pair", metrics: { rho_30d: 0.4 } }).action, "REJECT");
  // votes au format du panel, marqués critic / math_critic
  const [a] = mathCritic([hot]);
  assert.deepEqual([a.candidate_id, a.action, a.critic, a.engine, a.cited_risk_metric], ["hl:BTC", "REJECT", true, "math_critic", "range_pos_7d = 0.91"]);
});

/* ---------------- décorrélation contrarienne dans le dépouillement ---------------- */

const vote = (id, action, model, extra = {}) => ({ candidate_id: id, action, conviction: 70, model, weight: 0.25, valid: true, citation_ok: true, cited_risk_metric: "range_pos_7d = 0.91", ...extra });
const crit = (id, action) => vote(id, action, CRITIC_MODEL, { critic: true });

test("dépouillement : le critique compte dans la part pondérée, pas dans le quorum ; il ne rouvre jamais un rejet du panel", () => {
  const id = "x";
  // 3 OPEN du panel + critique REJECT → 75 % : ouverture à la majorité pondérée (plus d'unanimité automatique)
  const t3 = tallyCandidate(id, [vote(id, "OPEN", "a"), vote(id, "OPEN", "b"), vote(id, "OPEN", "c"), crit(id, "REJECT")]);
  assert.deepEqual([t3.status, t3.via, t3.critic], ["open", "majorité pondérée 75 %", "REJECT"]);
  // 1 LLM + critique : jamais de quorum
  assert.equal(tallyCandidate(id, [vote(id, "OPEN", "a"), crit(id, "OPEN")]).status, "no_quorum");
  // panel 1 contre 1 + critique OPEN : reste un rejet « 1 contre 1 »
  const t11 = tallyCandidate(id, [vote(id, "OPEN", "a"), vote(id, "REJECT", "b"), crit(id, "OPEN")]);
  assert.deepEqual([t11.status, t11.via], ["reject", "1 contre 1"]);
  // panel unanime contre + critique OPEN : rejet
  assert.deepEqual(Object.values((({ status, via }) => ({ status, via }))(tallyCandidate(id, [vote(id, "REJECT", "a"), vote(id, "REJECT", "b"), crit(id, "OPEN")]))), ["reject", "unanimité"]);
  // panel unanime pour + critique OPEN : unanimité
  assert.equal(tallyCandidate(id, [vote(id, "OPEN", "a"), vote(id, "OPEN", "b"), crit(id, "OPEN")]).via, "unanimité");
});

test("decide : 3 votants LLM OPEN + critique pur-maths REJECT → majorité pondérée ; siège suivi à part (deepseek-adversarial)", async () => {
  const models = [["groq", "openai/gpt-oss-120b", "openai"], ["groq", "qwen/qwen3.8-27b", "qwen"], ["deepseek", "deepseek-v4-pro", "deepseek"]];
  const ballot = (ids, action) => ({ votes: ids.map((id) => ({ candidate_id: id, action, conviction: 70, invalidation_condition: "cassure", horizon_hours: 24, cited_risk_metric: "score = 80" })) });
  const fake = (n, action = "OPEN") => ({ entries: [], collectAll: async (messages, check) => ({ errors: [],
    results: models.slice(0, n).map(([provider, model, family]) => ({ provider, model, family, value: check(ballot([hot.id], action)).value })) }) });
  const base = { dossier: { candidates: [hot], rejected: [] }, portfolio: initialPortfolio(iso(NOW)), markets: { BTC: { mark: 100000 } }, now: NOW };
  const r = await decide({ router: fake(3), ...base }, CONFIG);
  assert.deepEqual(r.critic, { engine: "math_critic", votes: 1, error: null });
  const cv = r.votes.find((v) => v.critic);
  assert.deepEqual([cv.model, cv.family ?? CRITIC_SEAT.family, cv.action, cv.citation_ok], [CRITIC_MODEL, "deepseek-adversarial", "REJECT", true]);
  assert.ok(cv.weight > 0);                                                                  // poids propre au siège
  const rec = r.records.find((x) => x.candidate_id === hot.id);
  assert.match(rec.via, /majorité pondérée 75 %/); assert.equal(rec.critic, "REJECT");
  // 1 seul LLM + critique : mode « single », rien ne s'ouvre
  const one = await decide({ router: fake(1), ...base }, CONFIG);
  assert.equal(one.mode, "single"); assert.equal(one.records.find((x) => x.candidate_id === hot.id).decision, "REJECT");
  // critique désactivé : unanimité du panel comme avant
  const off = await decide({ router: fake(3), ...base }, { ...CONFIG, ai: { ...CONFIG.ai, critic: false } });
  assert.equal(off.critic, null); assert.equal(off.records.find((x) => x.candidate_id === hot.id).via, "unanimité");
});
