// Project Dionysos : horloge thermodynamique, Hurst, écologie Lotka-Volterra, Saboteur Red-Team, immunité Gen-4, panneau.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { hurstRS, expectedRS, thermoState, temperatureClass, hurstPhase, thermoVeto, thermoMap, pmJumpSeries } from "../../lib/paper/thermodynamics.mjs";
import { updateEcology, trapScore, ecologyMap, predatorVeto, LV_CFG, ECO_BASKET, collectBooks } from "../../lib/paper/predator_prey.mjs";
import { attacks, redTeam, logRedTeam } from "../../lib/paper/red_team.mjs";
import { physicsAt, antigenOf, autopsy, vaccinate, immuneLibrary } from "../../lib/paper/immune_evolution.mjs";
import { quantVaultLibrary } from "../../lib/paper/quant_vault.mjs";
import { admitBlueprints, emptyLeagues, relegationReason } from "../../lib/paper/league_engine.mjs";
import { runProtocol35 } from "../../lib/paper/synthetic_market.mjs";
import { blockSignal } from "../../lib/paper/blueprint_eval.mjs";
import { validateBlueprint } from "../../lib/paper/blueprint.mjs";
import { executeDecisions } from "../../lib/paper/execute.mjs";
import { initialPortfolio, FILES, PUBLIC_PAPER_FILES } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 11, 2, 12), H = 3600e3;
const close = (a, b, eps = 1e-3, m) => assert.ok(Math.abs(a - b) <= eps, m ?? `${a} ≠ ${b}`);
const rng = (seed) => { let a = seed >>> 0; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u()); };
const ar = (phi, n, seed) => { const z = rng(seed), x = []; let p = 0; for (let i = 0; i < n; i++) { p = phi * p + z(); x.push(p); } return x; };
// série de prix horaire à partir de rendements
const series = (rets, p0 = 100) => { const c = [p0], t = [NOW - rets.length * H]; rets.forEach((r, i) => { c.push(c[i] * Math.exp(r)); t.push(NOW - (rets.length - 1 - i) * H); }); return { t, c, funding: c.map(() => 0) }; };
const median = (xs) => { const b = [...xs].sort((a, c) => a - c); return b[b.length >> 1]; };

/* ---------------- 1. Hurst et entropie ---------------- */

test("Hurst R/S corrigé : anti-persistant < 0,42 < bruit < 0,58 < persistant ; E[R/S] d'Anis-Lloyd croissant", () => {
  const H = (phi) => median(Array.from({ length: 15 }, (_, k) => hurstRS(ar(phi, 256, 100 + k))));
  assert.ok(H(-0.6) < 0.42, String(H(-0.6))); assert.ok(H(0.7) > 0.58, String(H(0.7)));
  const hw = H(0); assert.ok(hw > 0.4 && hw < 0.55, String(hw));
  assert.ok(H(-0.6) < H(0) && H(0) < H(0.3) && H(0.3) < H(0.7));
  assert.equal(hurstPhase(0.3), "CRYSTALLINE"); assert.equal(hurstPhase(0.5), "NOISE"); assert.equal(hurstPhase(0.6), "TRANSITION"); assert.equal(hurstPhase(0.7), "BALLISTIC");
  assert.ok(expectedRS(16) < expectedRS(64)); assert.equal(hurstRS([1, 2, 3]), null);
});

