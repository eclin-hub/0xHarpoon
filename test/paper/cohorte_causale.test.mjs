// Cohorte séparée (match D2, version 2) : exécution causale, valorisation prudente, règlement prouvé et unique, journal
// distinct. Les ligues officielles gardent leurs règles : vérifié ici aussi. Aucun réseau.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { normalizeResolution, fetchResolutionProof } from "../../lib/pm.mjs";
import { VERSION, HISTORY, MAX_LAG, initD2Challengers, stepD2Challengers, d2ChallengerAssets, halfSpreads, d2ChallengersView } from "../../lib/paper/d2_challengers.mjs";
import { journalLines, newLines, saveCohort, fixedSizeNet, spreadCheck, cohortScores, warmupBars } from "../../lib/paper/cohort_ledger.mjs";
import { newBook, stepBook, checkStops, settleBook, SIM } from "../../lib/paper/blueprint_eval.mjs";
import { explicitPayout, turn } from "../../lib/paper/quotes.mjs";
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
const sha = (x) => createHash("sha256").update(x).digest("hex");
const rawRes = (yes, x = {}) => JSON.stringify({ condition_id: CID, closed: true, tokens: [{ token_id: "1", outcome: "Yes", winner: yes }, { token_id: "2", outcome: "No", winner: !yes }], ...x });
const proven = (body, readAt = NOW + 2 * H + 7_000) => ({ [CID]: { ...normalizeResolution(JSON.parse(body)), evidence: { url: "https://clob.polymarket.com/markets/" + CID, readAt, sha256: sha(body), body } } });
const won = (yes) => proven(rawRes(yes));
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
  for (const r of [null, {}, { [CID]: { ...won(true)[CID], closed: false } }, { [CID]: { ...won(true)[CID], evidence: undefined } }]) assert.equal(settleBook(b, r, NOW), 0);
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
  const open = newLines([], journalLines(c0, NOW)); assert.deepEqual(open.map((x) => x.type), ["cohort"]); assert.deepEqual(newLines(open, journalLines(c1, NOW + H)), []);
  const full = newLines(open, journalLines(n, NOW + 2 * H)), lines = full.slice(1), body = rawRes(true);
  assert.equal(lines.length, 6); assert.ok(lines.every((x) => x.type === "settlement" && x.proof.winner === "Yes")); assert.equal(new Set(lines.map((x) => x.id)).size, 6);
  assert.deepEqual([full.length, full[0].type, full[0].body, full[0].sha256], [7, "proof", body, sha(body)]); assert.ok(full.slice(1).every((x) => x.proof.sha256 === full[0].sha256));
  assert.deepEqual(newLines([...open, ...full], journalLines(n, NOW + 9 * H)), []);
  let s = cohortScores(n, { now: NOW }); close(s.alphaPerAccount, 0.05 / 12);
  assert.ok(s.accounts.filter((a) => a.slot[0] === "B").every((a) => a.trades === 0 && a.warmupTrades === 1));   // ouverts pendant l'amorçage
  const need = warmupBars(n.accounts[6].blueprint), t0 = NOW + 1000 * H, T = { T: "BTC", side: "long", entry: 100, exit: 101, pnl: 10, tOpen: t0, tClose: t0 + H, fees: 3, exec: 2 };
  n.accounts[6].book.trades.push({ ...T, obs: need - 1 }, T);   // 1 000 h écoulées ne remplacent pas des relevés ; compte inconnu : exclu
  n.accounts[6].book.trades.push({ ...T, obs: need });
  s = cohortScores(n, { now: NOW }); const a = s.accounts[6];
  assert.deepEqual([a.trades, a.net.netUsd, a.net2x.netUsd, a.net.proven], [1, 10, 5, false]);
});

