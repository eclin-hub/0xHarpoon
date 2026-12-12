// Frontière de capacité côté agent (capacity_scan.mjs) et interface (capacity_core.js sous vm, encart de Ligues & Labo, fiche Ω).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { capacityScan, capacityCandidates, halfSpreadOf, CAPACITY_CFG } from "../../lib/paper/capacity_scan.mjs";
import { HL_BASE_FUNDING } from "../../lib/capacity_frontier.mjs";

const rd = (f) => readFileSync(new URL("../../" + f, import.meta.url), "utf8");
const mk = (coin, vol, extra = {}) => ({ coin, mark: 10, vol, funding: HL_BASE_FUNDING, oi: vol / 2, ...extra });
const serie = (n = 200, amp = 0.01, funding = null) => ({ c: Array.from({ length: n }, (_, i) => 10 * Math.exp((i % 2 ? 1 : -1) * amp * (i > 0))), funding: funding ?? Array(n).fill(HL_BASE_FUNDING) });
const book = (half) => ({ bids: [[10 * (1 - half), 5]], asks: [[10 * (1 + half), 5]] });
const MARKETS = Object.fromEntries([
  mk("BTC", 3e9), mk("ETH", 8e8), mk("HYPE", 2e8), mk("ZEC", 1.9e8), mk("SOL", 1.5e8),
  mk("NEAR", 3e7), mk("XMR", 2.5e7), mk("AAVE", 2e7), mk("STRK", 1.2e7), mk("TINY", 2e6), mk("NOHIST", 9e6),
  mk("xyz:NVDA", 5e8), { coin: "xyz:EUR", mark: 1.16, vol: 1e7 },
].map((m) => [m.coin, m]));

test("candidats : rangs > 5 au volume suffisant, actions xyz exclues", () => {
  assert.deepEqual(capacityCandidates(MARKETS), ["NEAR", "XMR", "AAVE", "STRK", "NOHIST"]);
  assert.equal(halfSpreadOf(book(0.001)).toFixed(6), "0.001000"); assert.equal(halfSpreadOf({ bids: [], asks: [] }), null);
});

test("scan : frontière éligible triée par ratio, motifs de rejet, ticket converti en dollars, top 5 exclu", () => {
  const fu = Array(200).fill(HL_BASE_FUNDING); for (let k = 180; k < 184; k++) fu[k] = 6 * HL_BASE_FUNDING; fu[184] = HL_BASE_FUNDING;   // signal à 184
  const series = { NEAR: serie(200, 0.004, fu), XMR: serie(200, 0.02), AAVE: serie(200, 0.008), STRK: serie(200, 0.01), TINY: serie() };
  const books = { NEAR: book(0.0002), XMR: book(0.0005), AAVE: book(0.004), STRK: book(0.0003) };
  const d = capacityScan({ markets: MARKETS, series, books, now: Date.UTC(2026, 11, 12, 10), cfg: { ...CAPACITY_CFG, grossEdge: 0.004 } });
  assert.equal(d.cfg.orderUsd, 1160); assert.deepEqual(d.top5.map((t) => t.symbol), ["BTC", "ETH", "HYPE", "ZEC", "SOL"]);
  assert.deepEqual(d.frontier.map((r) => r.symbol), ["NEAR", "STRK", "XMR"]);                         // queue fine et coût bas d'abord
  const flat = capacityScan({ markets: MARKETS, series, books, now: 0 });                             // edge brut 0 : edge net = − coût
  assert.deepEqual(flat.frontier.map((r) => r.symbol), ["NEAR", "STRK", "XMR"]);                      // le moins cher d'abord, jamais la queue la plus épaisse
  assert.ok(d.frontier.every((r, i, a) => i === 0 || a[i - 1].ratio >= r.ratio));
  assert.deepEqual(d.rejected.reasons, { SPREAD_TROP_LARGE: 1, VOLUME_TROP_FAIBLE: 1, HISTORIQUE_ABSENT: 1 });
  const near = d.frontier[0];
  assert.ok(Math.abs(near.totalCost - (0.0009 + 2 * near.halfSpread + 2 * near.impactOneWay)) < 1e-12);
  assert.deepEqual(near.signal, { dir: -1, hoursAgo: 15 });                                           // entrée à 184, dernière heure 199
  assert.equal(d.frontier[1].signal, null);
  assert.equal(capacityScan({}).frontier.length, 0);
});