test("entropie : marché plat → FROZEN / COLD, choc → CRITICAL_SURGE ; τ₂₄ en heures d'information ; lookback contracté", () => {
  const z = rng(7), base = Array.from({ length: 330 }, () => 0.004 * z());
  const flat = series([...base, ...Array.from({ length: 12 }, () => 0.0002 * z())]);
  const sFlat = thermoState(flat);
  assert.ok(["FROZEN", "COLD"].includes(sFlat.temperature), sFlat.temperature); assert.equal(sFlat.frozenMomentum, true); assert.ok(sFlat.tau24 < 24);
  const shock = series([...base, ...[0.05, -0.06, 0.07, -0.05, 0.06, -0.08]]);
  const sShock = thermoState(shock);
  assert.equal(sShock.temperature, "CRITICAL_SURGE"); assert.ok(sShock.T > 1.8 && sShock.lookbackScale < 1 && sShock.lookbackScale >= 0.35); assert.ok(sShock.tau24 > sFlat.tau24);
  assert.equal(temperatureClass(0.5), "FROZEN"); assert.equal(temperatureClass(1), "WARM"); assert.equal(temperatureClass(2), "CRITICAL_SURGE");
  assert.equal(thermoState({ t: [1], c: [1] }), null);
  // l'open interest et les cotes Polymarket ajoutent de l'information
  const oi = shock.t.map((t, i) => [t, 1e6 * (1 + (i > shock.t.length - 4 ? 0.3 * (i % 2) : 0))]);
  const withOi = thermoState(shock, { oi }); assert.equal(withOi.inputs.oi, true); assert.ok(withOi.bitsPerHour >= sShock.bitsPerHour);
  const m = thermoMap({ A: shock, B: { t: [1], c: [1] } }); assert.deepEqual(Object.keys(m), ["A"]);
  const pj = pmJumpSeries({ markets: [{ cid: "0x1", asset: "BTC" }] }, { pm: { "0x1|Yes": { pts: [[0, 0.5], [H, 0.6], [2 * H, 0.55]] } } });
  assert.deepEqual(pj.BTC.map(([, v]) => Math.round(v * 100) / 100), [0.1, 0.05]);
});

test("règles de phase sur le livre Paper : bruit → conviction + 8 ; balistique → pas de contre-tendance", () => {
  const dossier = { candidates: [{ id: "a", venue: "hl", type: "whale", coin: "BTC", side: "long", metrics: { trend_7d: 0.05 } }, { id: "b", venue: "hl", type: "whale", coin: "ETH", side: "short", metrics: { trend_7d: 0.05 } }] };
  const thermo = { BTC: { phase: "NOISE", hurst: 0.5 }, ETH: { phase: "BALLISTIC", hurst: 0.7 } };
  const v = thermoVeto([{ id: "a", action: "OPEN", conviction: 65 }, { id: "b", action: "OPEN", conviction: 90 }], dossier, thermo, { minConviction: 60 });
  assert.deepEqual(v.decisions, []); assert.match(v.vetoed[0].reason, /marche aléatoire.*65 < 68/); assert.match(v.vetoed[1].reason, /balistique/);
  assert.equal(thermoVeto([{ id: "a", action: "OPEN", conviction: 70 }], dossier, thermo, { minConviction: 60 }).decisions.length, 1);
});

/* ---------------- 2. Lotka-Volterra ---------------- */

const hist = (n, { oi = (i) => 1e8, bid = (i) => 5e6, ask = (i) => 5e6, f = 0.00005 } = {}) => Array.from({ length: n }, (_, i) => [NOW - (n - 1 - i) * H, oi(i), bid(i), ask(i), f]);

test("bascule Lotka-Volterra : OI qui gonfle + profondeur qui s'effondre → piège armé, sens du troupeau ; statique plafonnée", () => {
  const z = rng(3);
  // longs encombrés (funding positif), OI +6 %/h sur les 3 dernières heures, bids divisés par 4
  const h = hist(40, { oi: (i) => 1e8 * (1 + 0.002 * z()) * (i >= 37 ? Math.pow(1.06, i - 36) : 1), bid: (i) => (i >= 37 ? 1.2e6 : 5e6 * (1 + 0.05 * z())), f: 0.00008 });
  const s = trapScore(h, { funding: 0.00008, liqWall: { long: 0.3, short: 0 } });
  assert.equal(s.crowd, "long"); assert.equal(s.dynamic, true); assert.equal(s.tipping, true); assert.equal(s.phase, "PREDATOR_BLOOM");
  assert.ok(s.trap_score <= -0.6, String(s.trap_score));                                   // piège à acheteurs : cascade de longs
  // shorts encombrés : signe opposé
  const hs = hist(40, { oi: (i) => 1e8 * (1 + 0.002 * z()) * (i >= 37 ? Math.pow(1.06, i - 36) : 1), ask: (i) => (i >= 37 ? 1.2e6 : 5e6 * (1 + 0.05 * z())), f: -0.00008 });
  assert.ok(trapScore(hs, { funding: -0.00008 }).trap_score >= 0.6);
  // calme : pas de piège ; sans historique : partie statique seule, plafonnée à 0,5
  assert.ok(Math.abs(trapScore(hist(40, { oi: (i) => 1e8 * (1 + 0.002 * z()), bid: (i) => 5e6 * (1 + 0.05 * z()) }), { funding: 0.00001 }).trap_score) < 0.3);
  const st = trapScore([], { funding: 0.0002, liqWall: { long: 0.6, short: 0 } });
  assert.equal(st.dynamic, false); assert.ok(Math.abs(st.trap_score) <= LV_CFG.staticCap + 1e-9);
  assert.equal(trapScore([], { funding: 0 }).crowd, null);
});