test("tick rapide réel (fichiers) : les états historiques restent identiques à l'octet, la cohorte écrit à côté", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "harpoon-cohorte-")); t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new Store(dir), p = join(dir, "paper"); await mkdir(p, { recursive: true });
  const frozen = { "d2_challengers_state.json": '{"version":1,"status":"observing","accounts":[]}', "d2_challengers.json": '{"version":1}', "trades_history.jsonl": '{"a":1}\n', "pm_history.json": JSON.stringify({ pm: { [`${CID}|Yes`]: { cid: CID, outcome: "Yes", pts: [[NOW + 30 * MIN, 0.2]] } } }) };
  for (const [f, x] of Object.entries(frozen)) await writeFile(join(p, f), x);
  await store.writeJson(FILES.leagues, { entries: [], log: [] }); await store.writeJson(FILES.leagueMarket, mk(NOW + H, NOW + H));
  const c = opened(); await store.writeJson(FILES.d2Arena, c);
  const log = console.log; console.log = () => {};
  try { await runFastTick({ store, FILES, portfolio: initialPortfolio(), now: NOW + H + MIN, enrich: async () => ({ markets: {}, errors: [] }), mainBook: false, env: {} }); } finally { console.log = log; }
  for (const [f, x] of Object.entries(frozen)) assert.equal(await readFile(join(p, f), "utf8"), x, f);
  const lines = await store.readJsonl(FILES.cohortJournal), after = await store.readJson(FILES.d2Arena);
  assert.equal(lines.length, 7); assert.equal(lines.shift().type, "cohort"); assert.ok(lines.every((x) => x.type === "trade" && x.reason === "stop"));
  assert.ok(B(after).every((a) => a.book.trades[0].exit < 0.2)); assert.equal((await store.readJson(FILES.cohortScores)).tested, 12);
});

/* ---------- arbitrage du 23/12/2026 : les deux échecs du harnais V2, mêmes valeurs, dans la cohorte ---------- */
const FIX = Array.from({ length: 61 }, (_, i) => 0.3 + (i * 0.15) / 60);
const fixBp = { name: "Synthetic fixture", thesis: "test repeated quote", universe: [K], side: "long", horizon_hours: 72, blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }],
  entry: { score_above: 0.2 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 2 } };
const fixCohort = () => { const c = initD2Challengers(league(), { now: NOW - H }); c.accounts = [{ ...c.accounts[6], blueprint: fixBp }]; return c; };

test("harnais V2 · une cote, puis 3 h de BTC seul : ni vieillissement, ni clôture −6,25, ni réouverture", () => {
  const pm = { ...ser(NOW, FIX, true) }, b = { t: [NOW - H, NOW], c: [100, 101], h: [100, 101], l: [100, 101] };
  let c = fixCohort(); const trace = [];
  for (let i = 0; i < 4; i++) {
    if (i) { b.t.push(NOW + i * H); for (const f of ["c", "h", "l"]) b[f].push(101 + i); }
    c = step(c, { series: { BTC: structuredClone(b), [K]: structuredClone(pm) } }, NOW + i * H, { marks: marksFor([K], {}, { pm: { [K.slice(3)]: { pts: pm.t.map((t, j) => [t, FIX[j]]) } } }, { now: NOW + i * H, maxAgeH: MAX_LAG / H }) });
    const { book, obs } = c.accounts[0]; trace.push([!!book.positions[K], book.positions[K]?.bars, book.trades.length, obs[K]]);
  }
  assert.deepEqual(trace, Array(4).fill([true, 0, 0, 1]));
});

