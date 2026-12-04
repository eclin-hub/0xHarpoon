// Audit du 02/12/2026 : correctifs de la nuit.
// D2 : stratégie Polymarket figée (univers de marchés résolus, pm_history.json désynchronisé du catalogue).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ingestCatalog } from "../../lib/paper/pm_history.mjs";
import { rollPmUniverses } from "../../lib/paper/league_engine.mjs";
import { buildCatalog, resolveUniverse } from "../../lib/paper/universe.mjs";

const NOW = Date.UTC(2026, 11, 2, 1, 10), H = 3600e3;
const pts = (p, lastAgoH = 0, n = 10) => Array.from({ length: n }, (_, i) => [NOW - (lastAgoH + n - 1 - i) * H, p]);
const PH = { version: 1, updatedAt: null, pm: {
  "0xdead01|No": { cid: "0xdead01", outcome: "No", title: "Will Bitcoin dip to $55,000 in November?", token: "d1", pts: pts(0.9995, 20) },        // résolu
  "0xdead02|No": { cid: "0xdead02", outcome: "No", title: "Will Ethereum dip to $1,600 November 23-29?", token: "d2", pts: pts(0.9, 44) },       // figé 44 h
  "0xa11e01|No": { cid: "0xa11e01", outcome: "No", title: "Will Bitcoin dip to $50,000 by December 31, 2026?", token: "l1", pts: pts(0.73) },
  "0xa11e02|No": { cid: "0xa11e02", outcome: "No", title: "Will Bitcoin dip to $45,000 by December 31, 2026?", token: "l2", pts: pts(0.9) },
  "0xa11e03|No": { cid: "0xa11e03", outcome: "No", title: "Will Ethereum dip to $1,250 by December 31, 2026?", token: "l3", pts: pts(0.82) },
  "0xa11e04|Yes": { cid: "0xa11e04", outcome: "Yes", title: "Will Ethereum dip to $1,000 by December 31, 2026?", token: "l4", pts: pts(0.1) },
  "0x57a1e0|No": { cid: "0x57a1e0", outcome: "No", title: "Will Bitcoin dip to $55,000 by December 31, 2026?", token: "s1", pts: pts(0.45, 25) },   // actif mais quitté par les baleines
  "0xb15c00|No": { cid: "0xb15c00", outcome: "No", title: "Will it rain in Paris?", token: "m1", pts: pts(0.999, 30) },
} };
const CAT = { at: new Date(NOW).toISOString(), markets: [
  { cid: "0x57a1e0", q: "Will Bitcoin dip to $55,000 by December 31, 2026?", liq: 1e5, vol24: 1e5, outcomes: [{ name: "Yes", price: 0.53, token: "s0" }, { name: "No", price: 0.47, token: "s1" }] },
  { cid: "0xbee000", q: "Untracked market", liq: 1e5, vol24: 1e5, outcomes: [{ name: "Yes", price: 0.5, token: "n0" }] },
] };

test("ingestCatalog : cote du catalogue versée pour les marchés suivis (les deux issues), pas pour les autres ; catalogue périmé ignoré", () => {
  const r = ingestCatalog(PH, CAT, { now: NOW });
  assert.equal(r.updated, 2);
  assert.deepEqual(r.ph.pm["0x57a1e0|No"].pts.at(-1), [NOW, 0.47]);
  assert.equal(r.ph.pm["0x57a1e0|Yes"].token, "s0");                                   // issue opposée créée
  assert.equal(r.ph.pm["0xbee000|Yes"], undefined);                                       // marché non suivi : pas d'inflation
  assert.equal(PH.pm["0x57a1e0|No"].pts.length, 10);                                    // entrée d'origine intacte
  // l'issue redevient résolvable dans le catalogue des ligues (cote de moins de 3 h)
  const k = "PM:0x57a1e0|No";
  assert.equal(resolveUniverse([k], buildCatalog({ history: PH, now: NOW })).length, 0);
  assert.equal(resolveUniverse([k], buildCatalog({ history: r.ph, now: NOW })).length, 1);
  assert.equal(ingestCatalog(PH, { ...CAT, stale: true }, { now: NOW }).updated, 0);
  assert.equal(ingestCatalog(PH, { ...CAT, at: new Date(NOW - 3 * H).toISOString() }, { now: NOW }).updated, 0);
});

