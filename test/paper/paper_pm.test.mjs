// Livre principal Paper : (1) deepseek-v4-pro n'est plus tronqué (6 000 tokens, consigne de raisonnement court, bulletin
// coupé récupéré vote par vote) ; (2) les plus forts mouvements de cote Polymarket (pm_history.json) sont soumis au vote,
// normalisés comme en D2 (LONG de l'issue achetée seulement, un pari par marché).
import { test } from "node:test";
import assert from "node:assert/strict";
import { LLMRouter, DEFAULT_PROVIDERS, DEEPSEEK_PRO_TOKENS, DEEPSEEK_PRO_RETRY_TOKENS, DEEPSEEK_PRO_HINT, compileProviders, COMPILE_DEEPSEEK_TOKENS } from "../../lib/paper/router.mjs";
import { salvageJson, validateBallot } from "../../lib/paper/schema.mjs";
import { pmMoverCandidates, PM_MOVERS } from "../../lib/paper/border.mjs";
import { decide } from "../../lib/paper/decision.mjs";
import { executeDecisions } from "../../lib/paper/execute.mjs";
import { initialPortfolio } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 10, 30, 12), H = 3600e3;
const only = (id) => DEFAULT_PROVIDERS.map((p) => ({ ...p, models: p.models.filter((m) => m.id === id) })).filter((p) => p.models.length);
const ok = (message, extra = {}) => new Response(JSON.stringify({ choices: [{ message, ...extra }] }), { status: 200 });
const MSG = [{ role: "system", content: "Vote on the candidates. JSON only." }, { role: "user", content: "{}" }];
const VOTE = (id, action = "OPEN") => ({ candidate_id: id, action, conviction: 80, invalidation_condition: "cote qui repasse sous l'entrée", horizon_hours: 48, cited_risk_metric: "price = 0.4" });

/* ---------------- 1. deepseek-v4-pro ---------------- */

test("deepseek-v4-pro : max_tokens 6 000 et consigne de raisonnement court ; deepseek-flash et Groq inchangés ; compilation à 4 096", () => {
  assert.equal(DEEPSEEK_PRO_TOKENS, 6000);
  const ds = DEFAULT_PROVIDERS.find((p) => p.name === "deepseek");
  assert.equal(ds.models.find((m) => m.id === "deepseek-v4-pro").maxTokens, 6000);
  assert.equal(ds.maxTokens, 2500);                                                     // les autres modèles DeepSeek gardent 2 500
  const r = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k", GROQ_API_KEY: "g" } });
  const pro = r.entries.find((e) => e.model === "deepseek-v4-pro"), flash = r.entries.find((e) => e.model === "deepseek-flash"), gpt = r.entries.find((e) => e.model === "openai/gpt-oss-120b");
  const q = r.request(pro, MSG, true);
  assert.equal(q.body.max_tokens, 6000);
  assert.equal(q.body.messages[0].content, `Vote on the candidates. JSON only.\n${DEEPSEEK_PRO_HINT}`);
  assert.match(DEEPSEEK_PRO_HINT, /moins de 300 mots/);
  assert.equal(MSG[0].content, "Vote on the candidates. JSON only.");                  // messages d'origine intacts
  const qf = r.request(flash, MSG, true);
  assert.equal(qf.body.max_tokens, 2500); assert.ok(!qf.body.messages[0].content.includes(DEEPSEEK_PRO_HINT));
  assert.equal(r.request(gpt, MSG, true).body.max_tokens, 1400);
  // compilation : 4 096 pour DeepSeek, y compris si deepseek-v4-pro entrait dans la chaîne
  const comp = compileProviders(DEFAULT_PROVIDERS, ["deepseek-flash", "deepseek-v4-pro"]).find((p) => p.name === "deepseek");
  assert.ok(comp.models.length === 2 && comp.models.every((m) => m.maxTokens === COMPILE_DEEPSEEK_TOKENS));
  const rc = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k" }, providers: compileProviders(DEFAULT_PROVIDERS, ["deepseek-flash", "deepseek-v4-pro"]) });
  assert.ok(rc.entries.every((e) => rc.request(e, MSG, true).body.max_tokens === 4096));
});