test("harnais V2 · gap : stop .295, marque .195 : la cohorte sort au plus à .195, le défaut officiel reste .29", () => {
  const run = (cfg) => { const b = newBook(); stepBook(b, fixBp, { [K]: ser(NOW, FIX, true) }, () => 60, NOW, cfg); const q = b.positions[K], m = q.stop - 0.1; close(m, 0.195); checkStops(b, { [K]: m }, NOW + H, cfg); return [b.trades[0], m]; };
  const [t, m] = run(RULES); assert.equal(t.reason, "stop"); assert.ok(t.exit <= m + 1e-12);
  close(run(SIM)[0].exit, 0.29);
  // chemin réel de la cohorte : règles causales sans les demander ; marque de plus de 45 min absente, donc sans effet
  const c = step(fixCohort(), { series: { [K]: ser(NOW, FIX, true) } }, NOW), hist = { pm: { [K.slice(3)]: { pts: [[NOW + MIN, 0.195]] } } };
  const at = (now) => step(c, null, now, { marks: marksFor([K], {}, hist, { now, maxAgeH: MAX_LAG / H }) }).accounts[0].book.trades;
  assert.ok(at(NOW + 5 * MIN)[0].exit <= 0.195); assert.equal(at(NOW + 47 * MIN).length, 0);
});

test("amorçage : relevés frais comptés, pas les heures ; un trade porte le compte de son entrée", () => {
  let c = fixCohort();
  for (const h of [0, 1, 2, 30, 31]) {                       // 31 h écoulées, 5 relevés de BTC, cote PM relevée 3 fois
    const n = [0, 1, 30].filter((x) => x <= h).length, tP = [NOW, NOW + H, NOW + 30 * H][n - 1];
    c = step(c, { series: { BTC: ser(NOW + h * H, btc), [K]: ser(tP, FIX, true) } }, NOW + h * H);
  }
  assert.equal(c.accounts[0].obs[K], 3);
  const [t] = c.accounts[0].book.trades; assert.equal(t.obs, 1);
  assert.equal(cohortScores(c, { now: NOW + 31 * H }).accounts[0].trades, 0);
  assert.equal(warmupBars({ blocks: [{ type: "spectral_gate", params: {} }] }), 169);
});

test("règlement : heure de lecture effective ; preuve absente, altérée ou contradictoire refusée", async (t) => {
  const P = () => { const b = newBook(); b.positions[K] = { dir: 1, qty: 10, entry: 0.4, fee: 0, t0: NOW, bars: 0, equity0: 1e4 }; return b; }, body = rawRes(true), good = proven(body, NOW + 9_000)[CID];
  const b = P(); assert.equal(settleBook(b, { [CID]: good }, NOW), 1);
  assert.deepEqual([b.trades[0].tClose, b.trades[0].proof.readAt, b.trades[0].proof.sha256, b.settled[CID].t], [NOW + 9_000, NOW + 9_000, sha(body), NOW + 9_000]);
  const lie = rawRes(false);
  for (const ev of [undefined, { ...good.evidence, readAt: undefined }, { ...good.evidence, body: body + " " }, { ...good.evidence, body: lie, sha256: sha(lie) }, { ...good.evidence, body: "x", sha256: sha("x") }]) {
    const x = P(); assert.equal(settleBook(x, { [CID]: { ...good, evidence: ev } }, NOW), 0); assert.ok(x.positions[K]);
  }
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const spaced = JSON.stringify(JSON.parse(body), null, 2), t0 = Date.now(); globalThis.fetch = async () => new Response(spaced);
  const r = await fetchResolutionProof(CID);
  assert.deepEqual([r.evidence.body, r.evidence.sha256, r.winner.outcome], [spaced, sha(spaced), "Yes"]); assert.ok(r.evidence.readAt >= t0 && r.evidence.readAt <= Date.now());
});

test("vue publiée : match v1 et ligues officielles étiquetés non validés, amorçage visible", () => {
  const v = d2ChallengersView(opened());
  assert.equal(v.history, HISTORY); assert.deepEqual(v.history.map((x) => x.status), ["non validé, gelé", "non validé, règles inchangées"]);
  assert.ok(v.accounts.every((a) => a.warmup.ready === 0 && a.warmup.bars >= 15 && a.scoredTrades === 0));
});