test("rollPmUniverses : issues résolues ou figées remplacées par un marché vivant du même thème et de la même issue", () => {
  const ph = ingestCatalog(PH, CAT, { now: NOW }).ph, catalog = buildCatalog({ history: ph, now: NOW });
  const U = ["PM:0xdead01|No", "PM:0xdead02|No", "PM:0xa11e01|No", "PM:0x57a1e0|No", "PM:0xb15c00|No"];
  const st = { log: [], entries: [
    { id: "s", name: "MR cotes BTC/ETH", division: "D2", blueprint: { universe: U } },
    { id: "o", name: "éliminée", division: "OUT", blueprint: { universe: U } },
  ] };
  const out = rollPmUniverses(st, catalog, ph, NOW), e = out.entries[0];
  const [a, b, c, d, m] = e.blueprint.universe;
  assert.ok(/0xa11e02\|No$/.test(a), a);              // BTC No → autre BTC No vivant (0xa11e01 déjà dans l'univers)
  assert.ok(/0xa11e03\|No$/.test(b), b);              // ETH No → ETH No (pas 0xa11e04, issue Yes)
  assert.equal(c, "PM:0xa11e01|No"); assert.equal(d, "PM:0x57a1e0|No");                  // vivants (0x57a1e0 grâce au catalogue) : gardés
  assert.equal(m, "PM:0xb15c00|No");                    // thème inconnu : jamais de remplacement à l'aveugle
  assert.deepEqual(e.originalUniverse, U); assert.equal(e.universeRolls.length, 2);
  assert.match(e.universeRolls[0].why, /résolu/); assert.match(e.universeRolls[1].why, /sans cote depuis 44 h/);
  assert.equal(resolveUniverse(e.blueprint.universe, catalog).length, 4);
  assert.match(out.log[0].msg, /2 marché\(s\) Polymarket résolu\(s\) ou figé\(s\) remplacé\(s\)/);
  assert.deepEqual(out.entries[1].blueprint.universe, U);                              // OUT : inchangée
  assert.deepEqual(st.entries[0].blueprint.universe, U);                               // état d'origine intact
  // idempotent : rien à remplacer au cycle suivant
  assert.equal(rollPmUniverses(out, catalog, ph, NOW).entries[0].universeRolls.length, 2);
});

/* ---------------- livre Paper : contexte de marché et calibrage de l'arbitrage ---------------- */
import { trendContext, bookImbalance, withMarketContext } from "../../lib/paper/market_context.mjs";
import { decide, isShortCandidate, SYSTEM_PROMPT } from "../../lib/paper/decision.mjs";
import { LLMRouter, DEFAULT_PROVIDERS, QWEN_GROQ_TOKENS } from "../../lib/paper/router.mjs";
import { CONFIG } from "../../lib/paper/config.mjs";
import { initialPortfolio } from "../../lib/paper/store.mjs";

// série horaire de 8 jours : prix de départ, puis rampe linéaire jusqu'au dernier prix
const ramp = (from, to, n = 200) => ({ t: Array.from({ length: n }, (_, i) => NOW - (n - 1 - i) * H), c: Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1)) });

test("trendContext : tendance 24 h / 7 j, position dans le range 7 j, régime ; carnet : déséquilibre acheteurs / vendeurs", () => {
  const up = trendContext(ramp(100, 120), NOW);
  assert.ok(up.trend_7d > 0.1 && up.trend_24h > 0); assert.equal(up.range_pos_7d, 1); assert.equal(up.trend_regime, "up");
  const flat = trendContext(ramp(100, 101), NOW);
  assert.equal(flat.trend_regime, "range");
  const down = trendContext(ramp(120, 100), NOW);
  assert.equal(down.trend_regime, "down"); assert.equal(down.range_pos_7d, 0);
  assert.equal(trendContext({ t: [NOW], c: [1] }, NOW), null);                           // historique trop court : rien d'inventé
  assert.equal(bookImbalance({ bids: [[100, 3]], asks: [[101, 1]] }), 0.4963);
  assert.equal(bookImbalance({ bids: [], asks: [] }), null);
  const cands = [{ id: "hl|xyz:NVDA|short", venue: "hl", type: "whale", coin: "xyz:NVDA", side: "short", metrics: { mark: 100 } },
    { id: "pair|A|B", venue: "hl", type: "pair", metrics: {} }, { id: "pmmove|0x1|Yes", venue: "pm", metrics: { price: 0.4 } }];
  const out = withMarketContext(cands, { NVDA: ramp(100, 120) }, { books: { "xyz:NVDA": { bids: [[100, 1]], asks: [[100, 3]] } }, now: NOW });
  assert.equal(out[0].metrics.trend_regime, "up"); assert.equal(out[0].metrics.book_imbalance, -0.5); assert.equal(out[0].metrics.mark, 100);
  assert.equal(out[1], cands[1]); assert.equal(out[2], cands[2]);                       // paires et Polymarket inchangés
  assert.match(SYSTEM_PROMPT, /range_pos_7d/); assert.match(SYSTEM_PROMPT, /SHORT only if trend_regime = down/);
});

