// Bilan live du 30/11/2026 : repêchage D2, quota D1 réservé aux découvertes externes (X d'abord), votes normalisés,
// exclusions OpenRouter, panel de votants (deepseek-flash compilateur seulement, deepseek-v4-pro sur signal).
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyLeagues, admitBlueprints, rescueRelegated, stepLeagues, updateLedger, LEAGUE } from "../../lib/paper/league_engine.mjs";
import { newBook } from "../../lib/paper/blueprint_eval.mjs";
import { validateVote, validateBallot, normalizeVote, VOTE_DEFAULTS } from "../../lib/paper/schema.mjs";
import { LLMRouter, DEFAULT_PROVIDERS, selectFreeModels, withDiscovered, OPENROUTER_CFG, compileProviders } from "../../lib/paper/router.mjs";
import { decide } from "../../lib/paper/decision.mjs";
import { srcOfDomain, GNEWS_QUERIES, parseGoogleNews } from "../../lib/paper/x_scraper.mjs";
import { quantVaultLibrary } from "../../lib/paper/quant_vault.mjs";
import { initialPortfolio } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 10, 30, 12), H = 3600e3, iso = (t) => new Date(t).toISOString();
const BP = { name: "GraphFactorStatArb", thesis: "Lead-lag.", universe: ["BTC", "ETH"], side: "both", horizon_hours: 24, blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }],
  entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 24 } };
const out = (id, trades, dd, extra = {}) => ({ id, name: id, gen: "Gen-1", src: "x", family: "trend_breakout", blueprint: BP, division: "OUT", createdAt: iso(NOW - 5 * 24 * H),
  outAt: iso(NOW - 24 * H), outReason: `D2 : PSR 0.2 < 0.35 après ${trades} trades`, d1: { trades: 30, profitFactor: 1.3, at: iso(NOW - 5 * 24 * H) },
  d2: { since: iso(NOW - 4 * 24 * H), metrics: { trades, profitFactor: 0.98, psr: 0.2, maxDrawdown: dd, totalReturn: -0.001 }, curve: [] }, ...extra });

/* ---------------- 1. repêchage D2 ---------------- */

test("repêchage : éliminée de D2 avec < 45 trades et DD ≤ 16 % → D2 tout de suite, carnet neuf, observation remise à zéro, carnet rouvert ; une fois", () => {
  const st0 = { ...emptyLeagues(), entries: [out("GraphFactorStatArb", 22, 0.03), out("big", 60, 0.05), out("risky", 20, 0.19), { ...out("d1only", 0, 0), d2: undefined, outReason: "D1 : PF 1 < 1.15" }] };
  const ledger0 = updateLedger(null, st0, NOW - 24 * H);
  assert.equal(ledger0.strategies.find((s) => s.id === "GraphFactorStatArb").status, "D2_OUT");
  // une 2e stratégie purgée de leagues.json, connue seulement du carnet permanent
  const purged = { ...ledger0.strategies.find((s) => s.id === "GraphFactorStatArb"), id: "purged", name: "Purgée", d2Stats: { trades: 30, maxDrawdown: 0.08, final: true } };
  const ledger = { ...ledger0, strategies: [...ledger0.strategies, purged] };
  const st = rescueRelegated(st0, ledger, { now: NOW });
  const by = Object.fromEntries(st.entries.map((e) => [e.id, e]));
  assert.equal(by.GraphFactorStatArb.division, "D2"); assert.equal(by.GraphFactorStatArb.d2.since, iso(NOW)); assert.equal(by.GraphFactorStatArb.d2.book.trades.length, 0);
  assert.equal(by.GraphFactorStatArb.rescue.previous.trades, 22); assert.equal(by.GraphFactorStatArb.outReason, null);
  assert.equal(by.purged.division, "D2"); assert.deepEqual(by.purged.blueprint, BP);           // reconstruite depuis le carnet
  assert.equal(by.big.division, "OUT"); assert.equal(by.risky.division, "OUT"); assert.equal(by.d1only.division, "OUT");
  assert.equal(st.log.filter((l) => /repêchée en D2/.test(l.msg)).length, 2);
  assert.equal(rescueRelegated(st, ledger, { now: NOW + H }).log.length, st.log.length);       // idempotente
  // ne repart pas : grâce de 45 trades / 7 jours à zéro
  const s2 = stepLeagues(st, { series: {} }, { now: NOW + H });
  assert.equal(s2.entries.find((e) => e.id === "GraphFactorStatArb").division, "D2");
  const L = updateLedger(ledger, s2, NOW + H), g = L.strategies.find((s) => s.id === "GraphFactorStatArb");
  assert.equal(g.status, "D2_ACTIVE"); assert.equal(g.dates.closedAt, undefined); assert.equal(g.exitReason, null); assert.equal(g.dates.rescuedD2At, iso(NOW));
  assert.deepEqual(g.history.map((x) => x.status).slice(-2), ["D2_OUT", "D2_ACTIVE"]);
});

