// Project Chimera : arbitrage informationnel cross-venue, régime spectral, poids bayésiens, Blueprint Gen-3, panneau web.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { parseThreshold, dateFromTitle, probHL, Phi, analyzeMarket, leadLag, crossVenueScan, crossVenueCandidates, realizedVol, thresholdMarkets } from "../../lib/paper/cross_venue.mjs";
import { resolvePmTokens, pmTokensFromSnapshot, pmTokenOf } from "../../lib/paper/pminfo.mjs";
import { jacobiEigen, correlation, spectralRegime, withSpectral, spectralVeto, spectralContext } from "../../lib/paper/spectral_regime.mjs";
import { bayesTable, multipliersFor, tiltWeights, labelTrades } from "../../lib/paper/bayesian_weights.mjs";
import { crossVenueBias, withMarketContext } from "../../lib/paper/market_context.mjs";
import { quantVaultLibrary } from "../../lib/paper/quant_vault.mjs";
import { admitBlueprints, emptyLeagues } from "../../lib/paper/league_engine.mjs";
import { runProtocol35 } from "../../lib/paper/synthetic_market.mjs";
import { blockSignal } from "../../lib/paper/blueprint_eval.mjs";
import { validateBlueprint } from "../../lib/paper/blueprint.mjs";
import { decide, userPrompt, SYSTEM_PROMPT, SPECTRAL_RULES, PROMPT_BUDGET, estimateTokens } from "../../lib/paper/decision.mjs";
import { LLMRouter } from "../../lib/paper/router.mjs";
import { CONFIG } from "../../lib/paper/config.mjs";
import { initialPortfolio, PUBLIC_PAPER_FILES, FILES } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 11, 3, 12), H = 3600e3, DAY = 24 * H;
const close = (a, b, eps = 1e-3, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b}`);
// série horaire log-normale déterministe (bruit pseudo-aléatoire), n barres finissant à NOW
function walk(n, { p0 = 100, vol = 0.6, seed = 1, drift = 0, common = null, rho = 0 } = {}) {
  let a = seed >>> 0; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const z = () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
  const sd = vol / Math.sqrt(24 * 365.25), c = [p0], t = [NOW - (n - 1) * H];
  for (let i = 1; i < n; i++) { const e = common ? rho * common[i] + Math.sqrt(1 - rho * rho) * z() : z(); c.push(c[i - 1] * Math.exp(drift + sd * e)); t.push(NOW - (n - 1 - i) * H); }
  return { t, c, funding: c.map(() => 0) };
}

// tirages normaux centrés réduits (facteur commun)
const normals = (n, seed) => { let a = seed >>> 0; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; return Array.from({ length: n }, () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u())); };

/* ---------------- 1. parseur et probabilité neutre au risque ---------------- */

test("parseur : seuils de prix et de capitalisation, sens (barrière / terminal), échéance lue dans la question", () => {
  assert.deepEqual(parseThreshold("Will Bitcoin dip to $55,000 by December 31, 2026?"), { asset: "BTC", kind: "touch_down", K: 55000, raw: "$55,000", unit: "price" });
  assert.equal(parseThreshold("Will ETH reach $4,000 in December?").kind, "touch_up");
  assert.equal(parseThreshold("Will Bitcoin hit $150k by December 31, 2027?").K, 150000);
  assert.equal(parseThreshold("Will the price of Bitcoin be above $58,000 on December 2?").kind, "above");
  const nv = parseThreshold("Will Nvidia's market capitalization be less than $4.00T at the end of 2026?");
  assert.equal(nv.kind, "below"); assert.equal(nv.unit, "mcap"); close(nv.K, 4e12 / 24.3e9, 1e-6);   // capitalisation → prix par action
  assert.equal(parseThreshold("Will Crude Oil reach a new all-time high by March 31, 2027?"), null);  // pas de seuil chiffré
  assert.equal(parseThreshold("Will Bitcoin be between $50,000 and $55,000 on Friday?"), null);       // fourchette : non gérée
  assert.equal(parseThreshold("Will Trump win?"), null);
  // plus bas de la période, résultats d'une société, semaine passée : trois lectures fausses relevées le 22/12/2026
  assert.equal(parseThreshold("Will NVIDIA (NVDA) hit (LOW) $88 in December?").kind, "touch_down");
  assert.equal(parseThreshold("Will NVIDIA (NVDA) hit (HIGH) $168 in December?").kind, "touch_up");
  assert.equal(parseThreshold("Will NVIDIA (NVDA) Q4 Data Center revenue be above $121B?"), null);
  assert.equal(parseThreshold("Will NVIDIA guide Q1 FY2028 revenue above $142.5B?"), null);
  const dec22 = Date.UTC(2026, 11, 22, 12);
  assert.equal(dateFromTitle("Will NVIDIA (NVDA) finish week of November 9 above $170?", dec22), Date.UTC(2026, 10, 13, 21, 0));
  assert.equal(dateFromTitle("Will NVIDIA (NVDA) hit (LOW) $132 Week of December 21 2026?", dec22), Date.UTC(2026, 11, 24, 21, 0));
  assert.equal(new Date(dateFromTitle("Will Bitcoin dip to $55,000 by December 31, 2026?", NOW)).toISOString(), "2026-12-31T23:59:00.000Z");
  assert.equal(new Date(dateFromTitle("Will Bitcoin dip to $55,000 in December?", NOW)).toISOString(), "2026-12-31T23:59:00.000Z");
  assert.equal(new Date(dateFromTitle("Will X be above $1 at the end of 2026?", NOW)).toISOString(), "2026-12-31T23:59:00.000Z");
});

test("P_HL : terminal (complémentaires, médiane), barrière (principe de réflexion à dérive nulle, ≥ terminal), seuil déjà franchi", () => {
  const base = { S: 100, K: 110, T: 30 / 365.25, sigma: 0.6 };
  close(probHL({ ...base, kind: "above" }) + probHL({ ...base, kind: "below" }), 1, 1e-9);
  close(probHL({ ...base, K: 100, kind: "above", mu: 0.18 }), 0.5, 1e-9);               // ν = 0 : médiane au prix
  // ν = 0 (μ = σ²/2) : P(max ≥ K) = 2 · P(S_T ≥ K) (réflexion)
  const mu = 0.18, up = probHL({ ...base, kind: "touch_up", mu }), term = probHL({ ...base, kind: "above", mu });
  close(up, 2 * term, 1e-6);
  const dn = probHL({ ...base, K: 90, kind: "touch_down" }), dnT = probHL({ ...base, K: 90, kind: "below" });
  assert.ok(dn > dnT && dn < 1);
  assert.equal(probHL({ ...base, K: 95, kind: "touch_up" }), 1);                         // déjà au-dessus
  assert.ok(probHL({ ...base, kind: "touch_up", sigma: 1.2 }) > up);                     // plus de volatilité, plus de chances
  close(Phi(0), 0.5, 1e-7); close(Phi(1.96), 0.975, 1e-3);
});

const MK = (q, price, ptsYes, end = new Date(NOW + 28 * DAY).toISOString()) => ({ cid: "0x" + "ab".repeat(32), q, end, yes: { price, token: "y1", pts: ptsYes ?? [[NOW - 10 * 60e3, price]] }, no: { price: 1 - price, token: "n1" } });

test("analyse d'un marché : ΔP = P_PM − P_HL, Z-score, sens LONG Oui / Non, espérance et confiance ; volatilité multi-échelle", () => {
  const series = { BTC: walk(600, { p0: 60000, vol: 0.5, seed: 7 }) };
  const S = series.BTC.c.at(-1), K = Math.round(S * 0.92);
  const fair = analyzeMarket(MK(`Will Bitcoin dip to $${K.toLocaleString("en-US")} by December 31, 2026?`, 0.5), series, { now: NOW });
  assert.equal(fair.asset, "BTC"); assert.equal(fair.kind, "touch_down"); close(fair.dP, 0.5 - fair.pHL, 2e-4);
  assert.ok(fair.sigmaScales.h24 > 0 && fair.sigma > 0.1);
  // cote Polymarket très en dessous du modèle → LONG Oui ; très au-dessus → LONG Non
  const lo = analyzeMarket(MK(`Will Bitcoin dip to $${K.toLocaleString("en-US")} by December 31, 2026?`, Math.max(0.02, fair.pHL - 0.3)), series, { now: NOW });
  assert.equal(lo.side, "LONG Yes"); assert.ok(lo.z < -1.5 && lo.ev > 0 && lo.confidence > 0 && lo.confidence <= 0.8);
  const hi = analyzeMarket(MK(`Will Bitcoin dip to $${K.toLocaleString("en-US")} by December 31, 2026?`, Math.min(0.98, fair.pHL + 0.3)), series, { now: NOW });
  assert.equal(hi.side, "LONG No"); close(hi.price, 1 - hi.pPM, 1e-4);
  // échéance trop proche, série absente : écartés avec une raison
  assert.equal(analyzeMarket(MK("Will Bitcoin dip to $50,000 by December 31, 2026?", 0.5, null, new Date(NOW + 2 * H).toISOString()), series, { now: NOW }).skip, "échéance trop proche");
  assert.equal(analyzeMarket(MK("Will Solana dip to $50 by December 31, 2026?", 0.5), series, { now: NOW }).skip, "série Hyperliquid absente");
  const v = realizedVol(series.BTC); assert.ok(v.h1 > 0 && v.spread >= 0 && v.n >= 6);
});

test("lead-lag : la cote bondit de plus de 6 points en 2 h sans que le perp ne bouge → signal sur le perp", () => {
  const series = { ETH: walk(600, { p0: 1700, vol: 0.5, seed: 3 }) };
  const pts = [[NOW - 3 * H, 0.3], [NOW - 2 * H, 0.3], [NOW - H, 0.36], [NOW - 5 * 60e3, 0.42]];
  const a = analyzeMarket(MK("Will Ethereum reach $1,900 by December 31, 2026?", 0.42, pts), series, { now: NOW });
  const l = leadLag(a);
  assert.equal(l.type, "pm_leads"); assert.equal(l.venue, "hl"); assert.equal(l.side, "LONG");        // issue haussière qui prend des points
  const b = analyzeMarket(MK("Will Ethereum dip to $1,500 by December 31, 2026?", 0.42, pts), series, { now: NOW });
  assert.equal(leadLag(b).side, "SHORT");
  assert.equal(leadLag(analyzeMarket(MK("Will Ethereum reach $1,900 by December 31, 2026?", 0.42), series, { now: NOW })), null);
});

test("scan complet et candidats du livre Paper : top 5, LONG Oui / Non seulement, un par marché, bande de cote, confiance", () => {
  const series = { BTC: walk(600, { p0: 60000, vol: 0.5, seed: 11 }) };
  const S = series.BTC.c.at(-1);
  const q = (k, kind = "dip to") => `Will Bitcoin ${kind} $${Math.round(k).toLocaleString("en-US")} by December 31, 2026?`;
  const cat = { at: new Date(NOW).toISOString(), markets: [0.9, 0.85, 0.8].map((f, i) => ({ cid: "0x" + String(i + 1).repeat(64), q: q(S * f), end: new Date(NOW + 28 * DAY).toISOString(), liq: 1e5, vol24: 1e5,
    outcomes: [{ name: "Yes", price: 0.03, token: `y${i}` }, { name: "No", price: 0.97, token: `n${i}` }] })) };
  const scan = crossVenueScan({ pmCatalog: cat, series, now: NOW });
  assert.equal(scan.stats.parsed, 3); assert.ok(scan.top.length >= 1 && scan.top.length <= 5);
  assert.ok(scan.top.every((a) => a.side === "LONG Yes" || a.side === "LONG No"));
  const cands = crossVenueCandidates(scan, { max: 2, minConf: 0 });
  assert.ok(cands.length <= 2 && cands.every((c) => c.venue === "pm" && !("side" in c) && c.metrics.price >= 0.12 && c.metrics.price <= 0.88));
  assert.equal(new Set(cands.map((c) => c.cid)).size, cands.length);
  assert.equal(crossVenueCandidates(scan, { minConf: 0, portfolio: { positions: cands.map((c) => ({ venue: "pm", cid: c.cid })) } }).filter((c) => cands.some((x) => x.cid === c.cid)).length, 0);
  // biais cross-venue d'un actif (contexte des votants)
  const bias = crossVenueBias({ markets: [{ asset: "BTC", kind: "touch_up", dP: 0.1, z: 3, confidence: 0.8 }, { asset: "BTC", kind: "touch_down", dP: -0.08, z: -2, confidence: 0.6 }] }, "BTC");
  assert.equal(bias, 1);                                                                   // Oui haussier surpayé et Oui baissier sous-payé : Polymarket plus haussier
  const c = withMarketContext([{ id: "hl|BTC|long", venue: "hl", type: "whale", coin: "BTC", side: "long", metrics: {} }], {}, { crossVenue: { markets: [{ asset: "BTC", kind: "above", dP: 0.1, z: 2, confidence: 0.9 }] }, now: NOW });
  assert.equal(c[0].metrics.xv_bias, 1);
  assert.ok(PUBLIC_PAPER_FILES.includes("cross_venue_signals.json")); assert.equal(FILES.crossVenue, "cross_venue_signals.json");
});

/* ---------------- 2. régime spectral ---------------- */

test("Jacobi : valeurs et vecteurs propres exacts ; matrice de corrélation", () => {
  const { values, vectors } = jacobiEigen([[2, 1], [1, 2]]);
  close(values[0], 3, 1e-9); close(values[1], 1, 1e-9); close(Math.abs(vectors[0][0]), Math.SQRT1_2, 1e-9);
  const e3 = jacobiEigen([[4, 1, 0], [1, 3, 1], [0, 1, 2]]);
  close(e3.values.reduce((a, b) => a + b, 0), 9, 1e-9);                                  // trace conservée
  const C = correlation([[1, 2], [2, 4], [3, 6.5], [4, 8]]); close(C[0][0], 1, 1e-12); assert.ok(C[0][1] > 0.99);
});

test("PCA glissante : séries colinéaires → SYSTEMIC_HERDING ; indépendantes → DISPERSION ; tech décorrélée → ROTATION et SHORT tech bloqués", () => {
  const n = 260, common = normals(n, 99);
  const herd = Object.fromEntries(["BTC", "ETH", "SOL", "NVDA", "SOXL"].map((k, j) => [k, walk(n, { seed: 10 + j, common, rho: 0.97 })]));
  const h = spectralRegime(herd);
  assert.equal(h.regime, "SYSTEMIC_HERDING"); assert.ok(h.absorption > 0.9, String(h.absorption));
  const indep = Object.fromEntries(["BTC", "ETH", "SOL", "NVDA", "SOXL"].map((k, j) => [k, walk(n, { seed: 20 + j })]));
  const d = spectralRegime(indep);
  assert.equal(d.regime, "DISPERSION"); assert.ok(d.absorption < 0.5);
  // deux blocs : crypto liée entre elle, tech liée entre elle, blocs indépendants ; tech en hausse sur 24 h
  const cc = normals(n, 5), tc = normals(n, 6);
  const rot = { BTC: walk(n, { seed: 31, common: cc, rho: 0.9 }), ETH: walk(n, { seed: 32, common: cc, rho: 0.9 }), SOL: walk(n, { seed: 33, common: cc, rho: 0.9 }),
    NVDA: walk(n, { seed: 34, common: tc, rho: 0.9, drift: 0 }), SOXL: walk(n, { seed: 35, common: tc, rho: 0.9 }) };
  for (const k of ["NVDA", "SOXL"]) for (let i = n - 24; i < n; i++) rot[k].c[i] = rot[k].c[i - 1] * 1.01;   // +1 %/h sur 24 h
  const r = spectralRegime(rot);
  assert.equal(r.regime, "ROTATION", JSON.stringify({ a: r.absorption, s: r.separation, sh: r.rotationShare }));
  assert.ok(r.techDivergence > 0 && r.blockTechShorts);
  assert.equal(spectralRegime({ BTC: walk(50) }).regime, null);                          // données insuffisantes
  assert.deepEqual(spectralContext(r), { regime: "ROTATION", absorption: r.absorption, tech_divergence: r.techDivergence, block_tech_shorts: true });
});

test("branchements Paper : herding → taille × 0,65 et 2 positions au plus dans le même sens ; rotation → SHORT tech refusés", () => {
  const cfg = { ...CONFIG, regime: { regime: "MACRO_EVENT_STRESS", sizeMult: 0.5, minConviction: 70 } };
  const w = withSpectral(cfg, { regime: "SYSTEMIC_HERDING" });
  close(w.regime.sizeMult, 0.325, 1e-9); assert.equal(w.regime.minConviction, 70); assert.equal(w.guards.correlatedMaxSameSide, 2);
  assert.equal(withSpectral(CONFIG, { regime: "DISPERSION" }), CONFIG);
  assert.equal(CONFIG.guards.correlatedMaxSameSide, 3);                                    // configuration d'origine intacte
  const dossier = { candidates: [{ id: "a", venue: "hl", type: "whale", coin: "xyz:NVDA", side: "short" }, { id: "b", venue: "hl", type: "whale", coin: "BTC", side: "short" }, { id: "c", venue: "hl", type: "whale", coin: "xyz:SOXL", side: "long" }] };
  const ds = ["a", "b", "c"].map((id) => ({ id, action: "OPEN" }));
  const v = spectralVeto(ds, dossier, { blockTechShorts: true, techDivergence: 0.7 });
  assert.deepEqual(v.decisions.map((x) => x.id), ["b", "c"]); assert.match(v.vetoed[0].reason, /ROTATION/);
  assert.equal(spectralVeto(ds, dossier, { blockTechShorts: false }).decisions.length, 3);
});

/* ---------------- 3. poids bayésiens ---------------- */

test("calibrateur bayésien : Laplace, rétrécissement sur petit échantillon, bornes 0,65 – 1,35, poids inclinés de même somme et plafonnés", () => {
  const tr = [...Array(20)].map((_, i) => ({ model: "good", R: i < 16 ? 1 : -1, regime: "ROTATION" }))
    .concat([...Array(20)].map((_, i) => ({ model: "bad", R: i < 4 ? 1 : -1, regime: "ROTATION" })), [{ model: "rare", R: 1, regime: "ROTATION" }], [{ model: "x", R: 1, regime: null }]);
  const t = bayesTable(tr);
  assert.equal(t.ROTATION.base.n, 41); close(t.ROTATION.base.p0, 22 / 43, 1e-4);
  close(t.ROTATION.models.good.p, 17 / 22, 1e-4); close(t.ROTATION.models.rare.p, 2 / 3, 1e-4);   // (w + 1) / (n + 2)
  assert.equal(t.ROTATION.models.good.mult, 1.35); assert.equal(t.ROTATION.models.bad.mult, 0.65);
  assert.ok(t.ROTATION.models.rare.mult > 1 && t.ROTATION.models.rare.mult < 1.1);        // 1 trade : à peine incliné
  const m = multipliersFor(t, "ROTATION"); assert.equal(multipliersFor(t, "DISPERSION").good, undefined);
  const w = tiltWeights({ good: 0.25, bad: 0.25, rare: 0.25, other: 0.25 }, m);
  close(Object.values(w).reduce((a, b) => a + b, 0), 1, 1e-3); assert.ok(w.good <= 0.3 + 1e-9 && w.bad < 0.25 && w.other > 0.2);
  assert.deepEqual(tiltWeights({ a: 0.5, b: 0.5 }, {}), { a: 0.5, b: 0.5 });
  // étiquetage par régime d'ouverture (fonction de régime injectée)
  const lab = labelTrades({ closed: [{ model: "a", R: 1, openedAt: new Date(NOW).toISOString() }, { model: "b", R: null, openedAt: new Date(NOW).toISOString() }] }, {}, { regimeAt: () => "DISPERSION" });
  assert.deepEqual(lab.map((x) => [x.model, x.regime]), [["a", "DISPERSION"]]);
});

test("décision : poids bayésiens appliqués au vote, régime spectral dans le dossier, budget de tokens tenu", async () => {
  const S = { id: "hl|BTC|long", type: "whale", venue: "hl", coin: "BTC", side: "long", pocket: "core", score: 3, metrics: { mark: 100, atr14: 2, dist_atr: 0.2 } };
  const sent = [];
  const router = new LLMRouter({ env: { K: "k" }, providers: [{ name: "p", url: "https://example.test/v1", keyEnv: "K", models: ["m1", "m2", "m3", "m4"].map((id) => ({ id, family: id, role: "voter" })) }],
    fetch: async (url, init) => { const b = JSON.parse(init.body); sent.push(b);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ votes: [{ candidate_id: S.id, action: "OPEN", conviction: 70, invalidation_condition: "x", horizon_hours: 24, cited_risk_metric: "dist_atr = 0.2" }] }) } }] }), { status: 200 }); } });
  const spectral = { regime: "ROTATION", absorption: 0.67, tech_divergence: 0.6, block_tech_shorts: true };
  const d = await decide({ router, dossier: { candidates: [S] }, portfolio: initialPortfolio(), now: NOW, spectral, bayes: { m1: 1.35, m2: 0.65 } });
  assert.ok(d.weights.m1 > d.weights.m3 && d.weights.m2 < d.weights.m3); close(Object.values(d.weights).reduce((a, b) => a + b, 0), 1, 1e-3);
  assert.ok(sent[0].messages[0].content.endsWith(SPECTRAL_RULES));
  assert.deepEqual(JSON.parse(sent[0].messages[1].content).spectral_regime, spectral);
  const sys = SYSTEM_PROMPT + SPECTRAL_RULES, u = userPrompt({ candidates: [S] }, initialPortfolio(), [], null, null, { system: sys, spectral });
  assert.ok(estimateTokens(sys) + estimateTokens(u) <= PROMPT_BUDGET);
  assert.ok(sent.every((b) => b.max_tokens == null || b.max_tokens <= 4000));
});

/* ---------------- 4. Blueprint Gen-3 « Cross-Venue Lead-Lag & Spectral Filter » ---------------- */

test("spectral_gate : porte fermée au-delà de max_absorption, ouverte sans donnée ; bornes validées", () => {
  const b = { type: "spectral_gate", weight: 0.1, params: { max_absorption: 0.8 } };
  assert.deepEqual(blockSignal(b, { c: [1], absorption: [0.85] }, 0), { gate: 0 });
  assert.deepEqual(blockSignal(b, { c: [1], absorption: [0.6] }, 0), { gate: 1 });
  assert.deepEqual(blockSignal(b, { c: [1] }, 0), { gate: 1 });
  const lib = quantVaultLibrary(NOW).find((x) => x.id === "vault-chimera-crossvenue-spectral");
  assert.equal(validateBlueprint({ ...lib.blueprint, blocks: [{ ...b, params: { max_absorption: 1.2 } }] }).ok, false);
});

test("Gen-3 Chimera : valide, lignée gardée, protocole 35 graines réussi (PF hors Labo > 1,20, DD < 10 %, survie 100 %), qualifié D1Q", () => {
  const lib = quantVaultLibrary(NOW).filter((x) => x.id === "vault-chimera-crossvenue-spectral");
  assert.equal(lib.length, 1);
  const e = lib[0];
  assert.equal(e.gen, "Gen-3"); assert.equal(e.protocol, "35"); assert.equal(e.parents.length, 2);
  assert.ok(e.blueprint.blocks.some((b) => b.type === "spectral_gate" && b.params.max_absorption === 0.8));
  assert.ok(e.blueprint.blocks.some((b) => b.type === "linear_ml_score" && b.params.features.includes("pm_move")));
  const p = runProtocol35({ ...e.blueprint, family: e.family });
  assert.equal(p.pass, true, p.why.join(" ; "));
  assert.ok(p.oosPooled.profitFactor > 1.2 && p.maxDrawdown < 0.1 && p.survival === 1);
  assert.equal(Object.values(p.sets).reduce((a, s) => a + s.trades, 0) - p.sets.lab.trades, p.oosPooled.trades);   // 30 graines hors Labo réunies
  const st = admitBlueprints(emptyLeagues(), lib, { now: NOW });
  const got = st.entries[0];
  assert.equal(got.division, "D1Q", got.outReason); assert.equal(got.d1.protocol35.pass, true); assert.equal(got.gen, "Gen-3");
});

test("protocole 35 graines : un Blueprint qui passe le Labo mais pas le hors-échantillon est refusé, raison documentée", () => {
  const bad = { name: "bruit", thesis: "aucun avantage", universe: ["HL_CRYPTO"], side: "both", horizon_hours: 24,
    blocks: [{ type: "momentum", weight: 1, params: { lookback: 3 } }], entry: { score_above: 0.1 }, exit: { stop_atr: 0.8, take_profit_atr: 0.9, max_hold_hours: 6 } };
  const p = runProtocol35(bad);
  assert.equal(p.pass, false); assert.ok(p.why.length >= 1);
  const st = admitBlueprints(emptyLeagues(), [{ id: "t-bad", name: "bruit", protocol: "35", blueprint: bad, source: { src: "vault" } }], { now: NOW,
    bench: () => ({ trades: 100, profitFactor: 1.5, winRate: 0.5, maxDrawdown: 0.05, sharpe: 1, psr: 0.9, stressSurvivalRate: 1 }) });
  assert.equal(st.entries[0].division, "OUT"); assert.match(st.entries[0].outReason, /protocole 35 graines/);
});

/* ---------------- 5. panneau web : modèle de présentation et repli gracieux ---------------- */

function loadCore() {
  const ctx = { globalThis: {} };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../../public/chimera_core.js", import.meta.url), "utf8") + "\nglobalThis.ChimeraCore = ChimeraCore;", ctx);
  return ctx.globalThis.ChimeraCore;
}

test("panneau Chimera : repli gracieux (fichier absent, vide, partiel) et rendu des sections", () => {
  const C = loadCore();
  for (const d of [null, undefined, {}, { top: null, spectral: "?" }, "texte", { bayes: { active: { m: "x" } } }]) {
    const m = C.model(d);
    assert.equal(m.empty, true); assert.deepEqual([m.rows.length, m.weights.length, m.leads.length], [0, 0, 0]); assert.equal(m.gauge, null);
  }
  const m = C.model({ at: "2026-12-03T12:00:00Z", spectral: { regime: "ROTATION", absorption: 0.6748, blockTechShorts: true, techDivergence: 0.67, loadings: { BTC: { f1: 0.4, f2: -0.29, block: "crypto" } } },
    top: [{ q: "Will Bitcoin dip to $57,500 in December?", asset: "BTC", kind: "touch_down", pPM: 0.735, pHL: 0.839, dP: -0.104, z: -1.51, side: "LONG Yes", ev: 0.14, confidence: 0.69, T_days: 29.9 }],
    leadLag: [{ type: "pm_leads", asset: "XRP", side: "LONG", q: "Will XRP dip to $0.80?", pmMove2h: -0.09, hlImplied2h: 0.004, confidence: 0.45 }],
    bayes: { regime: "ROTATION", active: { "openai/gpt-oss-120b": 1.35, "gemini-3.5-flash-lite": 0.72 }, table: { ROTATION: { models: { "openai/gpt-oss-120b": { n: 10, p: 0.75 } } } } }, stats: { parsed: 96, priced: 89, signals: 3, leadLag: 1 } });
  assert.equal(m.empty, false); assert.equal(m.regime.id, "ROTATION"); assert.equal(m.gauge.herding, false); close(m.gauge.pct, 67.48, 1e-6); assert.equal(m.gauge.threshold, 72);
  assert.equal(m.rows[0].pPM, "73,5 %"); assert.equal(m.rows[0].dP, "-10,4 pts"); assert.equal(m.rows[0].tone, "up");
  assert.equal(m.weights[0].model, "openai/gpt-oss-120b"); assert.equal(m.weights[0].mult, "1,35×"); assert.equal(m.weights[1].tone, "down");
  assert.equal(m.leads[0].text, "Polymarket mène · XRP → LONG"); assert.equal(m.techBlock, true);
  // le panneau est enregistré, chargé par la page et inclus dans le site publié
  const core = readFileSync(new URL("../../public/core.js", import.meta.url), "utf8"), idx = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8"), snap = readFileSync(new URL("../../scripts/snapshot.mjs", import.meta.url), "utf8");
  assert.match(core, /id: "chimera"/); assert.match(idx, /chimera_core\.js[\s\S]*chimera\.js/); assert.match(snap, /"chimera_core\.js", "chimera\.js"/);
  assert.match(readFileSync(new URL("../../public/chimera.js", import.meta.url), "utf8"), /App\.views\.chimera/);
});

test("jeton Non manquant (marché suivi par pm_history, issue Oui seule) : résolu par le CLOB, gardé en cache, signal LONG Non retenu", async () => {
  const NOW2 = Date.UTC(2026, 11, 3, 0, 10), H2 = 3600e3, CID = "0x01c4f328aefc2054b29c05e989ce60eb39000000000000000000000000000000";
  // BTC très calme (σ plancher) à 59 000 $, Polymarket paie 40 % un passage sous 30 000 $ en 4 semaines : LONG Non
  const t = Array.from({ length: 400 }, (_, i) => NOW2 - (399 - i) * H2), series = { BTC: { t, c: t.map((_, i) => 59_000 * (1 + 0.001 * Math.sin(i))), funding: t.map(() => 0) } };
  const pmHistory = { pm: { [`${CID}|Yes`]: { cid: CID, outcome: "Yes", title: "Will Bitcoin dip to $30,000 in December?", token: "111", pts: [[NOW2 - 2 * H2, 0.4], [NOW2 - H2, 0.4], [NOW2, 0.4]] } } };
  const pmMarkets = { [CID]: { title: "Will Bitcoin dip to $30,000 in December?", endDate: "2027-01-01" } };
  // avant : pas de jeton Non → le signal est écarté sans bruit
  const before = crossVenueScan({ pmHistory, pmMarkets, series, now: NOW2 });
  assert.equal(before.top[0]?.side, "LONG No"); assert.equal(before.top[0].noToken, null);
  assert.deepEqual(crossVenueCandidates(before, { minConf: 0 }), []);
  assert.deepEqual(thresholdMarkets({ pmHistory, pmMarkets, now: NOW2 }).filter((m) => !m.no?.token).map((m) => m.cid), [CID]);
  // résolution : relevé des baleines sans le jeton Non, puis CLOB /markets/{cid}
  const known = pmTokensFromSnapshot({ pm: [{ positions: [{ cid: CID, outcome: "Yes", token: "111" }] }] }, pmHistory);
  assert.deepEqual(known[CID.toLowerCase()], { Yes: "111" });
  let calls = 0;
  const fetchTokens = async (cid) => { calls++; assert.equal(cid, CID.toLowerCase()); return [{ token: "111", outcome: "Yes" }, { token: "222", outcome: "No" }]; };
  const r = await resolvePmTokens([CID], pmMarkets, { known, fetchTokens, now: NOW2 });
  assert.equal(calls, 1); assert.equal(r.filled, 1); assert.deepEqual(r.errors, []);
  assert.equal(pmTokenOf(r.cache, CID, "No"), "222"); assert.equal(pmMarkets[CID].tokens, undefined);        // cache d'origine intact
  const after = crossVenueScan({ pmHistory, pmMarkets: r.cache, series, now: NOW2 });
  assert.equal(after.top[0].noToken, "222"); assert.equal(after.top[0].yesToken, "111");
  const c = crossVenueCandidates(after, { minConf: 0 });
  assert.equal(c.length, 1); assert.equal(c[0].token, "222"); assert.equal(c[0].outcome, "No");
  // déjà en cache : aucun nouvel appel ; marché introuvable : un essai par jour, erreur explicite
  await resolvePmTokens([CID], r.cache, { fetchTokens, now: NOW2 + H2 }); assert.equal(calls, 1);
  const bad = await resolvePmTokens(["0x" + "ab".repeat(32)], {}, { fetchTokens: async () => { calls++; throw new Error("HTTP 404"); }, now: NOW2 });
  assert.match(bad.errors[0], /CLOB 0xabababab… : HTTP 404/);
  await resolvePmTokens(["0x" + "ab".repeat(32)], bad.cache, { fetchTokens: async () => { calls++; return []; }, now: NOW2 + H2 }); assert.equal(calls, 2);
  // sans réseau (fetchTokens null) : rien n'est inventé ; plafond d'appels par cycle
  assert.equal((await resolvePmTokens([CID], {}, { now: NOW2 })).filled, 0);
  const many = Array.from({ length: 20 }, (_, i) => "0x" + String(i).padStart(64, "0"));
  assert.equal((await resolvePmTokens(many, {}, { fetchTokens: async () => [{ token: "1", outcome: "Yes" }, { token: "2", outcome: "No" }], max: 15, now: NOW2 })).calls, 15);
});

test("relevé mal lu (avant correctif du parseur) : lignes écartées de l'affichage et compteur recalculé", () => {
  const ctx = { globalThis: {} }; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../../public/chimera_core.js", import.meta.url), "utf8") + "\nglobalThis.ChimeraCore = ChimeraCore;", ctx);
  const row = (q, kind, T_days) => ({ q, kind, T_days, pPM: 0.1, pHL: 0.2, dP: -0.1, side: "LONG Yes" });
  const m = ctx.globalThis.ChimeraCore.model({ stats: { signals: 4 }, top: [row("Will NVIDIA (NVDA) hit (LOW) $88 in December?", "touch_up", 9), row("NVIDIA Q4 revenue above $121B?", "above", 64),
    row("NVIDIA finish week of November 9 above $170?", "above", 322), row("Bitcoin above $80k?", "above", 9)] });
  assert.equal(m.rows.length, 1); assert.equal(m.dropped, 3); assert.equal(m.stats.signals, 1);
});
