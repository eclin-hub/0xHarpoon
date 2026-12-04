// Garde-fous Polymarket des ligues (observés en live sur « Fama-MacBeth · Dérive des cotes ») : un pari par marché, pas de
// SHORT sur une issue (LONG sur l'issue opposée), 25 % du capital au plus par sous-jacent, remise à zéro unique de D2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newBook, stepBook, SIM, mirrorSeries } from "../../lib/paper/blueprint_eval.mjs";
import { pmComplement, themeOf, THEME_CAP } from "../../lib/paper/risk.mjs";
import { emptyLeagues, stepLeagues, resetD2, updateLedger, updateLiveMarket, leagueAssets, D2_RESET_V } from "../../lib/paper/league_engine.mjs";
import { runSyntheticBenchmark } from "../../lib/paper/synthetic_market.mjs";
import { quantVaultLibrary } from "../../lib/paper/quant_vault.mjs";

const NOW = Date.UTC(2026, 10, 30, 14), H = 3600e3, iso = (t) => new Date(t).toISOString();
const cid = (n) => "0x" + String(n).repeat(64).slice(0, 64);
const pm = (closes, title = null) => ({ kind: "pm", t: closes.map((_, k) => NOW + k * H), c: [...closes], h: [...closes], l: [...closes], funding: closes.map(() => 0), xVel: closes.map(() => 1), xBias: closes.map(() => 0), pm: closes.map(() => 0), ...(title ? { title } : {}) });
const ramp = (a, b, n = 61) => Array.from({ length: n }, (_, k) => Math.round((a + ((b - a) * k) / (n - 1)) * 1000) / 1000);
const BP = (universe) => ({ name: "Dérive des cotes", thesis: "t", universe, side: "both", horizon_hours: 72, blocks: [{ type: "momentum", weight: 1, params: { lookback: 12 } }], entry: { score_above: 0.2 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 72 } });

test("1. doublon « Question · Yes » + « Question · No » bloqué : un seul pari par marché (conditionId), quel que soit le sens", () => {
  const Y = `PM:${cid(1)}|Yes`, N = `PM:${cid(1)}|No`;
  const b = newBook(10_000), mk = { [Y]: pm(ramp(0.3, 0.45)), [N]: pm(ramp(0.4, 0.55)) };   // les deux montent : deux LONG voulus
  stepBook(b, BP([Y, N]), mk, () => 60, NOW, SIM);
  assert.deepEqual(Object.keys(b.positions), [Y]); assert.equal(b.sameMarket, 1);
  assert.equal(pmComplement(Y), N); assert.equal(pmComplement(N), Y); assert.equal(pmComplement(`PM:${cid(1)}|Trump`), `PM:${cid(1)}|¬Trump`); assert.equal(pmComplement("BTC"), null);
});

test("2. pas de SHORT sur Polymarket : signal baissier sur « No » → LONG « Yes » (série réelle, ou 1 − p si absente)", () => {
  const Y = `PM:${cid(2)}|Yes`, N = `PM:${cid(2)}|No`;
  // « No » baisse : l'ancien moteur aurait ouvert SHORT « No » ; ici LONG « Yes », sur la vraie série de « Yes »
  const mk = { [N]: pm(ramp(0.8, 0.65)), [Y]: pm(ramp(0.2, 0.35)) }, b = newBook(10_000);
  stepBook(b, BP([N]), mk, () => 60, NOW, SIM);
  assert.deepEqual(Object.keys(b.positions), [Y]); const p = b.positions[Y];
  assert.equal(p.dir, 1); assert.equal(p.from, N); assert.ok(Math.abs(p.entry - 0.355) < 1e-9);   // mid 0,35 + demi-tick (cote lisse : Roll nul)
  // « Yes » sans série : construite comme 1 − cote de « No » (mirrorSeries)
  const mk2 = { [N]: pm(ramp(0.8, 0.65)) }, b2 = newBook(10_000);
  stepBook(b2, BP([N]), mk2, () => 60, NOW, SIM);
  assert.equal(b2.positions[Y].dir, 1); assert.ok(Math.abs(mk2[Y].c[60] - 0.35) < 1e-9); assert.equal(mk2[Y].mirrorOf, N);
  // la position tenue hors univers reste gérée : la cote de « Yes » s'effondre → stop
  mk2[N].c.push(0.99); mk2[N].h.push(0.99); mk2[N].l.push(0.99); mk2[N].t.push(NOW + 61 * H);
  Object.assign(mk2[Y], mirrorSeries(mk2[N], N));
  stepBook(b2, BP([N]), mk2, () => 61, NOW + H, SIM);
  assert.equal(b2.positions[Y], undefined); assert.equal(b2.trades.at(-1).reason, "stop"); assert.equal(b2.trades.at(-1).side, "long");
  // aucun SHORT Polymarket, ni en D1 (labo synthétique, PMPROXY) : le Blueprint « Dérive des cotes » du Quant Vault tourne toujours
  const vault = quantVaultLibrary(NOW).find((x) => x.id === "vault-fm-odds"), m = runSyntheticBenchmark({ ...vault.blueprint, family: vault.family });
  assert.ok(m.trades > 0); assert.ok(m.scenarios.length === 5);
  assert.deepEqual(mirrorSeries({ c: [0.2, 0.3], h: [0.25, 0.3], l: [0.2, 0.28], t: [1, 2] }).h, [0.8, 0.72]);
});