/* ---------------- 3. quota D1 : découvertes externes, X d'abord ---------------- */

test("quota D1 : les 18 équipes Quant Vault n'en consomment pas ; les idées X passent avant les autres sources", () => {
  const ext = (id, src, interest) => ({ id, name: id, interest, blueprint: BP, source: { src, badge: src === "x" ? "X · Builder" : src } });
  const lib = [...quantVaultLibrary(NOW), ...Array.from({ length: 14 }, (_, k) => ext(`hn${k}`, "hn", 90)), ext("x1", "x", 60), ext("x2", "x", 61), ext("x3", "x", 62)];
  const bench = () => ({ trades: 20, profitFactor: 1.3, winRate: 0.5, maxDrawdown: 0.1, sharpe: 1, psr: 0.8, stressSurvivalRate: 0.8 });
  const st = admitBlueprints(emptyLeagues(), lib, { now: NOW, bench });
  assert.equal(st.entries.filter((e) => e.src === "vault").length, 18);
  assert.equal(st.entries.filter((e) => e.src !== "vault").length, LEAGUE.d1.maxPerDay);     // 15 externes en plus des 18 internes
  assert.ok(["x1", "x2", "x3"].every((id) => st.entries.some((e) => e.id === id)));          // X d'abord malgré un intérêt plus bas
  assert.deepEqual({ admitted: st.d1Queue.admitted24h, vault: st.d1Queue.vault, x: st.d1Queue.x, waiting: st.d1Queue.waiting }, { admitted: 15, vault: 18, x: 3, waiting: 2 });
  // fxtwitter / vxtwitter : comptés comme X
  assert.equal(srcOfDomain("https://fxtwitter.com"), "x"); assert.equal(srcOfDomain("https://vxtwitter.com"), "x");
  assert.deepEqual(GNEWS_QUERIES.filter((q) => /fxtwitter|vxtwitter/.test(q.q)).map((q) => q.src), ["x", "x"]);
  const it = parseGoogleNews(`<rss><channel><item><title>HYPE funding arb: short when 8h funding z-score &gt; 2 - fxtwitter</title><link>https://news.google.com/rss/articles/A</link><guid>A</guid><source url="https://fxtwitter.com">fxtwitter</source></item></channel></rss>`, null);
  assert.equal(it[0].src, "x"); assert.equal(it[0].text, "HYPE funding arb: short when 8h funding z-score > 2");
});

/* ---------------- 4. votes normalisés ---------------- */

test("vote JSON valide sans horizon_hours ni invalidation : normalisé avec des défauts sûrs, plus jamais rejeté ; l'essentiel reste exigé", () => {
  const ids = ["hl:BTC"];
  const r = validateVote({ candidateId: "hl:BTC", action: "open", conviction: "72", horizonHours: undefined, stopLossPct: 2, cited_risk_metric: "dist_atr = 0.55" }, ids);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.vote.candidate_id, "hl:BTC"); assert.equal(r.vote.action, "OPEN"); assert.equal(r.vote.conviction, 72);
  assert.equal(r.vote.horizon_hours, 24); assert.equal(r.vote.invalidation_condition, VOTE_DEFAULTS.invalidation_condition); assert.equal(r.vote.reason, "Décision consensus normalisée");
  assert.equal(r.vote.stopLossPct, undefined); assert.ok(r.vote.normalized.includes("horizon_hours") && r.vote.normalized.includes("-stopLossPct"));
  assert.equal(validateVote({ candidate_id: "hl:BTC", action: "HOLD", conviction: 50, horizon_hours: 9999, invalidation_condition: "x", cited_risk_metric: "y" }, ids).vote.horizon_hours, 2160);
  // « decisions » accepté comme « votes »
  assert.equal(validateBallot({ decisions: [{ candidate_id: "hl:BTC", action: "REJECT", conviction: 30 }] }, ids).votes.length, 1);
  assert.match(validateVote({ candidate_id: "hl:BTC", conviction: 30 }, ids).error, /manquant : action/);
  assert.match(validateVote({ candidate_id: "hl:BTC", action: "BUY", conviction: 30 }, ids).error, /action invalide/);
  assert.deepEqual(normalizeVote({ candidate_id: "a", action: "OPEN", conviction: 10, horizon_hours: 12, invalidation_condition: "i", cited_risk_metric: "c", reason: "r" }).normalized, []);
});

/* ---------------- 5. OpenRouter et panel ---------------- */