test("état écologique : un point par heure, 96 au plus ; veto prédateur et amplification contrarienne", () => {
  let st = null;
  for (let k = 0; k < 100; k++) st = updateEcology(st, { markets: { BTC: { oi: 1e8 + k, funding: 0.00001 } }, books: {}, coins: ["BTC", "ETH"], now: NOW + k * H });
  assert.equal(st.coins.BTC.length, 96); assert.equal(st.coins.ETH, undefined);
  st = updateEcology(st, { markets: { BTC: { oi: 2e8, funding: 0.00001 } }, books: { BTC: { bids: [[100, 10]], asks: [[101, 5]] } }, coins: ["BTC"], now: NOW + 99 * H + 60e3 });
  assert.equal(st.coins.BTC.length, 96); assert.deepEqual(st.coins.BTC.at(-1).slice(1, 4), [2e8, 1000, 505]);   // même heure : point remplacé
  const dossier = { candidates: [{ id: "L", venue: "hl", type: "whale", coin: "BTC", side: "long" }, { id: "S", venue: "hl", type: "whale", coin: "BTC", side: "short" }] };
  const eco = { BTC: { trap_score: -0.7, crowd: "long", dynamic: true, phase: "PREDATOR_BLOOM" } };
  const r = predatorVeto([{ id: "L", action: "OPEN", conviction: 70 }, { id: "S", action: "OPEN", conviction: 70, via: "vote" }], dossier, eco);
  assert.deepEqual(r.vetoed.map((x) => x.id), ["L"]); assert.equal(r.decisions[0].conviction, 77); assert.match(r.decisions[0].via, /contrarien LV/);
  // lecture statique seule : jamais de veto
  assert.equal(predatorVeto([{ id: "L", action: "OPEN", conviction: 70 }], dossier, { BTC: { ...eco.BTC, dynamic: false } }).vetoed.length, 0);
  assert.equal(ecologyMap(st, { markets: { BTC: { funding: 0.00001 } } }).BTC.histPoints, 96);
  assert.equal(FILES.ecology, "ecology_state.json"); assert.ok(!PUBLIC_PAPER_FILES.includes("ecology_state.json"));
});

/* ---------------- 3. Saboteur Red-Team ---------------- */

