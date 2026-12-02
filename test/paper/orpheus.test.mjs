// Project Orpheus : résonance acoustique L2 (DFT), hypnose lexicale de la foule (Zipf / LZW), bugs de convexité Polymarket.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dft, computeAcousticResonance, acousticMap, tokens, lzwRate, lexicalStats, measureCrowdHypnosis, findPolymarketConvexityBugs } from "../../lib/paper/orpheus.mjs";
import { attacks, redTeam } from "../../lib/paper/red_team.mjs";

const NOW = Date.UTC(2026, 11, 2, 12), H = 3600e3;
const rng = (seed) => { let a = seed >>> 0; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u()); };

/* ---------------- 1. DFT ---------------- */

test("DFT : sinusoïde pure → pic à sa fréquence, pureté élevée, MECHANICAL ; bruit blanc → ORGANIC ; Parseval", () => {
  const n = 64, sine = Array.from({ length: n }, (_, t) => Math.sin((2 * Math.PI * 8 * t) / n));
  const P = dft(sine); assert.equal(P.indexOf(Math.max(...P)), 8);
  const x = [1, -2, 3, 0.5], Px = dft(x), energy = x.reduce((a, v) => a + v * v, 0);
  // Parseval (N pair) : Σ|x|² = (P₀ + 2 Σ P_k (0 < k < N/2) + P_{N/2}) / N
  assert.ok(Math.abs((Px[0] + 2 * Px[1] + Px[2]) / x.length - energy) < 1e-9);
  const s = computeAcousticResonance(sine);
  assert.equal(s.verdict, "MECHANICAL"); assert.ok(s.purity > 0.9, String(s.purity)); assert.equal(s.peakBin, 8); assert.equal(s.period, 8);
  const z = rng(5), noise = computeAcousticResonance(Array.from({ length: n }, () => z()));
  assert.equal(noise.verdict, "ORGANIC"); assert.ok(noise.purity <= noise.noiseLevel, String(noise.purity));   // sous le 97,5e centile des permutations
  // sinusoïde noyée dans un bruit modéré : toujours détectée
  const z2 = rng(9), mixed = computeAcousticResonance(sine.map((v) => v + 0.3 * z2()));
  assert.equal(mixed.verdict, "MECHANICAL");
  assert.equal(computeAcousticResonance([1, 2, 3]), null); assert.equal(computeAcousticResonance(Array(20).fill(5)).verdict, "FLAT");
});

test("carnet L2 : échelle d'ordres périodique (iceberg rechargé tous les 4 niveaux) → mécanique ; carnet irrégulier → organique", () => {
  const ladder = (k) => Array.from({ length: 20 }, (_, i) => [100 - i * (k ? 0.1 : -0.1), i % 4 === 0 ? 50 : 5]);
  const z = rng(11), messy = Array.from({ length: 20 }, (_, i) => [100 - i * 0.1, Math.abs(10 + 6 * z())]);
  const m = acousticMap({ books: { ICE: { bids: ladder(1), asks: ladder(0) }, ORG: { bids: messy, asks: messy.map(([p, s]) => [p + 5, s * (1 + 0.3 * z())]) } } });
  assert.equal(m.ICE.spatial.verdict, "MECHANICAL"); assert.equal(m.ICE.mechanical, true);
  assert.equal(m.ORG.spatial.verdict, "ORGANIC"); assert.equal(m.ORG.mechanical, false);
  // série temporelle du déséquilibre (ecology_state.json) : oscillation régulière d'un TWAP
  const pts = Array.from({ length: 40 }, (_, i) => [NOW - (40 - i) * H, 1e8, 5e6 * (1 + 0.4 * Math.sin((2 * Math.PI * i) / 6)), 5e6, 0]);
  assert.equal(acousticMap({ ecology: { coins: { TW: pts } } }).TW.temporal.verdict, "MECHANICAL");
});

/* ---------------- 2. hypnose lexicale ---------------- */

const DIVERSE = ["Bitcoin ETF inflows rose as treasury yields eased", "Analysts debate miner revenue after halving", "Solana validators upgrade client software", "Macro data shows softer inflation print",
  "Options desk sees skew flattening into expiry", "Exchange reserves decline for the third week", "Stablecoin supply expands on new issuance", "Funding rates normalize across perps venues",
  "Regulators publish guidance on custody", "Long-term holders distribute into strength", "Hashrate reaches record despite price chop", "Layer two activity climbs on lower fees"];
const posts = (texts, from, to, extra = {}) => texts.map((text, i) => ({ text, t: from + ((to - from) * i) / Math.max(1, texts.length - 1), tickers: ["BTC"], ...extra }));