/* ---------- contre-expertise du 23/12/2026, 18 h 45 : cas exacts ---------- */
test("50 h écoulées, 59 relevés d'avant et un seul d'après : réglé, mais aucun trade propre", () => {
  const late = NOW + 50 * H, c = step(initD2Challengers(league(), { now: NOW }), mk(late, late), late);
  assert.ok(B(c).every((a) => a.book.positions[K]?.obs === 1));
  const n = step(c, null, late + H, { resolutions: proven(rawRes(true), late + H) }), s = cohortScores(n, { now: late + H });
  assert.ok(B(n).every((a) => a.book.trades.length === 1 && a.book.trades[0].obs === 1));
  assert.ok(s.accounts.filter((a) => a.slot[0] === "B").every((a) => a.trades === 0 && a.warmupTrades === 1 && a.warmupBars >= 15));
});

test("journal : même id, deux PnL : conflit, ni état, ni journal, ni bilan écrits ; coupure après l'état : complété", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "harpoon-conflit-")); t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new Store(dir), n = step(opened(), null, NOW + 2 * H, { resolutions: won(true) }), read = (f) => readFile(store.file(f), "utf8");
  await store.writeJson(FILES.d2Arena, n);                                        // coupure : état écrit, journal pas encore
  await saveCohort(store, FILES, n, {}, NOW + 2 * H); const first = await store.readJsonl(FILES.cohortJournal);
  assert.deepEqual([first.length, first.filter((x) => x.type === "proof").length], [8, 1]);
  await saveCohort(store, FILES, n, {}, NOW + 3 * H); assert.equal((await store.readJsonl(FILES.cohortJournal)).length, 8);
  const files = [FILES.d2Arena, FILES.cohortJournal, FILES.cohortScores, FILES.d2ArenaPublic], before = await Promise.all(files.map(read));
  const other = structuredClone(n); B(other)[0].book.trades[0].pnl += 1;
  await assert.rejects(saveCohort(store, FILES, other, { x: 1 }, NOW + 4 * H), /conflit sur v2-\d+\|B1\|0/);
  assert.deepEqual(await Promise.all(files.map(read)), before);
});

test("gagnant annoncé et jeton marqué contradictoires, ou issue en double : aucun paiement", () => {
  const r = won(true)[CID], tok = (y, n) => [{ token: "1", outcome: "Yes", winner: y }, { token: "2", outcome: "No", winner: n }];
  assert.equal(explicitPayout(r, K), 1);
  for (const bad of [{ ...r, winner: { outcome: "No", token: "2" }, tokens: tok(true, false) }, { ...r, winner: { outcome: "Yes", token: "2" } }, { ...r, tokens: tok(true, true) },
    { ...r, tokens: [...tok(true, false), { token: "3", outcome: "Yes", winner: false }] }]) assert.equal(explicitPayout(bad, K), null);
});

test("résolution gagnante et marque à .1 au même cycle : règlement à 1 $, aucun stop ; sans preuve : stop à .1", () => {
  const c = opened(), o = { marks: { [K]: 0.1 }, values: { [K]: 0.1 } };
  const w = step(c, null, NOW + 2 * H, { ...o, resolutions: won(true) });
  assert.ok(B(w).every((a) => a.book.trades.length === 1 && a.book.trades[0].reason === "résolution" && a.book.trades[0].exit === 1 && a.book.trades[0].tClose === NOW + 2 * H + 7_000));
  assert.ok(B(w).every((a) => Math.abs(a.book.equity - 10_000 - a.book.trades[0].pnl) < 1e-6));
  // lecture faite 10 min avant le cycle : jamais réglé avant l'heure du cycle
  assert.equal(B(step(c, null, NOW + 2 * H, { resolutions: proven(rawRes(true), NOW + 2 * H - 10 * MIN) }))[0].book.trades[0].tClose, NOW + 2 * H);
  assert.ok(B(step(c, null, NOW + 2 * H, o)).every((a) => a.book.trades[0].reason === "stop" && a.book.trades[0].exit <= 0.1));
});