test("3. plafond de 25 % du capital par sous-jacent : « BTC dip $55k / $50k / $45k » et le perp BTC ne dépassent pas 2 500 $ ensemble", () => {
  assert.equal(THEME_CAP, 0.25);
  const T = (n, k) => [`PM:${cid(n)}|Yes`, pm(ramp(0.2, 0.32), `Will Bitcoin dip to $${k},000 by December 31, 2026?`)];
  const legs = [T(3, 55), T(4, 50), T(5, 45), [`PM:${cid(6)}|Yes`, pm(ramp(0.2, 0.32), "Will the Fed cut rates in December?")]];
  // tailles poussées (risque 5 % par trade, plafonds de nombre levés) pour que seul le plafond par thème limite : avec le
  // profil actuel (1 % de risque sur un stop de 16 points), un pari pèse ~200 $ ; les 58 % observés en live venaient de
  // paris ouverts sous les anciens stops ATR trop serrés
  const CFG = { ...SIM, riskPerTrade: 0.05, maxSameDirPerClass: 9, maxPositions: 9 };
  const mk = Object.fromEntries(legs), b = newBook(10_000);
  stepBook(b, { ...BP(legs.map(([k]) => k)), side: "long" }, mk, () => 60, NOW, CFG);
  // exposition au prix de marché (mid), comme le calcul du plafond et enforceCaps ; l'entrée paie en plus un demi-spread
  const val = (pred) => Object.entries(b.positions).filter(([k]) => pred(k)).reduce((a, [k, q]) => a + q.qty * mk[k].c[60], 0);
  const btc = val((k) => themeOf(k, mk[k].title) === "BTC");
  assert.ok(btc <= 0.25 * 10_000 + 1, `BTC ${btc}`); assert.ok(btc > 2_400, `BTC ${btc}`);   // 1 000 + 1 000 + 500 (10 % par pari)
  assert.equal(Object.keys(b.positions).filter((k) => themeOf(k, mk[k].title) === "BTC").length, 3);
  assert.ok(val((k) => themeOf(k, mk[k].title) === "FED") > 0);                                    // un autre thème passe
  // une 4e jambe BTC (perp) : refusée, le thème est plein
  const btcPerp = { t: mk[legs[0][0]].t, c: ramp(90_000, 99_000), h: ramp(90_000, 99_000), l: ramp(90_000, 99_000), funding: Array(61).fill(0), xVel: Array(61).fill(1), xBias: Array(61).fill(0), pm: Array(61).fill(0) };
  const b2 = structuredClone(b);
  stepBook(b2, { ...BP(["BTC"]), side: "long" }, { ...mk, BTC: btcPerp }, () => 60, NOW, CFG);
  assert.equal(b2.positions.BTC, undefined); assert.equal(b2.themeCapped, 1);
  assert.deepEqual([themeOf("xyz:CL"), themeOf("BRENTOIL"), themeOf("io:BTC"), themeOf(`PM:${cid(7)}|No`, "Will ETH reach $5,000?")], ["OIL", "OIL", "BTC", "ETH"]);
  assert.match(themeOf(`PM:${cid(8)}|Yes`, "Will it rain in Paris?"), /^PM:0x8/);               // thème inconnu : le marché lui-même
});