test("lexique : tokens normalisés, LZW et HHI plus bas pour un discours répétitif, pente de Zipf", () => {
  assert.deepEqual(tokens("RT @whale: $BTC to the MOON!!! https://x.co/a 100x #bitcoin"), ["$btc", "moon", "100x", "bitcoin"]);
  assert.ok(lzwRate("moon moon moon moon moon moon moon moon") < lzwRate("bitcoin etf inflows rose as treasury yields eased"));
  const loop = lexicalStats(Array(30).fill("btc moon moon pump send it moon")), div = lexicalStats(DIVERSE);
  assert.ok(loop.hhi > 3 * div.hhi && loop.lzw < div.lzw && loop.diversity < div.diversity);
  assert.equal(loop.top[0][0], "moon"); assert.equal(lexicalStats([]), null);
});

test("hypnose de foule : discours qui s'effondre sur quelques mots → CROWD_HYPNOSIS (référence à taille égale) ; discours varié → LUCID", () => {
  const base = posts(Array.from({ length: 240 }, (_, i) => DIVERSE[i % DIVERSE.length] + " " + ["today", "update", "report", "thread", "note", "chart"][i % 6] + " " + i), NOW - 23 * H, NOW - 2.5 * H, { bias: 0 });
  const hyp = posts(Array.from({ length: 30 }, () => "BTC moon moon pump send it moon"), NOW - 1.5 * H, NOW - 0.1 * H, { bias: 0.8 });
  const r = measureCrowdHypnosis([...base, ...hyp], { now: NOW });
  assert.equal(r.BTC.state, "CROWD_HYPNOSIS"); assert.ok(r.BTC.hhiRatio >= 2 && r.BTC.lzwDrop >= 0.15); assert.equal(r.BTC.bias, 0.8); assert.ok(r.BTC.baseChunks >= 2);
  const calm = posts(Array.from({ length: 30 }, (_, i) => DIVERSE[(i * 5) % DIVERSE.length] + " recap " + (1000 + i)), NOW - 1.5 * H, NOW - 0.1 * H);
  assert.equal(measureCrowdHypnosis([...base, ...calm], { now: NOW }).BTC.state, "LUCID");
  // sous 20 posts récents : jamais d'hypnose ; posts trop anciens ignorés
  assert.equal(measureCrowdHypnosis([...base, ...hyp.slice(0, 10)], { now: NOW }).BTC.state, "LUCID");
  assert.deepEqual(measureCrowdHypnosis(posts(["old"], NOW - 50 * H, NOW - 50 * H), { now: NOW }), {});
});

/* ---------------- 3. convexité Polymarket ---------------- */

const mk = (q, kind, K, pPM, end, asset = "BTC") => ({ cid: "0x" + Math.round(K), q, asset, kind, K, pPM, end });
test("convexité : inversion de strike, inversion d'échéance, doublon divergent ; marchés cohérents → aucun bug", () => {
  const dec = "2026-12-31T23:59:00Z", mid = "2026-12-15T23:59:00Z";
  const bugs = findPolymarketConvexityBugs({ markets: [
    mk("dip 55k Dec", "touch_down", 55000, 0.60, dec), mk("dip 57.5k Dec", "touch_down", 57500, 0.55, dec),   // inversion : 55k plus probable que 57,5k
    mk("reach 70k Dec", "touch_up", 70000, 0.20, dec), mk("reach 75k Dec", "touch_up", 75000, 0.10, dec),     // cohérent
    mk("dip 50k mid-Dec", "touch_down", 50000, 0.30, mid), mk("dip 50k Dec", "touch_down", 50000, 0.25, dec),  // inversion d'échéance
  ] });
  const strike = bugs.find((b) => b.type === "strike_monotonicity"), cal = bugs.find((b) => b.type === "calendar_monotonicity");
  assert.equal(strike.gap, 0.05); assert.equal(strike.rich.K, 55000); assert.equal(strike.cheap.K, 57500); assert.equal(strike.cost, 0.95);   // 0,55 + (1 − 0,60) < 1
  assert.equal(cal.gap, 0.05); assert.equal(cal.rich.end, "2026-12-15"); assert.equal(cal.cost, 0.95);
  assert.ok(!bugs.some((b) => b.asset === "BTC" && b.kind === "touch_up"));
  assert.equal(bugs.length, 2);
  const dup = findPolymarketConvexityBugs({ markets: [mk("dip 55k in December", "touch_down", 55000, 0.58, dec), mk("dip 55k by Dec 31", "touch_down", 55000, 0.545, dec)] });
  assert.equal(dup[0].type, "duplicate_divergence"); assert.equal(dup[0].gap, 0.035);
  // 1 point pile (artefact flottant 0,545 − 0,535) : sous la tolérance
  assert.equal(findPolymarketConvexityBugs({ markets: [mk("a", "touch_down", 55000, 0.545, dec), mk("b", "touch_down", 55000, 0.535, dec)] }).length, 0);
  assert.deepEqual(findPolymarketConvexityBugs(null), []);
});