test("salvageJson : votes complets récupérés avant la coupure, vote en cours abandonné", () => {
  const cut = `{"votes":[${JSON.stringify(VOTE("a"))}, ${JSON.stringify(VOTE("b", "REJECT"))},{"candidate_id":"c","action":"OP`;
  assert.deepEqual(salvageJson(cut), { votes: [VOTE("a"), VOTE("b", "REJECT")], truncated: true });
  assert.deepEqual(salvageJson("```json\n" + cut).votes.length, 2);                    // bloc markdown jamais refermé
  assert.deepEqual(salvageJson(`[${JSON.stringify(VOTE("a"))},{"cand`).votes, [VOTE("a")]);   // tableau nu
  assert.equal(salvageJson('{"votes":[{"candidate_id":"a","act'), null);              // rien de fermé
  assert.equal(salvageJson("<think>je pense {\"votes\":[{\"a\":1}]"), null);           // raisonnement non refermé
  assert.equal(validateBallot(salvageJson(cut), ["a", "b", "c"]).votes.length, 2);
});

test("deepseek-v4-pro tronqué malgré tout (finish_reason length) : votes complets comptés, panel non réduit", async () => {
  const sent = [];
  const cut = `{"votes":[${JSON.stringify(VOTE("a"))},${JSON.stringify(VOTE("b"))},{"candidate_id":"c","action":"OPEN","convic`;
  const fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return ok({ content: cut, reasoning_content: "court" }, { finish_reason: "length" }); };
  const r = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k" }, providers: only("deepseek-v4-pro"), fetch });
  const check = (j) => { const b = validateBallot(j, ["a", "b", "c"]); return b.ok ? { ok: true, value: b } : { ok: false, error: b.errors.join(" ; ") }; };
  const v = await r.collectAll(MSG, check, { role: "voter", alsoRoles: ["signal-voter"] });
  assert.equal(sent[0].max_tokens, 6000);
  assert.deepEqual(v.errors, []);
  assert.deepEqual(v.results[0].value.votes.map((x) => x.candidate_id), ["a", "b"]);
  assert.equal(r.log[0].ok, true); assert.equal(r.log[0].salvaged, 2);
  // sans aucun vote fermé : cause explicite « réponse tronquée »
  const r2 = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k" }, providers: only("deepseek-v4-pro"), fetch: async () => ok({ content: '{"votes":[{"candidate_id":"a","ac' }, { finish_reason: "length" }) });
  await assert.rejects(r2.call(r2.entries[0], MSG), /réponse tronquée \(finish_reason length, max_tokens 6000\)/);
  // réponse complète : inchangée
  const r3 = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k" }, providers: only("deepseek-v4-pro"), fetch: async () => ok({ content: JSON.stringify({ votes: [VOTE("a")] }) }, { finish_reason: "stop" }) });
  assert.deepEqual(await r3.call(r3.entries[0], MSG), { votes: [VOTE("a")] });
});

/* ---------------- 2. candidats Polymarket du livre principal ---------------- */

// série horaire : cote il y a 24 h, il y a 2 h, maintenant
const series = (p24, p2, p0) => [[NOW - 24 * H, p24], [NOW - 12 * H, (p24 + p2) / 2], [NOW - 2 * H, p2], [NOW - H, p2], [NOW - 10 * 60e3, p0]];
const entry = (cid, outcome, pts) => [`${cid}|${outcome}`, { cid, outcome, title: `Question ${cid}`, token: `${cid}-${outcome}`, pts }];
const PM_HIST = { pm: Object.fromEntries([
  entry("0xa", "Yes", series(0.60, 0.55, 0.40)),    // forte baisse du Oui → LONG Non
  entry("0xa", "No", series(0.40, 0.45, 0.60)),     // même marché, sens miroir : un seul pari
  entry("0xb", "Yes", series(0.30, 0.32, 0.38)),    // hausse → LONG Oui
  entry("0xc", "Yes", series(0.85, 0.88, 0.94)),    // hors [0,12 ; 0,88]
  entry("0xd", "Yes", series(0.50, 0.50, 0.51)),    // pas d'écart significatif
  entry("0xe", "Yes", series(0.20, 0.22, 0.30)),    // liquidité insuffisante
  entry("0xf", "Yes", series(0.30, 0.30, 0.40)),    // déjà en portefeuille
  entry("0xg", "Trump", series(0.50, 0.50, 0.40)),  // issue multiple en baisse : pas d'issue opposée à acheter
  entry("0xh", "Yes", series(0.50, 0.50, 0.54)),    // 4e plus fort mouvement attendu au 3e rang
  entry("0xi", "Yes", series(0.50, 0.50, 0.535)),   // 4e : hors des 3 meilleurs
  entry("0xj", "Yes", [[NOW - 30 * H, 0.2], [NOW - 6 * H, 0.4]]),   // cote périmée (> 3 h)
]) };
const row = (cid, outs, liq = 50_000, vol24 = 20_000) => ({ cid, q: `Question ${cid}`, end: new Date(NOW + 20 * 86400e3).toISOString(), liq, vol24, outcomes: outs.map(([name, price]) => ({ name, price, token: `${cid}-${name}` })) });
const CATALOG = { markets: [row("0xa", [["Yes", 0.40], ["No", 0.60]]), row("0xb", [["Yes", 0.38], ["No", 0.62]]), row("0xc", [["Yes", 0.94], ["No", 0.06]]), row("0xd", [["Yes", 0.51], ["No", 0.49]]),
  row("0xe", [["Yes", 0.30], ["No", 0.70]], 100, 50), row("0xf", [["Yes", 0.40], ["No", 0.60]]), row("0xg", [["Trump", 0.40], ["Harris", 0.35], ["Other", 0.25]]),
  row("0xh", [["Yes", 0.54], ["No", 0.46]]), row("0xi", [["Yes", 0.535], ["No", 0.465]]), row("0xj", [["Yes", 0.4], ["No", 0.6]])] };