test("arbitrage : un SHORT au vote partagé est rejeté sans appeler l'arbitre ; un LONG partagé passe toujours à l'arbitre", async () => {
  assert.equal(CONFIG.ai.arbiterShorts, false);
  const S = { id: "hl|HYPE|short", type: "whale", venue: "hl", coin: "HYPE", side: "short", pocket: "core", score: 3, metrics: { mark: 50, atr14: 2, dist_atr: 0.2 } };
  const L = { ...S, id: "hl|BTC|long", coin: "BTC", side: "long" };
  assert.equal(isShortCandidate(S), true); assert.equal(isShortCandidate(L), false); assert.equal(isShortCandidate({ venue: "hl", type: "pair", side: "short" }), false);
  const vote = (id, action) => ({ candidate_id: id, action, conviction: 70, invalidation_condition: "x", horizon_hours: 24, cited_risk_metric: "dist_atr = 0.2" });
  const calls = [];
  // 2 OPEN contre 1 REJECT chiffré sur chaque candidat → arbitrage pour les deux à poids égaux
  const router = new LLMRouter({ env: { K: "k" }, providers: [{ name: "p", url: "https://example.test/v1", keyEnv: "K", models: [
    ...["m1", "m2", "m3"].map((id) => ({ id, family: id, role: "voter" })), { id: "arb", family: "arb", role: "arbiter" }] }],
    fetch: async (url, init) => { const b = JSON.parse(init.body); calls.push(b.model);
      const content = b.model === "arb" ? { candidate_id: "hl|BTC|long", action: "OPEN", conviction: 70, reason: "ok", cited_metric: "dist_atr = 0.2" }
        : { votes: [vote(S.id, b.model === "m3" ? "REJECT" : "OPEN"), vote(L.id, b.model === "m3" ? "REJECT" : "OPEN")] };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 }); } });
  const cfg = { ...CONFIG, ai: { ...CONFIG.ai, openShare: 0.8 } };   // 2/3 = 0,67 : entre 0,2 et 0,8 → arbitrage
  const d = await decide({ router, dossier: { candidates: [S, L] }, portfolio: initialPortfolio(), now: NOW }, cfg);
  const rec = (id) => d.records.find((r) => r.candidate_id === id);
  assert.equal(rec(S.id).decision, "REJECT"); assert.equal(rec(S.id).via, "SHORT contesté : pas d'arbitrage");
  assert.equal(rec(L.id).decision, "OPEN"); assert.equal(rec(L.id).via, "arbitre");
  assert.equal(calls.filter((m) => m === "arb").length, 1);                              // un seul arbitrage : le LONG
  // SHORT unanime : ouvert comme avant (la règle ne vise que les votes partagés)
  const d2 = await decide({ router: { collect: async () => ({ results: ["a", "b", "c"].map((m) => ({ provider: "p", model: m, family: m, value: { votes: [vote(S.id, "OPEN")] } })), errors: [] }), available: () => [1] },
    dossier: { candidates: [S] }, portfolio: initialPortfolio(), now: NOW });
  assert.deepEqual(d2.decisions.map((x) => x.id), [S.id]);
});

test("qwen3.8-27b sur Groq : 900 tokens de sortie (plafond OTPM de 1 000), gpt-oss garde 1 400", () => {
  assert.equal(QWEN_GROQ_TOKENS, 900);
  const r = new LLMRouter({ env: { GROQ_API_KEY: "g" } });
  assert.equal(r.request(r.entries.find((e) => e.model === "qwen/qwen3.8-27b"), [], true).body.max_tokens, 900);
  assert.equal(r.request(r.entries.find((e) => e.model === "openai/gpt-oss-120b"), [], true).body.max_tokens, 1400);
  assert.ok(QWEN_GROQ_TOKENS < 1000 && DEFAULT_PROVIDERS.find((p) => p.name === "groq").maxTokens === 1400);
});

