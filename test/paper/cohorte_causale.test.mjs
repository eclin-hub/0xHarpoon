// Cohorte séparée (match D2, version 2) : exécution causale, valorisation prudente, règlement prouvé et unique, journal
// distinct. Les ligues officielles gardent leurs règles : vérifié ici aussi. Aucun réseau.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VERSION, initD2Challengers, stepD2Challengers } from "../../lib/paper/d2_challengers.mjs";
import { journalEntries, cohortScores, warmupBars } from "../../lib/paper/cohort_ledger.mjs";
import { newBook, stepBook, checkStops, settleBook, SIM } from "../../lib/paper/blueprint_eval.mjs";
import { updateLiveMarket } from "../../lib/paper/league_engine.mjs";
import { marksFor, runFastTick } from "../../lib/paper/fast_tick.mjs";
import { FILES, PUBLIC_PAPER_FILES, Store, initialPortfolio } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 11, 23), H = 3600e3, MIN = 60e3, CID = "0x" + "5".repeat(64), K = `PM:${CID}|Yes`;
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`), RULES = { ...SIM, causal: true };
const bp = (i) => ({ name: "Rule " + i, thesis: "t", universe: i < 6 ? ["BTC"] : [K], side: "long", horizon_hours: 24, blocks: [{ type: "momentum", weight: 1, params: { lookback: 5 + i } }], entry: { score_above: 0.2 }, exit: { stop_atr: 2, max_hold_hours: 24 } });
const league = () => ({ entries: Array.from({ length: 12 }, (_, i) => ({ id: "s" + i, division: i < 6 ? "D2" : "D1Q", blueprint: bp(i),
  ...(i < 6 ? { d2: { book: { equity: 1, trades: [{}] } } } : { d1: { at: new Date(NOW - H).toISOString(), profitFactor: 1.9, trades: 20, maxDrawdown: 0.1, stressSurvivalRate: 0.8, costV: 999 } }) })) });
const ser = (t, c, pm = false) => ({ t: c.map((_, i) => t - (c.length - 1 - i) * H), c, h: [...c], l: [...c], ...(pm ? { kind: "pm" } : {}) });
const btc = Array.from({ length: 60 }, (_, i) => 100 * 1.012 ** i), odds = Array.from({ length: 60 }, (_, i) => 0.3 + (i * 0.15) / 59);
const mk = (tB, tP, halt = null, c = odds) => ({ series: { BTC: ser(tB, btc), [K]: { ...ser(tP, c, true), ...(halt ? { halt } : {}) } } });
const B = (c) => c.accounts.filter((a) => a.arm === "B"), step = (c, live, now, o = {}) => stepD2Challengers(c, live, { now, ...o });
const won = (yes) => ({ [CID]: { cid: CID, closed: true, resolved: true, winner: { outcome: yes ? "Yes" : "No", token: "x" }, tokens: [{ outcome: "Yes", winner: yes }, { outcome: "No", winner: !yes }] } });
const opened = () => step(initD2Challengers(league(), { now: NOW }), mk(NOW + H, NOW + H - 10 * MIN), NOW + H);

test("cote de 10 min : jouée une seule fois ; cote d'une heure : attente, sans position ni variation d'équité", () => {
  const c = opened();
  assert.ok(B(c).every((a) => a.fresh === 1 && a.book.positions[K]));
  const n = step(c, mk(NOW + H + 20 * MIN, NOW + H - 10 * MIN), NOW + H + 20 * MIN);              // même cote, horloge avancée
  assert.ok(B(n).every((a) => a.fresh === 1 && a.waiting === 1 && a.book.positions[K].bars === 0));
  const late = step(initD2Challengers(league(), { now: NOW }), mk(NOW + 2 * H, NOW + H), NOW + 2 * H);
  assert.ok(B(late).every((a) => a.fresh === 0 && a.waiting === 1 && a.book.equity === 10_000 && !Object.keys(a.book.positions).length));
});

test("dernier relevé à 0 : position gardée, valorisée à 0, aucun trade inventé ; à 1 : aucun gain anticipé", () => {
  const c = opened();
  for (const p of [0, 1, null]) {
    const n = step(c, mk(NOW + 2 * H, NOW + H - 10 * MIN, { t: NOW + 2 * H, p }), NOW + 2 * H);
    for (const a of B(n)) {
      const q = a.book.positions[K]; assert.ok(q); assert.equal(a.book.trades.length, 0);
      close(a.book.equity, a.book.cash + q.qty * ((p === 0 ? 0 : odds.at(-1)) - q.entry), 1e-6);
    }
  }
  // 48 h plus tard, toujours sans preuve : ni « durée », ni sortie à la vieille cote
  const far = step(c, mk(NOW + 49 * H, NOW + H - 10 * MIN, { t: NOW + 2 * H, p: 0 }), NOW + 49 * H);
  assert.ok(B(far).every((a) => a.book.positions[K] && !a.book.trades.length));
});

test("résolution explicite : règlement unique à 1 $ ou 0 $, preuve jointe, pas de réouverture", () => {
  for (const yes of [true, false]) {
    const c = opened(), live = mk(NOW + 2 * H, NOW + H - 10 * MIN, { t: NOW + 2 * H, p: yes ? 1 : 0 });
    const n = step(c, live, NOW + 2 * H, { resolutions: won(yes) });
    B(n).forEach((a, i) => {
      const q = B(c)[i].book.positions[K], [t] = a.book.trades;
      assert.equal(a.book.positions[K], undefined); assert.equal(a.book.trades.length, 1);
      assert.deepEqual([t.reason, t.exit, t.proof.cid, t.proof.winner, t.proof.closed], ["résolution", yes ? 1 : 0, CID, yes ? "Yes" : "No", true]);
      close(a.book.equity, 10_000 + q.qty * ((yes ? 1 : 0) - q.entry), 1e-6); close(t.pnl, a.book.equity - 10_000, 1e-6);
    });
    const again = step(n, mk(NOW + 3 * H, NOW + 3 * H), NOW + 3 * H, { resolutions: won(yes) });      // cote réapparue + même preuve
    assert.ok(B(again).every((a) => a.book.trades.length === 1 && !a.book.positions[K]));
  }
  const b = newBook(); b.positions[K] = { dir: 1, qty: 10, entry: 0.4, fee: 0, t0: NOW, bars: 0, equity0: 1e4 };
  for (const r of [null, {}, { [CID]: { ...won(true)[CID], closed: false } }]) assert.equal(settleBook(b, r, NOW), 0);
});

test("stop après un gap : prix observé dans la cohorte ; niveau du stop inchangé pour les ligues officielles", () => {
  const P = (dir) => ({ dir, qty: 1, entry: 100, fee: 0, stop: dir > 0 ? 95 : 105, tp: dir > 0 ? 110 : 90, bars: 1, t0: NOW - H, equity0: 10_000 });
  const fill = (dir, m, cfg) => { const b = newBook(); b.positions.X = P(dir); return checkStops(b, { X: m }, NOW, cfg)[0].exit; };
  close(fill(1, 80, RULES), 80 * (1 - SIM.slippage)); close(fill(-1, 120, RULES), 120 * (1 + SIM.slippage)); close(fill(1, 130, RULES), 110 * (1 - SIM.slippage));
  close(fill(1, 80, SIM), 95 * (1 - SIM.slippage)); assert.equal("causal" in SIM, false);
  const bar = (h, l, c, cfg) => { const b = newBook(), s = ser(NOW, [...btc, c]); s.h[60] = h; s.l[60] = l; b.positions.BTC = P(1); stepBook(b, bp(0), { BTC: s }, 60, NOW, cfg); return b.trades[0].exit; };
  close(bar(80, 80, 80, RULES), 80 * (1 - SIM.slippage)); close(bar(101, 80, 90, RULES), 95 * (1 - SIM.slippage)); close(bar(80, 80, 80, SIM), 95 * (1 - SIM.slippage));
});

test("série live : halt posé sans barre inventée, levé par une cote postérieure", () => {
  const hist = (pts) => ({ pm: { [`${CID}|Yes`]: { cid: CID, outcome: "Yes", pts } } }), run = (pts, live = { series: {} }) => updateLiveMarket(live, { history: hist(pts), now: NOW, assets: [K] }).series[K];
  const s = run([[NOW - 2 * H, 0.4], [NOW - H, 0]]);
  assert.deepEqual([s.c, s.halt], [[0.4], { t: NOW - H, p: 0 }]);
  assert.equal(run([[NOW - 2 * H, 0.4], [NOW - H, 0], [NOW, 0.38]], { series: { [K]: s } }).halt, undefined);
  assert.deepEqual(marksFor([K], {}, hist([[NOW - H, 0.4], [NOW, 0]]), { now: NOW }), {}); assert.deepEqual(marksFor([K], {}, hist([[NOW - H, 0.4], [NOW, 0]]), { now: NOW, value: true }), { [K]: 0 });
});

test("cohorte neuve : version et fichiers distincts ; un état d'une autre version n'est jamais avancé", () => {
  const c = initD2Challengers(league(), { now: NOW }), old = { ...c, version: 1 };
  assert.equal(VERSION, 2); assert.equal(c.version, 2); assert.equal(step(old, mk(NOW + H, NOW + H), NOW + H), old);
  assert.deepEqual([FILES.d2Arena, FILES.d2ArenaPublic], ["d2_challengers_v2_state.json", "d2_challengers_v2.json"]);
  assert.ok(PUBLIC_PAPER_FILES.includes(FILES.d2ArenaPublic) && PUBLIC_PAPER_FILES.includes("d2_challengers.json"));
  assert.ok(![FILES.d2Arena, FILES.cohortJournal, FILES.cohortScores].some((f) => PUBLIC_PAPER_FILES.includes(f)));
});

test("journal : ouverture, trades et preuves, ajout seul et sans doublon ; bilan hors amorçage, coûts doublés, α partagé", () => {
  const c0 = initD2Challengers(league(), { now: NOW }), c1 = opened(), n = step(c1, mk(NOW + 2 * H, NOW + H - 10 * MIN, { t: NOW + 2 * H, p: 1 }), NOW + 2 * H, { resolutions: won(true) });
  assert.deepEqual(journalEntries({ ...c0, version: 1 }, c0, NOW).map((x) => x.type), ["cohort"]); assert.deepEqual(journalEntries(c0, c1, NOW), []);
  const lines = journalEntries(c1, n, NOW + 2 * H);
  assert.equal(lines.length, 6); assert.ok(lines.every((x) => x.type === "settlement" && x.proof.winner === "Yes")); assert.equal(new Set(lines.map((x) => x.id)).size, 6);
  assert.deepEqual(journalEntries(n, n, NOW), []);
  let s = cohortScores(n, { now: NOW }); close(s.alphaPerAccount, 0.05 / 12);
  assert.ok(s.accounts.filter((a) => a.slot[0] === "B").every((a) => a.trades === 0 && a.warmupTrades === 1));   // ouverts pendant l'amorçage
  const t0 = NOW + (warmupBars(n.accounts[6].blueprint) + 1) * H;
  n.accounts[6].book.trades.push({ T: "BTC", side: "long", entry: 100, exit: 101, pnl: 10, tOpen: t0, tClose: t0 + H, fees: 3, exec: 2 });
  s = cohortScores(n, { now: NOW }); const a = s.accounts[6];
  assert.deepEqual([a.trades, a.net.netUsd, a.net2x.netUsd, a.net.proven], [1, 10, 5, false]);
});

test("tick rapide réel (fichiers) : les états historiques restent identiques à l'octet, la cohorte écrit à côté", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "harpoon-cohorte-")); t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new Store(dir), p = join(dir, "paper"); await mkdir(p, { recursive: true });
  const frozen = { "d2_challengers_state.json": '{"version":1,"status":"observing","accounts":[]}', "d2_challengers.json": '{"version":1}', "trades_history.jsonl": '{"a":1}\n', "pm_history.json": JSON.stringify({ pm: { [`${CID}|Yes`]: { cid: CID, outcome: "Yes", pts: [[NOW, 0.2]] } } }) };
  for (const [f, x] of Object.entries(frozen)) await writeFile(join(p, f), x);
  await store.writeJson(FILES.leagues, { entries: [], log: [] }); await store.writeJson(FILES.leagueMarket, mk(NOW + H, NOW + H));
  const c = opened(); await store.writeJson(FILES.d2Arena, c);
  const log = console.log; console.log = () => {};
  try { await runFastTick({ store, FILES, portfolio: initialPortfolio(), now: NOW + H + MIN, enrich: async () => ({ markets: {}, errors: [] }), mainBook: false, env: {} }); } finally { console.log = log; }
  for (const [f, x] of Object.entries(frozen)) assert.equal(await readFile(join(p, f), "utf8"), x, f);
  const lines = await store.readJsonl(FILES.cohortJournal), after = await store.readJson(FILES.d2Arena);
  assert.equal(lines.length, 6); assert.ok(lines.every((x) => x.type === "trade" && x.reason === "stop"));
  assert.ok(B(after).every((a) => a.book.trades[0].exit < 0.2)); assert.equal((await store.readJson(FILES.cohortScores)).tested, 12);
});