test("4. remise à zéro unique de D2 : positions purgées, historique vidé, 10 000 $ (0 %), observation repartie de maintenant ; carnet daté ; D3 intact", () => {
  const book = () => { const b = newBook(10_000); b.positions[`PM:${cid(9)}|Yes`] = { dir: 1, qty: 3000, entry: 0.4, fee: 0, stop: 0.24, tp: 0.95, bars: 9, t0: NOW - 9 * H, equity0: 10_000 };
    b.trades.push({ T: "BTC", side: "short", entry: 1, exit: 1.1, pnl: -300, ret: -0.03, bars: 3, reason: "stop", tOpen: NOW - 20 * H, tClose: NOW - 17 * H }); b.equity = 9_550; b.cash = 9_700; b.curve = [[NOW - 20 * H, 10_000], [NOW - H, 9_550]]; return b; };
  const prod = { version: 1, entries: [   // état de production : pas de d2ResetV
    { id: "fm", name: "Fama-MacBeth · Dérive des cotes", division: "D2", blueprint: BP(["ALL_PM"]), recalib: [{}], d2: { since: iso(NOW - 3 * 24 * H), book: book(), metrics: { trades: 7, maxDrawdown: 0.045 } } },
    { id: "gf", name: "GraphFactorStatArb", division: "D2", blueprint: BP(["BTC"]), d2: { since: iso(NOW - 24 * H), book: book(), metrics: { trades: 1 } } },
    { id: "d3", name: "Champion", division: "D3", blueprint: BP(["ETH"]), d2: { since: iso(NOW - 9 * 24 * H), book: book(), metrics: { trades: 30 } }, d3: { since: iso(NOW - 2 * 24 * H), peak: 10_000, drawdown: 0 } }], log: [] };
  const st = stepLeagues(prod, { series: {} }, { now: NOW });
  for (const id of ["fm", "gf"]) {
    const e = st.entries.find((x) => x.id === id);
    assert.equal(e.division, "D2"); assert.equal(e.d2.since, iso(NOW)); assert.deepEqual(e.d2.book.positions, {}); assert.equal(e.d2.book.trades.length, 0);
    assert.equal(e.d2.book.equity, 10_000); assert.equal(e.d2.book.capital, 10_000); assert.equal(e.d2.metrics.trades, 0); assert.equal(e.d2.metrics.totalReturn, 0);
    assert.equal(e.d2Resets.length, 1); assert.equal(e.d2Resets[0].trades, 1); assert.equal(e.d2Resets[0].openPositions, 1); assert.equal(e.recalib, undefined);
  }
  assert.equal(st.entries.find((x) => x.id === "d3").d2.book.trades.length, 1);                  // champion de D3 non touché
  assert.equal(st.d2ResetV, D2_RESET_V); assert.ok(st.log.some((l) => /remise à zéro de D2 .*Fama-MacBeth.*GraphFactorStatArb/.test(l.msg)));
  // idempotente : un 2e pas (cycle suivant, tick rapide) ne remet rien à zéro
  st.entries[0].d2.book.trades.push({ T: "X", pnl: 1 });
  const st2 = stepLeagues(st, { series: {} }, { now: NOW + H });
  assert.equal(st2.entries[0].d2.book.trades.length, 1); assert.equal(st2.entries[0].d2Resets.length, 1);
  assert.equal(resetD2(st2, { now: NOW + 2 * H }).log.length, st2.log.length);
  // carnet permanent : date de remise à zéro, bilan D2 repris à 0
  const L = updateLedger(null, st, NOW), r = L.strategies.find((x) => x.id === "fm");
  assert.equal(r.dates.d2ResetAt, iso(NOW)); assert.equal(r.d2Resets.length, 1); assert.equal(r.d2Stats.trades, 0);
  // un état neuf n'a rien à remettre à zéro
  assert.equal(emptyLeagues().d2ResetV, D2_RESET_V);
});

test("séries des ligues : l'issue complémentaire tenue est suivie (1 − p) quand seule l'autre issue a un historique", () => {
  const Y = `PM:${cid(1)}|Yes`, N = `PM:${cid(1)}|No`;
  const hist = { pm: { [`${cid(1)}|No`]: { cid: cid(1), outcome: "No", title: "Will Bitcoin dip to $45,000?", pts: [[NOW - 2 * H, 0.8], [NOW - H, 0.75]] } } };
  const L = updateLiveMarket({ series: {} }, { history: hist, now: NOW, assets: [Y, N] });
  assert.deepEqual(L.series[Y].c, [0.2, 0.25]); assert.equal(L.series[Y].mirrorOf, N); assert.equal(L.series[Y].title, "Will Bitcoin dip to $45,000?");
  const st = { ...emptyLeagues(), entries: [{ id: "a", division: "D2", blueprint: BP([N]), d2: { book: { positions: { [Y]: {} } } } }] };
  assert.ok(leagueAssets(st, null).includes(Y));                                                   // position tenue hors univers suivie
});