/* ---------------- bloc odds_band (spécialistes Polymarket) ---------------- */
import { validateBlueprint } from "../../lib/paper/blueprint.mjs";
import { blockSignal, scoreAt } from "../../lib/paper/blueprint_eval.mjs";

test("odds_band : porte sur la cote Polymarket (zone 0,15 – 0,85), sans effet sur un perp ; bornes validées", () => {
  const b = { type: "odds_band", weight: 0.1, params: { min: 0.15, max: 0.85 } };
  const pm = (p) => ({ kind: "pm", c: [p], h: [p], l: [p] });
  assert.deepEqual(blockSignal(b, pm(0.5), 0), { gate: 1 });
  assert.deepEqual(blockSignal(b, pm(0.9), 0), { gate: 0 });
  assert.deepEqual(blockSignal(b, pm(0.1), 0), { gate: 0 });
  assert.deepEqual(blockSignal(b, { c: [60000] }, 0), { gate: 1 });                      // perp : toujours ouverte
  const bp = { name: "t", thesis: "t", universe: ["ALL_PM"], side: "both", horizon_hours: 24, blocks: [{ type: "polymarket_edge", weight: -1, params: { min_move: 0.02 } }, b],
    entry: { score_above: 0.2 }, exit: { stop_atr: 1, take_profit_atr: 1, max_hold_hours: 6 } };
  assert.equal(validateBlueprint(bp).ok, true);
  assert.equal(validateBlueprint({ ...bp, blocks: [{ ...b, params: { min: 0.9, max: 0.2 } }] }).ok, false);
  // cote hors zone : score nul (porte fermée) même avec un fort mouvement
  const s = { kind: "pm", c: [0.80, 0.85, 0.95], h: [0.80, 0.85, 0.95], l: [0.80, 0.85, 0.95] };
  assert.equal(Math.abs(scoreAt(bp, s, 2)), 0);
  const s2 = { kind: "pm", c: [0.40, 0.45, 0.55], h: [0.40, 0.45, 0.55], l: [0.40, 0.45, 0.55] };
  assert.ok(scoreAt(bp, s2, 2) < 0);                                                    // hausse de 15 points : fade
});

/* ---------------- hybrides Gen-3 soumis au Labo D1 ---------------- */
import { quantVaultLibrary } from "../../lib/paper/quant_vault.mjs";
import { admitBlueprints, emptyLeagues } from "../../lib/paper/league_engine.mjs";

test("hybrides Gen-3 : 3 Blueprints valides, lignée gardée ; au Labo D1, les deux hybrides Hyperliquid qualifiés, celui des cotes éliminé par le spread", () => {
  const lib = quantVaultLibrary(NOW).filter((b) => b.id.startsWith("vault-h3-"));
  assert.deepEqual(lib.map((b) => b.id), ["vault-h3-crowding-calibre", "vault-h3-pm-mean-reversion", "vault-h3-funding-compression"]);
  assert.ok(lib.every((b) => b.gen === "Gen-3" && b.parents.length === 2));
  assert.ok(lib[1].blueprint.blocks.some((b) => b.type === "odds_band" && b.params.min === 0.15 && b.params.max === 0.85));
  const st = admitBlueprints(emptyLeagues(), lib, { now: NOW });
  const got = st.entries.filter((e) => e.id.startsWith("vault-h3-"));
  assert.equal(got.length, 3);
  for (const e of got) assert.equal(e.gen, "Gen-3");
  for (const e of got.filter((x) => x.id !== "vault-h3-pm-mean-reversion")) { assert.equal(e.division, "D1Q", `${e.name} : ${e.outReason}`); assert.ok(e.d1.maxDrawdown < 0.1 && e.d1.stressSurvivalRate === 1); }
  // coût Polymarket v3 (demi-spread de 1 à 4 points à l'entrée et à la sortie) : le retour à la moyenne des cotes, qualifié
  // sous l'ancien coût relatif de 3 points de base, ne couvre plus le spread
  const pmE = got.find((x) => x.id === "vault-h3-pm-mean-reversion");
  assert.equal(pmE.division, "OUT"); assert.match(pmE.outReason, /PF 0\.\d+ < 1\.15/);
});