const HELD = { ...initialPortfolio(), positions: [{ id: "p1", venue: "pm", cid: "0xf", outcome: "Yes", token: "0xf-Yes" }] };

test("pmMoverCandidates : 3 meilleurs écarts 2 h / 24 h, cotes 0,12 – 0,88, liquidité active, LONG Oui ou Non seulement, un pari par marché", () => {
  const { candidates, rejected } = pmMoverCandidates(PM_HIST, { pmCatalog: CATALOG, portfolio: HELD, now: NOW });
  assert.equal(PM_MOVERS.max, 3);
  assert.deepEqual(candidates.map((c) => c.id), ["pmmove|0xa|No", "pmmove|0xb|Yes", "pmmove|0xh|Yes"]);
  const [a, b] = candidates;
  // baisse du Oui → achat du Non, prix et mouvements dans la probabilité de l'issue achetée
  assert.equal(a.outcome, "No"); assert.equal(a.token, "0xa-No"); assert.equal(a.metrics.price, 0.6); assert.equal(a.metrics.move_2h, 0.15);
  assert.equal(a.venue, "pm"); assert.equal(a.pocket, "core"); assert.equal(a.type, "pm_move");
  assert.equal(b.outcome, "Yes"); assert.equal(b.metrics.price, 0.38); assert.equal(b.metrics.liquidity_usd, 50_000);
  assert.ok(candidates.every((c) => !("side" in c)));                                     // jamais de SHORT
  assert.ok(candidates.every((c) => c.metrics.price >= 0.12 && c.metrics.price <= 0.88));
  assert.equal(new Set(candidates.map((c) => c.cid)).size, candidates.length);             // pas de Yes + No sur un même événement
  const why = (cid) => rejected.find((r) => r.id.includes(`|${cid}|`))?.reason ?? null;
  assert.match(why("0xc"), /hors \[0\.12 ; 0\.88\]/);
  assert.match(why("0xe"), /liquidité/);
  assert.match(why("0xg"), /jamais de SHORT/);
  assert.match(why("0xi"), /hors des 3/);
  assert.equal(why("0xd"), null); assert.equal(why("0xf"), null); assert.equal(why("0xj"), null);
  // marché déjà candidat (baleines, border) : pas de second pari ; hors catalogue actif : liquidité inconnue
  assert.ok(!pmMoverCandidates(PM_HIST, { pmCatalog: CATALOG, taken: [{ venue: "pm", cid: "0xA" }], now: NOW }).candidates.some((c) => c.cid === "0xa"));
  assert.match(pmMoverCandidates(PM_HIST, { pmCatalog: { markets: [] }, now: NOW }).rejected[0].reason, /hors du catalogue actif/);
});