test("Saboteur : 5 attaques, veto à 2 failles, taille ÷ 2 sur une faille critique, contre-signal cross-venue, journal cumulé", () => {
  const thermo = { BTC: { hurst: 0.5, temperature: "COLD" }, ETH: { hurst: 0.3, temperature: "WARM" }, SOL: { hurst: 0.3, temperature: "WARM" } };
  const eco = { BTC: { trap_score: -0.5, crowd: "long" } };
  const spectral = { loadings: { BTC: { f1: 0.4 }, ETH: { f1: 0.4 }, SOL: { f1: 0.4 }, HYPE: { f1: 0.4 } } };
  const portfolio = { positions: [{ venue: "hl", coin: "ETH", side: "long" }, { venue: "hl", coin: "HYPE", side: "long" }] };
  const btc = { id: "btc", venue: "hl", type: "whale", coin: "BTC", side: "long", metrics: { range_pos_7d: 0.95, funding_apr: 0.4 } };
  const ids = attacks(btc, { thermo, eco, spectral, portfolio }).map((h) => h.id).sort();
  assert.deepEqual(ids, ["entropy", "lag", "phantom", "trap"]);                                // 4 attaques sur 5
  const pmLong = { id: "pm", venue: "pm", type: "pmmove", token: "t", metrics: { price: 0.93 } };
  assert.deepEqual(attacks(pmLong, {}).map((h) => h.id), ["longshot"]);
  assert.deepEqual(attacks({ ...pmLong, metrics: { price: 0.5, liquidity_usd: 200 } }, {}).map((h) => h.label), ["illiquidité Polymarket"]);
  assert.deepEqual(attacks({ ...pmLong, metrics: { price: 0.5 } }, { pmBooks: { t: { asks: [] } } }).map((h) => h.label), ["carnet Polymarket vide"]);
  const sol = { id: "sol", venue: "hl", type: "whale", coin: "SOL", side: "long", metrics: { range_pos_7d: 0.5 } };
  const dossier = { candidates: [btc, pmLong, sol, { ...btc, id: "btcxv", metrics: { ...btc.metrics, xv_bias: 0.5 } }] };
  const ds = ["btc", "pm", "sol", "btcxv"].map((id) => ({ id, action: "OPEN", conviction: 80, via: "unanimité" }));
  const r = redTeam(ds, dossier, { thermo, eco, spectral, portfolio });
  assert.deepEqual(r.vetoed.map((x) => x.id), ["btc"]); assert.match(r.vetoed[0].reason, /Red-Team : 4 failles/);
  assert.equal(r.decisions.find((d) => d.id === "pm").sizeMult, 0.5);                           // une faille critique (longshot)
  assert.equal(r.decisions.find((d) => d.id === "sol").sizeMult, 0.5);                          // corrélation fantôme seule
  assert.equal(r.decisions.find((d) => d.id === "btcxv").sizeMult, 0.5);                        // contre-signal : pas de veto, taille ÷ 2
  assert.deepEqual(r.report.map((x) => x.verdict), ["veto", "halve", "halve", "halve"]);
  const log = logRedTeam(logRedTeam(null, r, NOW), r, NOW + H);
  assert.deepEqual([log.total, log.vetoes, log.halved, log.log.length], [8, 2, 6, 8]);
});

test("exécution : la taille ÷ 2 du Saboteur réduit l'ordre (jamais d'agrandissement)", async () => {
  const c = { id: "pm|0xc|Yes", venue: "pm", type: "whale", cid: "0xc", token: "tok", outcome: "Yes", title: "T", pocket: "core", metrics: { price: 0.4 } };
  const deps = { fetchBook: async () => ({ asks: [[0.4, 1e6]], bids: [[0.39, 1e6]] }), fetchL2Book: async () => ({}) };
  const full = await executeDecisions(initialPortfolio(), [{ id: c.id, action: "OPEN", conviction: 80, horizonH: 24 }], { candidates: [c] }, { deps, now: NOW });
  const half = await executeDecisions(initialPortfolio(), [{ id: c.id, action: "OPEN", conviction: 80, horizonH: 24, sizeMult: 0.5 }], { candidates: [c] }, { deps, now: NOW });
  const big = await executeDecisions(initialPortfolio(), [{ id: c.id, action: "OPEN", conviction: 80, horizonH: 24, sizeMult: 3 }], { candidates: [c] }, { deps, now: NOW });
  close(half.portfolio.positions[0].cost, full.portfolio.positions[0].cost / 2, 0.05); close(big.portfolio.positions[0].cost, full.portfolio.positions[0].cost, 1e-6);
});

/* ---------------- 4. Immunité Gen-4 ---------------- */

