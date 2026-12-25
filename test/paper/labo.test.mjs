// Onglet « Labo & Infra Alpha » : modèle de présentation (labo_core.js), métriques QuantStats des carnets, publication.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { quantStats, newBook } from "../../lib/paper/blueprint_eval.mjs";

const ctx = vm.createContext({});
vm.runInContext(readFileSync(new URL("../../public/labo_core.js", import.meta.url), "utf8") + "\nglobalThis.LaboCore = LaboCore;", ctx);
const { levyModel, quantRows, labModel } = ctx.LaboCore;
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

test("QuantStats : Sortino, Calmar, espérance, payoff ; null sans historique", () => {
  assert.equal(quantStats(newBook()).sortino, null); assert.equal(quantStats(newBook()).expectancy, null);
  const b = newBook(10_000);
  b.returns = Array.from({ length: 48 }, (_, i) => [i, i % 4 === 0 ? -0.002 : 0.001]);
  b.trades = [{ pnl: 100, ret: 0.01 }, { pnl: -50, ret: -0.005 }, { pnl: 40, ret: 0.004 }];
  b.equity = 10_090; b.maxDD = 0.02;
  const q = quantStats(b);
  // moyenne 0,00025, semi-écart sqrt(12 × 4e-6 / 48) = 0,001 → Sortino = 0,25 × √8760
  close(q.sortino, 0.25 * Math.sqrt(8760), 1e-9);
  close(q.expectancy, 30); close(q.expectancyPct, 0.003); close(q.avgWin, 70); close(q.avgLoss, 50); close(q.payoff, 1.4);
  assert.equal(q.calmar, null); close(q.recovery, 0.009 / 0.02);   // < 30 jours : pas de Calmar annualisé, facteur de récupération
  b.returns = Array.from({ length: 720 }, (_, i) => [i, i % 4 === 0 ? -0.002 : 0.001]);
  const q2 = quantStats(b); close(q2.calmar, ((1.009) ** (8760 / 720) - 1) / 0.02, 1e-9);
});

test("matrice lead-lag : cellules signées et colorées, diagonale neutre, couples, PM ↔ HL et carnets L2", () => {
  const m = levyModel({ assets: { bars: 168, keys: ["BTC", "ETH"], matrix: [[0, 0.42], [-0.42, 0]], leadership: { BTC: 0.42, ETH: -0.42 }, pairs: [{ leader: "BTC", follower: "ETH", score: 0.42 }] },
    pmHl: [{ cid: "0x1", q: "Will Bitcoin reach $100,000?", asset: "BTC", score: 0.3, leader: "PM", n: 40 }], books: { "xyz:NVDA": { score: -0.2, leader: "PRIX", n: 30 }, BTC: { score: 0.5, leader: "L2", n: 60 } } });
  assert.equal(m.empty, false);
  assert.equal(m.cells[0][0].tone, "self"); assert.equal(m.cells[0][1].txt, "+0,42"); assert.equal(m.cells[0][1].tone, "up"); assert.equal(m.cells[1][0].tone, "down");
  assert.match(m.cells[0][1].title, /BTC mène ETH/);
  assert.equal(m.pairs[0].text, "BTC → ETH"); assert.equal(m.leaders[0].asset, "BTC");
  assert.equal(m.pmHl[0].text, "Polymarket → BTC perp");
  assert.equal(m.books[0].text, "Carnet L2 → BTC"); assert.equal(m.books[1].text, "NVDA → carnet L2");
  assert.equal(levyModel(null).empty, true); assert.equal(levyModel({ assets: "x" }).keys.length, 0);
});

test("QuantStats par stratégie : verdict après coûts publié par le serveur, champions puis prêtes puis gain net", () => {
  const v = (o) => ({ meanNetBp: 0, text: "x", tone: "muted", promotable: false, ...o });
  const rows = quantRows({ entries: [
    { id: "a", name: "A", division: "D2", family: "trend_breakout", d2: { metrics: { trades: 6, psr: 0.5, profitFactor: 1.6, winRate: 0.5, sortino: 1.234, recovery: 2.6, expectancy: -3.2, maxDrawdown: 0.05, totalReturn: 0.01 } },
      verdict: v({ meanNetBp: 4, text: "trop tôt : 6 trades avec coûts" }) },
    { id: "b", name: "B", division: "D3", d2: { metrics: { trades: 30, psr: 0.9, profitFactor: 1.5 } }, verdict: v({ meanNetBp: 1 }) },
    { id: "c", name: "C", division: "D2", d2: { metrics: { trades: 40, psr: 0.8, profitFactor: 1.4 } }, verdict: v({ meanNetBp: 2, promotable: true, tone: "up" }) },
    { id: "e", name: "E", division: "D2", d2: { metrics: { trades: 3 } } },
    { id: "d", name: "D", division: "OUT", d2: { metrics: {} } }] });
  assert.deepEqual(rows.map((r) => r.id), ["b", "c", "a", "e"]);
  assert.equal(rows[1].status, "prête pour D3"); assert.equal(rows[1].statusTone, "cyan");
  const a = rows[2];
  assert.equal(a.status, "trop tôt : 6 trades avec coûts"); assert.equal(a.statusTone, "muted");
  assert.equal(rows[3].status, "verdict au prochain cycle");
  assert.equal(a.sortino, "1,23"); assert.equal(a.calmar, "RF +2,60"); assert.equal(a.expectancy, "−3,20 $"); assert.equal(a.retTone, "up");
  assert.equal(quantRows(null).length, 0);
});
test("labo : pipeline, expérience LevyPathLeadLag et statut X", () => {
  const leagues = { entries: [{ id: "vault-levy-path-leadlag", division: "D1Q", d1: { profitFactor: 1.464, trades: 581, maxDrawdown: 0.024, protocol35: { pass: true, oosPF: 1.362, oosTrades: 2996, maxDrawdown: 0.055 } } },
    { id: "x", division: "D2" }, { id: "y", division: "D3" }] };
  const m = labModel({ leagues, xAlpha: { xEnabled: false, free: { rss: 12, arxiv: 3 } }, crossVenue: { levy: { assets: { pairs: [1, 2] }, pmHl: [1], books: { BTC: {} } } } });
  assert.equal(JSON.stringify(m.pipeline.map((p) => p.n)), "[null,1,1,1]");
  assert.match(m.levy.division, /D1Q/); assert.match(m.levy.p35, /réussi · PF hors Labo 1,362 \(2996 trades\)/);
  assert.equal(m.x.on, false); assert.equal(m.x.label, "X coupé"); assert.equal(m.x.free, "12 RSS · 3 arXiv");
  assert.equal(JSON.stringify(m.stats), JSON.stringify({ pairs: 2, pmHl: 1, books: 1 }));
  assert.equal(labModel({}).levy.found, false);
});

test("onglet enregistré, chargé par la page et inclus dans le site publié", () => {
  const core = readFileSync(new URL("../../public/core.js", import.meta.url), "utf8"), idx = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8"), snap = readFileSync(new URL("../../scripts/snapshot.mjs", import.meta.url), "utf8");
  assert.match(core, /id: "labo", t: "Labo Alpha", s: "Labo · microstructure", sp: "recherche", arch: true/);
  assert.match(idx, /labo_core\.js[\s\S]*labo\.js/); assert.match(snap, /"labo_core\.js", "labo\.js"/);
  const v = readFileSync(new URL("../../public/labo.js", import.meta.url), "utf8");
  assert.match(v, /App\.views\.labo/); assert.match(v, /cross_venue_signals\.json/); assert.match(v, /leagues\.json/);
});