test("OpenRouter : Nemotron, DeepSeek-R1, QwQ, Gemma 4 exclus ; llama-3.3-70b / qwen-2.5-72b / mistral-small préférés ; openrouter/free ne vote plus (compilation seulement)", () => {
  const M = (id, created = 1) => ({ id, created, pricing: { prompt: "0", completion: "0" }, architecture: { input_modalities: ["text"], output_modalities: ["text"] }, supported_parameters: ["response_format"] });
  const cat = { data: [M("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", 9), M("nvidia/nemotron-3-ultra-550b-a55b:free", 9), M("deepseek/deepseek-r1-distill-llama-70b:free", 9), M("qwen/qwq-32b:free", 9),
    M("google/gemma-4-31b-it:free", 9), M("acme/big-120b:free", 9), M("mistralai/mistral-small-3.1-24b-instruct:free"), M("meta-llama/llama-3.3-70b-instruct:free"), M("qwen/qwen-2.5-72b-instruct:free")] };
  const sel = selectFreeModels(cat, DEFAULT_PROVIDERS, { now: NOW }).map((m) => m.id);
  assert.deepEqual(sel, ["meta-llama/llama-3.3-70b-instruct:free", "qwen/qwen-2.5-72b-instruct:free"]);   // 2 votants, préférés d'abord
  const routing = selectFreeModels(cat, DEFAULT_PROVIDERS, { now: NOW, cfg: { ...OPENROUTER_CFG, max: 10, requireSize: false } }).map((m) => m.id);
  assert.ok(!routing.some((id) => /nemotron|deepseek-r1|qwq|gemma-4/i.test(id)), routing.join());
  const withPref = new LLMRouter({ env: { OPENROUTER_API_KEY: "o" }, providers: withDiscovered(DEFAULT_PROVIDERS, selectFreeModels(cat, DEFAULT_PROVIDERS, { now: NOW }), []) });
  assert.deepEqual(withPref.rankable().map((m) => m.model), ["meta-llama/llama-3.3-70b-instruct:free", "qwen/qwen-2.5-72b-instruct:free"]);
  assert.deepEqual(withPref.shadowModels(), []);
  // catalogue réel : aucun modèle découvert → OpenRouter n'a plus de votant ; openrouter/free reste compilateur de secours
  const none = new LLMRouter({ env: { OPENROUTER_API_KEY: "o" }, providers: withDiscovered(DEFAULT_PROVIDERS, [], []) });
  assert.deepEqual(none.rankable(), []);
  assert.deepEqual(none.available().map((m) => [m.model, m.role]), [["openrouter/free", "compiler"]]);
});

test("panel : deepseek-flash compile mais ne vote pas ; deepseek-v4-pro vote seulement si un candidat passe le filtre", async () => {
  const env = { DEEPSEEK_API_KEY: "d", GROQ_API_KEY: "g" };
  const r = new LLMRouter({ env });
  assert.deepEqual(r.rankable().map((m) => m.model).sort(), ["deepseek-adversarial", "deepseek-v4-pro", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"]);   // flash hors classement ; 4ᵉ siège contrarien classé
  const comp = new LLMRouter({ env, providers: compileProviders() });
  assert.equal(comp.available()[0].model, "deepseek-flash");                                     // compilateur en tête
  const called = [];
  const ballot = (m, ids) => JSON.stringify({ votes: ids.map((id) => ({ candidate_id: id, action: "REJECT", conviction: 40, invalidation_condition: "x", horizon_hours: 24, cited_risk_metric: "score = 1" })) });
  const mkFetch = (ids) => async (url, init) => { const m = JSON.parse(init.body).model; called.push(m); return new Response(JSON.stringify({ choices: [{ message: { content: ballot(m, ids) } }] }), { status: 200 }); };
  const portfolio = initialPortfolio(iso(NOW));
  const cand = { id: "hl:BTC", venue: "hl", coin: "BTC", side: "long", score: 80, metrics: { score: 80 } };
  // dossier avec un candidat : v4-pro vote
  await decide({ router: new LLMRouter({ env, fetch: mkFetch([cand.id]) }), dossier: { candidates: [cand], rejected: [] }, portfolio, now: NOW });
  assert.ok(called.includes("deepseek-v4-pro")); assert.ok(!called.includes("deepseek-flash"));
  assert.ok(called.includes("openai/gpt-oss-120b") && called.includes("qwen/qwen3.8-27b"));
  // heure calme (aucun candidat, positions seulement) : v4-pro n'est pas appelé
  called.length = 0;
  const pos = { ...portfolio, positions: [{ id: "hl-1", venue: "hl", coin: "ETH", side: "long", size: 1, entryPx: 3000, stopPx: 2800, openedAt: iso(NOW - 5 * H), horizonH: 24, lastFundingAt: iso(NOW) }] };
  await decide({ router: new LLMRouter({ env, fetch: mkFetch(["hl-1"]) }), dossier: { candidates: [], rejected: [] }, portfolio: pos, markets: { ETH: { mark: 3050 } }, now: NOW });
  assert.ok(called.length > 0); assert.ok(!called.includes("deepseek-v4-pro")); assert.ok(!called.includes("deepseek-flash"));
});