test("portes physiques du moteur : hurst_gate, entropy_gate, trap_veto ; bornes validées", () => {
  const anti = series(ar(-0.6, 300, 5).map((x) => 0.003 * x)), trend = series(ar(0.8, 300, 6).map((x) => 0.003 * x));
  const g = (type, params, s, i = 290) => blockSignal({ type, weight: 0.1, params }, s, i);
  assert.deepEqual(g("hurst_gate", { min: 0, max: 0.45 }, anti), { gate: 1 }); assert.deepEqual(g("hurst_gate", { min: 0, max: 0.45 }, trend), { gate: 0 });
  assert.deepEqual(g("hurst_gate", { min: 0, max: 0.45 }, anti, 50), { gate: 0 });              // historique insuffisant : fermée
  const quiet = series([...ar(0, 250, 8).map((x) => 0.004 * x), ...Array(20).fill(0.00001)]);
  assert.deepEqual(g("entropy_gate", { min_temp: 0.85, max_temp: 10 }, quiet, 269), { gate: 0 });
  assert.deepEqual(g("trap_veto", { threshold: 0.6 }, { c: [1], trap: [-0.8] }, 0), { gate: 0 }); assert.deepEqual(g("trap_veto", { threshold: 0.6 }, { c: [1] }, 0), { gate: 1 });
  const bp = (blocks) => ({ name: "t", thesis: "t", universe: ["BTC"], side: "both", horizon_hours: 24, blocks, entry: { score_above: 0.2 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 24 } });
  assert.equal(validateBlueprint(bp([{ type: "momentum", weight: 1, params: { lookback: 5 } }, { type: "hurst_gate", weight: 0.1, params: { min: 0.7, max: 0.2 } }])).ok, false);
  assert.equal(validateBlueprint(bp([{ type: "momentum", weight: 1, params: { lookback: 5 } }, { type: "entropy_gate", weight: 0.1, params: { min_temp: 3, max_temp: 1 } }])).ok, false);
});

test("vaccination Gen-4 : autopsie des 5 pires trades, régime commun, porte ajoutée, protocole 35 exigé, une seule fois", () => {
  const t0 = NOW - 100 * H, s = series(ar(0.85, 400, 9).map((x) => 0.004 * x));
  const opens = [120, 160, 200, 240, 280, 320].map((i) => s.t[i]);
  const trades = opens.map((tOpen, k) => ({ T: "BTC", side: "long", pnl: k === 5 ? 20 : -10 - k, tOpen, tClose: tOpen + 5 * H }));
  const ph = physicsAt(s, opens[2]); assert.ok(ph.hurst > 0.58, String(ph.hurst)); assert.ok(ph.temp > 0);
  assert.deepEqual(antigenOf({ hurst: 0.7, temp: 1 }, "mean_reversion"), ["BALLISTIC_AGAINST_MR"]);
  assert.deepEqual(antigenOf({ hurst: 0.3, temp: 0.5 }, "trend_breakout"), ["CRYSTAL_AGAINST_TREND", "COLD_MARKET"]);
  const a = autopsy(trades, { BTC: s }, "mean_reversion");
  assert.equal(a.worst.length, 5); assert.equal(a.worst[0].pnl, -14); assert.equal(a.antigen, "BALLISTIC_AGAINST_MR"); assert.ok(a.support >= 3);
  const parent = { id: "mr-1", name: "Retour à la moyenne", family: "mean_reversion", division: "OUT", outReason: "D2 : PF 0.6 < 1", autopsy: { trades },
    blueprint: { name: "Retour à la moyenne", thesis: "fade", universe: ["BTC"], side: "both", horizon_hours: 24, blocks: [{ type: "bollinger_zscore", weight: 1, params: { period: 20, z: 2 } }], entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 24 } } };
  const v = vaccinate(parent, { BTC: s }, NOW);
  assert.equal(v.child.gen, "Gen-4"); assert.equal(v.child.protocol, "35"); assert.deepEqual(v.child.parents, ["mr-1"]); assert.equal(v.child.source.src, "immune");
  assert.deepEqual(v.child.blueprint.blocks.at(-1), { type: "hurst_gate", weight: 0.1, params: { min: 0, max: 0.55 } });
  assert.match(v.child.blueprint.name, /Gen-4 vacciné/);
  const st = { entries: [parent, { ...parent, id: "d2", division: "D2" }, { ...parent, id: "x", outReason: "D1 : PF bas" }] };
  const lib = immuneLibrary(st, { BTC: s }, NOW);
  assert.deepEqual(lib.items.map((x) => x.id), ["gen4-mr-1"]); assert.ok(st.entries[0].vaccinatedAt); assert.equal(st.entries[0].vaccine.antigen, "BALLISTIC_AGAINST_MR");
  assert.equal(immuneLibrary(st, { BTC: s }, NOW).items.length, 0);                           // une seule fois
  assert.equal(vaccinate({ ...parent, autopsy: { trades: [] } }, { BTC: s }).child, null);
  // la relégation garde l'autopsie : relegationReason reste la seule source du verdict (inchangé)
  assert.equal(relegationReason({ d2: { since: new Date(NOW - 8 * 24 * H).toISOString(), metrics: { trades: 50, profitFactor: 0.6, maxDrawdown: 0.05 } }, blueprint: parent.blueprint }, NOW), "PF 0.6 < 1 après 50 trades et 8.0 jours");
});