test("taille constante : qty de l'entrée sur stop et règlement ; gain dû à la seule taille démasqué ; qty absente : inconnu", () => {
  const c = opened(), q = B(c)[0].book.positions[K];
  for (const o of [{ marks: { [K]: 0.1 } }, { resolutions: won(true) }]) {
    const [t] = B(step(c, null, NOW + 2 * H, o))[0].book.trades; assert.deepEqual([t.qty, t.stop, t.tp], [q.qty, q.stop, q.tp]); assert.ok(t.reason === "stop" || t.reason === "résolution");
  }
  const tr = [{ qty: 100, entry: 10, pnl: -50 }, { qty: 1, entry: 100, pnl: -5 }, { qty: 500, entry: 10, pnl: 100 }];   // +45 $ au total
  assert.equal(fixedSizeNet(tr), -80); assert.equal(fixedSizeNet([]), 0); assert.equal(fixedSizeNet([...tr, { entry: 1, pnl: 1 }]), null);
  const b = newBook(); b.positions.X = { dir: 1, qty: 1, entry: 100, fee: 0, stop: 95, tp: null, bars: 1, t0: NOW, equity0: 1e4 };
  assert.equal("qty" in checkStops(b, { X: 90 }, NOW, SIM)[0], false);   // journal officiel : forme inchangée
});

test("spreads observés : causaux, jamais estimés ; portés par le trade ; écart avec le coût supposé", () => {
  const h = (spr, o = "Yes") => ({ pm: { [`${CID}|${o}`]: { spr } } }), at = (x) => halfSpreads([K], {}, x, NOW)[K];
  assert.equal(at(h([[NOW - H, 0.02], [NOW - 10 * MIN, 0.04], [NOW + 1, 0.08]])), 0.02);
  assert.equal(at(h([[NOW - 46 * MIN, 0.04]])), undefined); assert.equal(at(h([[NOW, 0.06]], "No")), 0.03);
  close(halfSpreads(["BTC", "xyz:NVDA"], { BTC: { impact: [99, 101] }, "xyz:NVDA": { impact: null } }, null, NOW).BTC, 1);
  assert.deepEqual(halfSpreads(["BTC"], { BTC: { impact: [101, 99] } }, null, NOW), {});
  const c = step(initD2Challengers(league(), { now: NOW }), mk(NOW + H, NOW + H - 10 * MIN), NOW + H, { spreads: { [K]: 0.02 } }), t = (o) => B(step(c, null, NOW + 2 * H, o))[0].book.trades[0];
  const s = t({ marks: { [K]: 0.1 }, spreads: { [K]: 0.03 } }); assert.deepEqual([s.spreadIn, s.spreadOut], [0.02, 0.03]);
  assert.deepEqual([t({ marks: { [K]: 0.1 } }).spreadOut, t({ resolutions: won(true), spreads: { [K]: 0.03 } }).spreadOut], [null, 0]);
  assert.deepEqual(spreadCheck([{ qty: 100, exec: 1, spreadIn: 0.02, spreadOut: 0.03 }, { qty: 1, exec: 1, spreadIn: null, spreadOut: 0 }]), { known: 1, unknown: 1, assumedUsd: 1, observedUsd: 5, gapUsd: 4 });
});