const ctx = vm.createContext({}); vm.runInContext(rd("public/capacity_core.js") + "\nglobalThis.C = CapacityCore;", ctx);
const CC = ctx.C;

test("CapacityCore : lignes hors top 5 seulement, triées par ratio, libellés, note d'edge honnête", () => {
  const d = capacityScan({ markets: MARKETS, series: { NEAR: serie(200, 0.004), STRK: serie() }, books: { NEAR: book(0.0002), STRK: book(0.0003) }, now: 0 });
  const m = CC.model(JSON.parse(JSON.stringify(d)));
  assert.equal(m.empty, false); assert.deepEqual(m.rows.map((r) => r.symbol), ["NEAR", "STRK"]);
  assert.match(m.ticket, /ticket 1\s000 € ≈ 1\s160 \$/); assert.match(m.edgeNote, /non démontré/);
  assert.match(m.rows[0].cost, / pb$/); assert.match(m.rows[0].participation, / %$/); assert.equal(m.rows[0].tone, "muted");   // edge 0 : edge net = − coût
  assert.match(m.rows[0].ratio, /^edge [−-]\d/);
  assert.match(m.top5, /^BTC · ETH/); assert.match(m.rejected, /écartés/);
  const pos = CC.model({ cfg: { grossEdge: 0.01, grossEdgeSource: "banc" }, frontier: [{ symbol: "X", rank: 9, ratio: 0.4, netEdge: 0.008, totalCost: 0.002 }, { symbol: "Y", rank: 2, ratio: 9 }] });
  assert.deepEqual(pos.rows.map((r) => r.symbol), ["X"]); assert.equal(pos.rows[0].tone, "up"); assert.match(pos.edgeNote, /edge brut du signal 100,0 pb/);
  assert.equal(CC.model(null).empty, true); assert.equal(CC.usd(2.5e9), "2,50 G$");
});