test("prototype Gen-4 « Dionysos · Hurst-Entropy Phase Transition Fade » : protocole 35 graines réussi, qualifié D1Q", () => {
  const lib = quantVaultLibrary(NOW).filter((x) => x.id === "vault-dionysos-phase-fade");
  assert.equal(lib.length, 1);
  const e = lib[0];
  assert.equal(e.gen, "Gen-4"); assert.equal(e.protocol, "35");
  assert.ok(e.blueprint.blocks.some((b) => b.type === "hurst_gate" && b.params.max <= 0.45));
  assert.ok(e.blueprint.blocks.some((b) => b.type === "entropy_gate"));
  assert.ok(!e.blueprint.blocks.some((b) => b.type === "linear_ml_score" || b.type === "polymarket_edge"));   // thèse pure : aucun signal de cote
  const p = runProtocol35({ ...e.blueprint, family: e.family });
  assert.equal(p.pass, true, p.why.join(" ; ")); assert.ok(p.oosPooled.profitFactor > 1.2 && p.maxDrawdown < 0.1 && p.survival === 1);
  const st = admitBlueprints(emptyLeagues(), lib, { now: NOW });
  assert.equal(st.entries[0].division, "D1Q", st.entries[0].outReason); assert.equal(st.entries[0].gen, "Gen-4");
});

/* ---------------- 5. Panneau Dionysos ---------------- */

function loadCore() {
  const ctx = { globalThis: {} };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../../public/chimera_core.js", import.meta.url), "utf8") + "\nglobalThis.ChimeraCore = ChimeraCore;", ctx);
  return ctx.globalThis.ChimeraCore;
}