test("livre principal : les candidats Polymarket normalisés sont soumis au panel, votés, puis ouverts par le moteur de risque", async () => {
  const pm = pmMoverCandidates(PM_HIST, { pmCatalog: CATALOG, portfolio: HELD, now: NOW });
  const dossier = { wakeLLM: pm.candidates.length > 0, candidates: pm.candidates, rejected: pm.rejected };
  const prompts = [];
  const router = new LLMRouter({ env: { K: "k" }, providers: [{ name: "p", url: "https://example.test/v1", keyEnv: "K", models: ["m1", "m2", "m3"].map((id) => ({ id, family: id, role: "voter" })) }],
    fetch: async (url, init) => { const b = JSON.parse(init.body), user = JSON.parse(b.messages.find((m) => m.role === "user").content); prompts.push(user);
      return ok({ content: JSON.stringify({ votes: user.candidates.map((c) => VOTE(c.id)) }) }); } });
  const d = await decide({ router, dossier, portfolio: initialPortfolio(), now: NOW });
  assert.equal(prompts.length, 3);                                                         // tout le panel a reçu le dossier
  const sentCands = prompts[0].candidates;
  assert.deepEqual(sentCands.map((c) => c.id), pm.candidates.map((c) => c.id));
  assert.deepEqual(sentCands.map((c) => c.outcome), ["No", "Yes", "Yes"]);
  assert.equal(sentCands[0].metrics.price, 0.6); assert.equal(sentCands[0].metrics.move_2h, 0.15); assert.equal(sentCands[0].venue, "pm");
  assert.equal(d.mode, "vote");
  assert.deepEqual(d.decisions.filter((x) => x.action === "OPEN").map((x) => x.id), pm.candidates.map((c) => c.id));
  const deps = { fetchBook: async (tok) => ({ asks: [[tok === "0xa-No" ? 0.6 : 0.4, 1e5]], bids: [[0.39, 1e5]] }), fetchL2Book: async () => ({}) };
  const ex = await executeDecisions(initialPortfolio(), d.decisions, dossier, { deps, now: NOW });
  const a = ex.portfolio.positions.find((q) => q.cid === "0xa");
  assert.ok(a, JSON.stringify(ex.refused)); assert.equal(a.venue, "pm"); assert.equal(a.outcome, "No"); assert.equal(a.token, "0xa-No");
  assert.equal(ex.portfolio.positions.filter((q) => q.cid === "0xa").length, 1);
});

test("deepseek-v4-pro : budget épuisé par le raisonnement (content vide) → une relance à 12 000 tokens, puis cause explicite", async () => {
  const exhausted = () => ok({ content: "", reasoning_content: "je réfléchis longuement sans conclure" }, { finish_reason: "length" });
  const full = ok({ content: JSON.stringify({ votes: [VOTE("a")] }) }, { finish_reason: "stop" });
  // 1re réponse vide et tronquée, relance complète : le vote est compté, la relance est journalisée
  const sent = [];
  const r = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k" }, providers: only("deepseek-v4-pro"), fetch: async (u, init) => { sent.push(JSON.parse(init.body)); return sent.length === 1 ? exhausted() : full; } });
  const check = (j) => { const b = validateBallot(j, ["a"]); return b.ok ? { ok: true, value: b } : { ok: false, error: b.errors.join(" ; ") }; };
  const v = await r.collectAll(MSG, check, { role: "voter", alsoRoles: ["signal-voter"] });
  assert.deepEqual(sent.map((b) => b.max_tokens), [DEEPSEEK_PRO_TOKENS, DEEPSEEK_PRO_RETRY_TOKENS]);
  assert.equal(DEEPSEEK_PRO_RETRY_TOKENS, 12000);
  assert.deepEqual(sent[1].messages, sent[0].messages); assert.deepEqual(sent[1].response_format, sent[0].response_format);
  assert.deepEqual(v.errors, []); assert.deepEqual(v.results[0].value.votes.map((x) => x.candidate_id), ["a"]);
  assert.deepEqual(r.log[0].retried, { from: 6000, to: 12000 });
  // relance épuisée elle aussi : une seule relance, cause explicite
  let n = 0;
  const r2 = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k" }, providers: only("deepseek-v4-pro"), fetch: async () => { n++; return exhausted(); } });
  await assert.rejects(r2.call(r2.entries[0], MSG), /réponse tronquée \(finish_reason length, max_tokens 12000 épuisé par le raisonnement, après relance à 12000\)/);
  assert.equal(n, 2);
  // JSON partiel (content non vide) : pas de relance, récupération vote par vote inchangée ; autres modèles : jamais de relance
  let m = 0;
  const r3 = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k" }, providers: only("deepseek-v4-pro"), fetch: async () => { m++; return ok({ content: `{"votes":[${JSON.stringify(VOTE("a"))},{"cand` }, { finish_reason: "length" }); } });
  assert.equal((await r3.call(r3.entries[0], MSG)).votes.length, 1); assert.equal(m, 1);
  let k = 0;
  const r4 = new LLMRouter({ env: { DEEPSEEK_API_KEY: "k" }, providers: only("deepseek-flash"), fetch: async () => { k++; return exhausted(); } });
  await assert.rejects(r4.call(r4.entries[0], MSG), /max_tokens 2500 épuisé par le raisonnement\)/); assert.equal(k, 1);
});