/* ---------------- 4. Saboteur : attaque HYPNOSIS_LOCK ---------------- */

test("Saboteur : HYPNOSIS_LOCK (critique) quand le trade suit une foule hypnotisée ; à contre-foule, pas d'attaque", () => {
  const hypnosis = { BTC: { state: "CROWD_HYPNOSIS", bias: 0.7, hhiRatio: 3.1, lzwDrop: 0.4, top: [["moon", 30], ["pump", 12]] } };
  const L = { id: "L", venue: "hl", type: "whale", coin: "BTC", side: "long", metrics: {} }, S = { ...L, id: "S", side: "short" };
  assert.deepEqual(attacks(L, { hypnosis }).map((x) => x.id), ["hypnosis"]); assert.match(attacks(L, { hypnosis })[0].detail, /moon pump/);
  assert.deepEqual(attacks(S, { hypnosis }), []);
  assert.deepEqual(attacks(L, { hypnosis: { BTC: { ...hypnosis.BTC, state: "LUCID" } } }), []);
  const r = redTeam([{ id: "L", action: "OPEN", conviction: 80 }, { id: "S", action: "OPEN", conviction: 80 }], { candidates: [L, S] }, { hypnosis });
  assert.equal(r.decisions.find((d) => d.id === "L").sizeMult, 0.5); assert.equal(r.decisions.find((d) => d.id === "S").sizeMult, undefined);
  // avec une deuxième faille (corrélation fantôme), veto
  const spectral = { loadings: { BTC: { f1: 0.5 }, ETH: { f1: 0.5 }, SOL: { f1: 0.5 } } }, portfolio = { positions: [{ venue: "hl", coin: "ETH", side: "long" }, { venue: "hl", coin: "SOL", side: "long" }] };
  const v = redTeam([{ id: "L", action: "OPEN", conviction: 80 }], { candidates: [L] }, { hypnosis, spectral, portfolio });
  assert.equal(v.vetoed.length, 1); assert.match(v.vetoed[0].reason, /HYPNOSIS_LOCK/);
});

/* ---------------- 5. panneau Orpheus ---------------- */

test("panneau Orpheus : repli gracieux et rendu (bugs, foule, acoustique)", () => {
  const ctx = { globalThis: {} }; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../../public/chimera_core.js", import.meta.url), "utf8") + "\nglobalThis.ChimeraCore = ChimeraCore;", ctx);
  const J = (x) => JSON.parse(JSON.stringify(x)), C = ctx.globalThis.ChimeraCore;
  for (const d of [null, {}, { convexity: "x", hypnosis: 3, acoustic: null }]) { const m = J(C.orpheusModel(d)); assert.equal(m.empty, true); assert.deepEqual([m.bugs.length, m.crowd.length, m.acoustic.length], [0, 0, 0]); }
  assert.equal(J(C.model(null)).orpheus.empty, true);
  const m = J(C.orpheusModel({ convexity: [{ type: "strike_monotonicity", asset: "BTC", gap: 0.05, cost: 0.95, rich: { q: "dip 55k", p: 0.6 }, cheap: { q: "dip 57.5k", p: 0.55 }, trade: "OUI 57,5k + NON 55k" }],
    hypnosis: { BTC: { state: "CROWD_HYPNOSIS", posts: 30, hhiRatio: 3.12, lzwDrop: 0.41, top: [["moon", 30]] }, ETH: { state: "LUCID", posts: 40, hhiRatio: 0.9, lzwDrop: -0.05, top: [] } },
    acoustic: { ETH: { spatial: { purity: 0.2, period: null }, mechanical: false }, BTC: { spatial: { purity: 0.81, period: 4 }, mechanical: true } } }));
  assert.equal(m.bugs[0].type, "Inversion de strike"); assert.equal(m.bugs[0].gap, "5,0 pts"); assert.equal(m.bugs[0].cost, "0,950");
  assert.equal(m.crowd[0].state, "Hypnose"); assert.equal(m.crowd[0].lzw, "−41 %"); assert.equal(m.hypnotized, 1);
  assert.equal(m.acoustic[0].coin, "BTC"); assert.equal(m.acoustic[0].spatial, "81 %");
  assert.match(readFileSync(new URL("../../public/chimera.js", import.meta.url), "utf8"), /Orpheus · Acoustique, Lexique & Convexité/);
});