test("Ligues & Labo : encart replié sous les ligues (pas de nouvel onglet), fichier publié, scripts chargés, cycle paper", () => {
  const main = rd("public/main.js"), core = rd("public/core.js"), idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs"), store = rd("lib/paper/store.mjs"), view = rd("public/capacity.js");
  assert.match(main, /fold\("ligues", "capacity", \["Frontière de capacité \(hors top 5\)", Greek\.row\(\["Impact √", "capacity_frontier"\]/);
  assert.doesNotMatch(core, /id: "capacity"/);
  assert.ok(idx.indexOf("capacity_core.js") < idx.indexOf("capacity.js\"") && idx.indexOf("capacity.js\"") < idx.indexOf("main.js"));
  assert.match(snap, /"sonar\.js", "capacity_core\.js", "capacity\.js"/);
  assert.match(store, /capacity: "capacity\.json"/); assert.match(store, /"sonar\.json", "capacity\.json"/);
  assert.doesNotMatch(view + rd("public/capacity_core.js"), /localStorage|sessionStorage/);
  assert.match(rd("scripts/paper.mjs"), /capacity = capacityScan\(\{ markets: extra\.markets, series: live\.series, books: capBooks, tape: microTape, now \}\);/);
});

test("fiche Ω : trois volets (mécanisme, seuils de participation, piège de l'illusion de liquidité)", () => {
  const c = vm.createContext({}); vm.runInContext(rd("public/greek_text.js") + "\nglobalThis.G = GreekText;", c);
  const o = c.G.omega.capacity_frontier;
  assert.match(o.title, /racine carrée/);
  for (const part of ["mech", "read", "trap"]) assert.ok(o[part]?.length > 200, part);
  assert.match(o.mech, /c·σ·√\(Q\/V\)/); assert.match(o.read, /0,2 %/); assert.match(o.trap, /illusion de liquidité/); assert.match(o.trap, /prime de risque de saut/);
});

test("encart : compteur de couverture du journal OI/impact, part de saut ex-ante par actif, fiche Ω bipuissance", () => {
  const base = { frontier: [{ symbol: "X", rank: 9, netEdge: -0.002, totalCost: 0.002, jumpShare: 0.42 }, { symbol: "Z", rank: 11, netEdge: -0.003, jumpShare: 0.08 }] };
  const short = CC.model({ ...base, tape: { days: 2.25, needDays: 7, symbols: 60 } }), full = CC.model({ ...base, tape: { days: 8, needDays: 7 } });
  assert.match(short.tape.label, /journal OI\/impact 2,3 \/ 7 j/); assert.equal(short.tape.ready, false); assert.match(short.tape.note, /repli sur le dégonflement du funding/);
  assert.equal(full.tape.ready, true); assert.match(full.tape.note, /contraction réelle/);
  assert.equal(CC.model(base).tape, null);
  assert.equal(short.rows[0].jump, "42 %"); assert.equal(short.rows[0].jumpHigh, true); assert.equal(short.rows[1].jumpHigh, false);
  assert.match(rd("public/main.js"), /Greek\.row\(\["Impact √", "capacity_frontier"\], \["Saut ex-ante", "jump_regime"\], \["Hamilton", "hamilton_regime"\]/);
  const c = vm.createContext({}); vm.runInContext(rd("public/greek_text.js") + "\nglobalThis.G = GreekText;", c);
  const o = c.G.omega.jump_regime;
  for (const part of ["mech", "read", "trap"]) assert.ok(o[part]?.length > 200, part);
  assert.match(o.mech, /RV − BV|BV = \(π\/2\)/); assert.match(o.read, /35 %/); assert.match(o.trap, /conditionnement ex-post/);
});

test("encart : P(désendettement) et régime de Hamilton, asymétrie signée par actif, taille du journal, fiche Ω", () => {
  const m = CC.model({ regime: { pDeleveraging: 0.72, regime: "DELEVERAGING", days: 29 }, tape: { days: 3, needDays: 7, bytes: 3763414 },
    frontier: [{ symbol: "X", rank: 9, netEdge: -0.002, signedJumpRatio: 0.31 }, { symbol: "Z", rank: 11, netEdge: -0.002, signedJumpRatio: -0.4 }, { symbol: "W", rank: 12, netEdge: -0.002 }] });
  assert.equal(m.regime.p, "72 %"); assert.equal(m.regime.label, "désendettement"); assert.equal(m.regime.tone, "down"); assert.match(m.regime.note, /Hamilton causal, panier top 5, 29 j/);
  assert.equal(m.tape.size, "3,76 Mo"); assert.equal(CC.mo(3199), "3 ko"); assert.equal(CC.mo(0), null);
  assert.deepEqual(m.rows.map((r) => [r.sjr, r.sjrHigh]), [["+0,31", true], ["−0,40", false], ["—", false]]);
  assert.equal(CC.model({ frontier: [] }).regime, null);
  const c = vm.createContext({}); vm.runInContext(rd("public/greek_text.js") + "\nglobalThis.G = GreekText;", c);
  const o = c.G.omega.hamilton_regime;
  for (const part of ["mech", "read", "trap"]) assert.ok(o[part]?.length > 300, part);
  assert.match(o.mech, /RS\+/); assert.match(o.mech, /probabilité filtrée/); assert.match(o.read, /500 rotations/); assert.match(o.read, /p < 0,05/); assert.match(o.trap, /après coup/);
});

test("scanner : régime causal du panier top 5 sur les jours complets, asymétrie signée par actif", async () => {
  const { top5Regime } = await import("../../lib/paper/capacity_scan.mjs");
  const D = 86400e3, T0 = Date.UTC(2026, 10, 1), n = 30 * 24;
  const mkS = (drift) => ({ t: Array.from({ length: n }, (_, i) => T0 + i * 3600e3 + 600e3), c: Array.from({ length: n }, (_, i) => 100 * Math.exp((drift * i) / 24)) });
  const down = top5Regime({ A: mkS(-0.03), B: mkS(-0.03) }, ["A", "B"], T0 + 30 * D + 5 * 3600e3);
  assert.equal(down.regime, "DELEVERAGING"); assert.ok(down.pDeleveraging > 0.9); assert.ok(down.days >= 27); assert.equal(down.asOf, new Date(T0 + 30 * D).toISOString());
  assert.equal(top5Regime({ A: mkS(0.03) }, ["A"], T0 + 30 * D).regime, "EXPANSION");
  const late = mkS(-0.03); for (let i = n - 12; i < n; i++) late.c[i] = 1000;                         // barres du jour en cours : ignorées
  assert.equal(top5Regime({ A: late }, ["A"], T0 + 30 * D - 1).pDeleveraging, top5Regime({ A: mkS(-0.03) }, ["A"], T0 + 30 * D - 1).pDeleveraging);
  assert.equal(top5Regime({}, ["A"], T0), null); assert.equal(top5Regime({ A: { t: [T0], c: [1] } }, ["A"], T0 + 3 * D), null);
});

test("encart : verdict corrigé de l'audit CGM, N_eff jour / actif, statut réel du journal v2, fiche Ω Kish-CGM", async () => {
  const { CAPACITY_AUDIT } = await import("../../lib/paper/capacity_scan.mjs");
  const m = CC.model({ audit: JSON.parse(JSON.stringify(CAPACITY_AUDIT)), tape: { days: 1, needDays: 7, format: 2, bytes: 3763414, gzipBytes: 1099670 }, frontier: [] });
  assert.equal(m.audit.verdict, "REJETER"); assert.equal(m.audit.tone, "down"); assert.match(m.audit.headline, /piste close/);
  assert.equal(m.audit.neff, "N_eff 19,8 j / 11,0 actifs (70 trades)");
  assert.equal(m.audit.cells, "(a) EN OBSERVATION · (b) REJETER · placebo 0,71 · (c) EN OBSERVATION");
  assert.match(m.audit.neutral, /neutre en dollar : −0,07 % \[−0,53 ; \+0,39\] avant, −0,17 % \[−0,47 ; \+0,13\] après le 01\/10/);
  assert.equal(m.tape.size, "format v2 · 3,76 Mo · 1,10 Mo gzip");
  assert.equal(CC.model({ frontier: [] }).audit, null);
  assert.match(rd("public/main.js"), /\["N_eff · CGM", "cluster_inference"\]\)/);
  const c = vm.createContext({}); vm.runInContext(rd("public/greek_text.js") + "\nglobalThis.G = GreekText;", c);
  const o = c.G.omega.cluster_inference;
  for (const part of ["mech", "read", "trap"]) assert.ok(o[part]?.length > 300, part);
  assert.match(o.mech, /N_eff = \(Σ W_g\)² \/ Σ W_g²/); assert.match(o.mech, /intersection/); assert.match(o.read, /≈ 8,5/); assert.match(o.read, /20/); assert.match(o.trap, /neutre en dollar/);
});

test("scanner : journal publié avec format, taille brute et gzip ; audit recopié tel quel", async () => {
  const { capacityScan, CAPACITY_AUDIT } = await import("../../lib/paper/capacity_scan.mjs");
  const { updateMicroTape } = await import("../../lib/paper/perp_micro_tape.mjs");
  const tape = updateMicroTape(null, { BTC: { coin: "BTC", mark: 100, mid: 100.01, vol: 1e9, oi: 1e9, funding: 1e-5, impact: [99.99, 100.03] } }, Date.UTC(2026, 11, 12, 14, 10));
  const d = capacityScan({ markets: {}, tape, now: 0 });
  assert.equal(d.tape.format, 2); assert.equal(d.tape.bytes, JSON.stringify(tape).length); assert.ok(d.tape.gzipBytes > 0 && d.tape.gzipBytes < d.tape.bytes + 40);
  assert.equal(d.audit, CAPACITY_AUDIT); assert.ok(Object.isFrozen(CAPACITY_AUDIT.cells[0]));
  assert.deepEqual(capacityScan({ markets: {}, now: 0 }).tape, { days: 0, needDays: 7, symbols: 0, format: null, bytes: 0, gzipBytes: 0 });
});