test("panneau Dionysos : repli gracieux et rendu (températures, Hurst, pièges, journal Red-Team)", () => {
  const C0 = loadCore(), J = (x) => JSON.parse(JSON.stringify(x));   // objets créés dans le contexte vm : comparés après sérialisation
  const C = { model: (d) => J(C0.model(d)), dionysosModel: (d) => J(C0.dionysosModel(d)) };
  for (const d of [null, undefined, {}, { thermo: "x", traps: 3, redTeam: null }]) {
    const m = C.dionysosModel(d);
    assert.equal(m.empty, true); assert.deepEqual([m.thermo.length, m.traps.length, m.redTeam.total, m.redTeam.recent.length], [0, 0, 0, 0]);
  }
  assert.equal(C.model(null).dionysos.empty, true);
  const m = C.dionysosModel({ thermo: { ETH: { temperature: "WARM", T: 1.12, hurst: 0.4, phase: "CRYSTALLINE", tau24: 33 }, BTC: { temperature: "CRITICAL_SURGE", T: 2.1, hurst: 0.7, phase: "BALLISTIC", tau24: 61.4 } },
    traps: { HYPE: { trap_score: -0.72, crowd: "long", dynamic: true, phase: "PREDATOR_BLOOM" }, SOL: { trap_score: 0.1, crowd: "short", dynamic: false } },
    redTeam: { total: 9, vetoes: 2, halved: 3, recent: [{ id: "hl|BTC|long", verdict: "veto", hits: ["trap", "lag"], at: "2026-12-02T10:10:00Z" }] } });
  assert.deepEqual(m.thermo.map((x) => x.asset), ["BTC", "ETH"]);                              // ordre des actifs majeurs
  assert.equal(m.thermo[0].temp, "Poussée critique"); assert.equal(m.thermo[0].phase, "Balistique"); assert.equal(m.thermo[1].hurst, "0,40"); assert.equal(m.thermo[0].tau, "61 h");
  assert.equal(m.traps[0].coin, "HYPE"); assert.equal(m.traps[0].score, "-0,72"); assert.equal(m.traps[0].tone, "down"); assert.equal(m.alerts, 1);
  assert.deepEqual([m.redTeam.total, m.redTeam.vetoes, m.redTeam.halved], [9, 2, 3]); assert.equal(m.redTeam.recent[0].hits, "piège, retard"); assert.equal(m.redTeam.recent[0].verdict, "Veto");
  const view = readFileSync(new URL("../../public/chimera.js", import.meta.url), "utf8");
  assert.match(view, /Régime d'information et contrôle des ordres/); assert.match(view, /dz\.thermo/);
});

test("relevé L2 du panier principal : 9 carnets à chaque cycle, Lotka-Volterra dynamique sur tout le panier (plus seulement BTC / HYPE)", async () => {
  assert.deepEqual([...ECO_BASKET], ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "xyz:NVDA", "xyz:SOXL", "xyz:BRENTOIL"]);
  const book = (k) => ({ bids: [[100, 50 + k], [99, 40]], asks: [[101, 45 + k], [102, 30]] });
  // un carnet déjà chargé (candidat du cycle) est réutilisé ; requêtes séquentielles espacées ; un échec n'arrête rien
  const asked = [], waits = [];
  const fetchL2 = async (coin) => { asked.push(coin); if (coin === "DOGE") throw new Error("HTTP 429"); if (coin === "xyz:SOXL") return { bids: [], asks: [] }; return book(1); };
  const r = await collectBooks(ECO_BASKET, fetchL2, { have: { HYPE: book(2) }, spacingMs: 150, sleep: async (ms) => { waits.push(ms); } });
  assert.deepEqual(asked, ECO_BASKET.filter((c) => c !== "HYPE"));
  assert.equal(r.fetched, 8); assert.deepEqual(waits, Array(7).fill(150));
  assert.deepEqual(Object.keys(r.books).sort(), ECO_BASKET.filter((c) => !["DOGE", "xyz:SOXL"].includes(c)).sort());
  assert.equal(r.books.HYPE.bids[0][1], 52);
  assert.deepEqual(r.errors, ["DOGE : HTTP 429", "xyz:SOXL : carnet vide"]);
  assert.deepEqual((await collectBooks(["BTC"], null)).books, {});                       // sans réseau : rien
  // 14 cycles horaires avec OI et carnets pour tout le panier : chaque actif passe en lecture dynamique
  let st = null;
  const markets = Object.fromEntries(ECO_BASKET.map((c, i) => [c, { oi: 1e8 * (i + 1), funding: 0.00002 }]));
  for (let k = 0; k < 14; k++) {
    const mk = Object.fromEntries(Object.entries(markets).map(([c, m]) => [c, { ...m, oi: m.oi * (1 + 0.01 * Math.sin(k + c.length)) }]));
    const bk = (await collectBooks(ECO_BASKET, async () => book(k % 3), { sleep: async () => {} })).books;
    st = updateEcology(st, { markets: mk, books: bk, coins: ECO_BASKET, now: NOW + k * H });
  }
  for (const c of ECO_BASKET) assert.ok(st.coins[c].every((p) => p[2] > 0 && p[3] > 0), c);  // profondeur sur chaque point
  const eco = ecologyMap(st, { markets });
  assert.deepEqual(ECO_BASKET.filter((c) => eco[c].dynamic), [...ECO_BASKET]);
  // sans carnet (ancien comportement) : OI seul, aucune lecture dynamique
  let old = null;
  for (let k = 0; k < 14; k++) old = updateEcology(old, { markets, coins: ECO_BASKET, now: NOW + k * H });
  assert.ok(!Object.values(ecologyMap(old, { markets })).some((x) => x.dynamic));
});