/* ---------- contre-expertise de f74a843 ---------- */
test("résolution prouvée : cinq comptes réglés, le sixième, sans position, n'entre jamais ; un marché sans preuve reste ouvert", () => {
  const c = opened(); B(c)[5].book = newBook(10_000); const T2 = NOW + 2 * H;
  const n = step(c, mk(T2, T2), T2, { resolutions: proven(rawRes(true), T2), marks: { [K]: 0.1 } });
  assert.ok(B(n).slice(0, 5).every((a) => a.book.trades.length === 1 && a.book.trades[0].exit === 1));
  assert.deepEqual(n.resolved, { [CID]: { t: T2, winner: "yes", sha256: sha(rawRes(true)) } });
  let x = n; for (let h = 3; h < 8; h++) x = step(x, mk(NOW + h * H, NOW + h * H), NOW + h * H, { marks: { [K]: 0.4 } });   // cotes fraîches, preuve non relue
  assert.deepEqual([B(x)[5].book.trades.length, Object.keys(B(x)[5].book.positions).length, B(x)[5].obs?.[K]], [0, 0, B(n)[5].obs?.[K]]);
  assert.ok(!d2ChallengerAssets(x).includes(K) && d2ChallengerAssets(c).includes(K));
  assert.deepEqual(journalLines(x).filter((l) => l.type === "proof").map((l) => l.sha256), [sha(rawRes(true))]);
  // témoin : même marché, mêmes cotes, aucune preuve ou preuve invalide → le sixième entre, rien au registre
  const good = proven(rawRes(true), T2)[CID];
  for (const r of [null, { [CID]: { ...good, evidence: undefined } }, { [CID]: { ...good, evidence: { ...good.evidence, sha256: sha("x") } } }, proven(rawRes(true, { closed: false }), T2), { ["0x" + "6".repeat(64)]: good }]) {
    const w = step(c, mk(T2, T2), T2, { resolutions: r }); assert.ok(B(w)[5].book.positions[K]); assert.equal(w.resolved, undefined);
  }
});
test("registre : première preuve gardée, relecture sans conflit de journal, preuve contraire sans effet", () => {
  const c = opened(), T2 = NOW + 2 * H, held = structuredClone(B(c)[5].book), n = step(c, null, T2, { resolutions: proven(rawRes(true), T2) });
  B(n)[5].book = held; const before = journalLines(n, T2);   // position restée ouverte
  const lie = step(n, null, T2 + H, { resolutions: proven(rawRes(false), T2 + H), marks: { [K]: 0.01 } });
  assert.ok(B(lie)[5].book.positions[K] && !B(lie)[5].book.trades.length); assert.deepEqual(lie.resolved, n.resolved);
  const again = step(n, null, T2 + H, { resolutions: proven(rawRes(true), T2 + H) });
  assert.equal(B(again)[5].book.trades[0].exit, 1); assert.deepEqual(newLines(before, journalLines(again, T2 + H)).map((l) => [l.type, l.slot]), [["settlement", "B6"]]);
});
test("journal : doublon à l'intérieur d'un lot écrit une fois ; contenu différent : conflit", () => {
  assert.deepEqual(newLines([], [{ id: "a", at: 1, pnl: 1 }, { id: "a", at: 2, pnl: 1 }]), [{ id: "a", at: 1, pnl: 1 }]);
  assert.throws(() => newLines([], [{ id: "a", at: 1, pnl: 1 }, { id: "a", at: 1, pnl: 2 }]), /conflit sur a/);
});
test("lecture des résolutions à tour de rôle : 30 marchés tenus, 12 lectures par heure, tous lus en 3 heures ; ordre d'entrée sans effet", () => {
  const cids = Array.from({ length: 30 }, (_, i) => "0x" + i.toString(16).padStart(2, "0"));
  for (let h = 0; h < 40; h++) {
    const read = [0, 1, 2].flatMap((k) => turn(cids, NOW + (h + k) * H, 12).slice(0, 12)); assert.equal(new Set(read).size, 30);
    assert.deepEqual(turn([...cids].reverse(), NOW + h * H, 12), turn(cids, NOW + h * H, 12));
  }
  assert.deepEqual(turn(["b", "a", "b"], NOW, 12), ["a", "b"].sort((x, y) => turn(["a", "b"], NOW, 12).indexOf(x) - turn(["a", "b"], NOW, 12).indexOf(y))); assert.deepEqual(turn([], NOW, 12), []);
});
