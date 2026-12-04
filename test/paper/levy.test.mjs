// Gène LevyPathLeadLag (aire de Lévy) : grammaire, évaluateur, labo synthétique, séries live, Chimera ; X coupé par défaut.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateBlueprint, coerceBlueprint, inferFamily, BLOCKS, blueprintPrompt } from "../../lib/paper/blueprint.mjs";
import { blockSignal, scoreAt } from "../../lib/paper/blueprint_eval.mjs";
import { generateScenario, rng } from "../../lib/paper/synthetic_market.mjs";
import { setLiveImbalance, updateLiveMarket, admitBlueprints, emptyLeagues } from "../../lib/paper/league_engine.mjs";
import { quantVaultLibrary } from "../../lib/paper/quant_vault.mjs";
import { levyPmHl, levyAssetMatrix, levyBookFlows, levyMult, leadLag } from "../../lib/paper/cross_venue.mjs";
import { runXAlpha, X_OFF_STATUS } from "../../lib/paper/x_scraper.mjs";
import { CONFIG } from "../../lib/paper/config.mjs";
import { SYSTEM_PROMPT } from "../../lib/paper/decision.mjs";

const H = 3600e3, NOW = Date.UTC(2026, 11, 4, 12);
const BP = { name: "LevyPathLeadLag", thesis: "flux L2 meneur", universe: ["BTC"], side: "both", horizon_hours: 12,
  blocks: [{ type: "levy_leadlag", weight: 0.8, params: { lookback: 48, window: 4, min_score: 0.1, horizon: 2 } }], entry: { score_above: 0.3 }, exit: { stop_atr: 2, take_profit_atr: 3, max_hold_hours: 12 } };

test("grammaire : bloc levy_leadlag validé, borné, aliasé, famille stat_arb_leadlag, présent dans le prompt", () => {
  assert.ok(BLOCKS.levy_leadlag);
  assert.ok(validateBlueprint(BP).ok);
  assert.equal(validateBlueprint({ ...BP, blocks: [{ type: "levy_leadlag", weight: 0.8, params: { lookback: 5 } }] }).ok, false);
  const c = coerceBlueprint({ ...BP, blocks: [{ type: "path_signature", weight: 2, params: { lookback: 999, window: 6 } }] });
  assert.equal(c.blocks[0].type, "levy_leadlag"); assert.equal(c.blocks[0].weight, 1); assert.equal(c.blocks[0].params.lookback, 240);
  assert.equal(inferFamily({ ...BP, name: "X", thesis: "flux" }), "stat_arb_leadlag");
  assert.match(blueprintPrompt(null), /levy_leadlag: lookback 12\.\.240/);
});

// série où le déséquilibre précède le prix d'une barre
function leadSeries(n = 200, seed = 5, strength = 0.9) {
  const R = rng(seed), imb = [], c = [100];
  for (let i = 0; i < n; i++) imb.push(Math.tanh(R.n()));
  for (let i = 1; i < n; i++) c.push(c[i - 1] * Math.exp(0.004 * (strength * imb[i - 1] + (1 - strength) * R.n())));
  return { t: c.map((_, i) => i * H), c, h: c, l: c, funding: c.map(() => 0), xVel: c.map(() => 1), xBias: c.map(() => 0), pm: c.map(() => 0), imb };
}

test("évaluateur : le flux L2 qui mène donne un signal dans son sens ; sans avance, 0 ; historique court, null", () => {
  const s = leadSeries(), b = BP.blocks[0];
  assert.equal(blockSignal(b, s, 10), null);
  let agree = 0, n = 0;
  for (let i = 60; i < 200; i++) { const v = blockSignal(b, s, i); if (v == null || v === 0) continue; n++;
    const flow = s.imb[i] + s.imb[i - 1]; if (Math.sign(v) === Math.sign(flow)) agree++; }
  assert.ok(n > 50 && agree / n > 0.9, `${agree}/${n}`);
  // prix qui mène le flux (flux = rendement passé) : score négatif → signal 0
  const p = leadSeries(200, 6, 0); p.imb = p.c.map((x, i) => (i ? Math.log(x / p.c[i - 1]) * 100 : 0)).map((x, i, a) => (i < a.length - 1 ? a[i] : 0));
  const lagged = { ...p, imb: [0, ...p.c.slice(1).map((x, i) => Math.log(x / p.c[i]) * 100)].map((x, i, a) => (i ? a[i - 1] : 0)) };
  const zeros = Array.from({ length: 100 }, (_, k) => blockSignal(b, lagged, 100 + k)).filter((v) => v != null);
  assert.ok(zeros.filter((v) => v === 0).length / zeros.length > 0.8);
  // série Polymarket : pas de meneur
  assert.equal(blockSignal(b, { ...s, kind: "pm", imb: undefined }, 100), null);
  assert.ok(scoreAt({ ...BP }, s, 120) !== undefined);
});

test("labo synthétique : déséquilibre L2 généré à part, autres séries inchangées et déterministes", () => {
  const a = generateScenario(1), b = generateScenario(1);
  assert.deepEqual(a.series.BTC.imb, b.series.BTC.imb);
  assert.equal(a.series.BTC.imb.length, a.series.BTC.c.length);
  assert.ok(a.series.BTC.imb.every((x) => x >= -1 && x <= 1));
  // empreinte relevée avec le générateur d'avant le canal imb (commit b93787a) : prix inchangés au bit près
  assert.equal(a.series.BTC.c.at(-1), 49648.84009953095);
});

test("séries live : déséquilibre posé sur la dernière barre récente seulement, aligné sur les prix", () => {
  const live = { series: { BTC: { t: [NOW - 2 * H, NOW - H, NOW], c: [1, 2, 3], h: [1, 2, 3], l: [1, 2, 3], funding: [0, 0, 0], xVel: [1, 1, 1], xBias: [0, 0, 0], pm: [0, 0, 0] } } };
  const book = { bids: [[100, 3]], asks: [[100, 1]] };
  assert.equal(setLiveImbalance(live, { BTC: book }, { now: NOW }), 1);
  assert.deepEqual(live.series.BTC.imb, [null, null, 0.5]);
  assert.equal(setLiveImbalance(live, { BTC: book }, { now: NOW + 2 * H }), 0);   // barre trop ancienne
  const L = updateLiveMarket(live, { markets: { BTC: { mark: 4, funding: 0 } }, now: NOW + H });
  assert.equal(L.series.BTC.imb.length, L.series.BTC.c.length); assert.equal(L.series.BTC.imb.at(-1), null);
});

test("Quant Vault : LevyPathLeadLag passe le Labo D1 et le protocole 35 graines → D1Q", () => {
  const lib = quantVaultLibrary(NOW).filter((x) => x.id === "vault-levy-path-leadlag");
  assert.equal(lib.length, 1); assert.equal(lib[0].protocol, "35"); assert.equal(lib[0].family, "stat_arb_leadlag");
  const st = admitBlueprints(emptyLeagues(), lib, { now: NOW });
  const e = st.entries[0];
  assert.equal(e.division, "D1Q", e.outReason);
  assert.ok(e.d1.protocol35.pass && e.d1.protocol35.oosPF > 1.2 && e.d1.protocol35.maxDrawdown < 0.1);
});

test("Chimera : aire de Lévy PM ↔ HL, matrice des majeurs, flux L2 → prix, confirmation du lead-lag", () => {
  // cote qui précède le prix d'une heure
  const R = rng(9), n = 60, steps = Array.from({ length: n }, () => R.n() * 0.01);
  const t0 = NOW - (n - 1) * H, pts = [], s = { t: [], c: [] };
  let p = 0.5, x = 100;
  for (let k = 0; k < n; k++) { p += steps[k]; pts.push([t0 + k * H, p]); x *= Math.exp(k ? steps[k - 1] : 0); s.t.push(t0 + k * H); s.c.push(x); }
  const lv = levyPmHl(pts, s, { bullish: true, now: NOW });
  assert.equal(lv.leader, "PM"); assert.ok(lv.score > 0.5);
  assert.equal(levyPmHl(pts, s, { bullish: false, now: NOW }).leader, "HL");   // seuil bas : la cote du Oui baisse quand le prix monte
  assert.equal(levyPmHl([], s, { now: NOW }), null);
  // confirmation / contradiction
  assert.ok(levyMult({ score: 0.6 }, 1) > 1.2); assert.equal(levyMult({ score: 0.6 }, -1), 0.6); assert.equal(levyMult(null, 1), 1);
  const a = { cid: "0x1", q: "q", asset: "BTC", coin: "BTC", kind: "above", quality: 0.9, pPM: 0.5, move2h: { pm: 0.1, hl: 0.01, retSd: 0.5 } };
  assert.ok(leadLag({ ...a, levy: { score: 0.6 } }).confidence > leadLag(a).confidence);
  assert.ok(leadLag({ ...a, levy: { score: -0.6 } }).confidence < leadLag(a).confidence);
  // matrice : ETH suit BTC
  const e = Array.from({ length: 200 }, () => R.n() * 0.01), ser = { BTC: { t: [], c: [] }, ETH: { t: [], c: [] } };
  let b1 = 100, b2 = 100;
  for (let k = 0; k < 200; k++) { b1 *= Math.exp(e[k]); b2 *= Math.exp(k ? e[k - 1] : 0); ser.BTC.t.push(k * H); ser.BTC.c.push(b1); ser.ETH.t.push(k * H); ser.ETH.c.push(b2); }
  const M = levyAssetMatrix(ser);
  assert.equal(M.pairs[0].leader, "BTC"); assert.equal(M.pairs[0].follower, "ETH"); assert.ok(M.matrix[0][1] === -M.matrix[1][0]);
  // flux L2 (ecology_state) qui mène le prix
  const eco = { coins: { BTC: Array.from({ length: 40 }, (_, k) => { const im = Math.tanh(e[k] * 100); return [k * H, 1e6, 1e6 * (1 + im), 1e6 * (1 - im), 0]; }) } };
  const sb = { t: [], c: [] }; let y = 100;
  for (let k = 0; k < 40; k++) { y *= Math.exp(k ? Math.tanh(e[k - 1] * 100) * 0.01 : 0); sb.t.push(k * H); sb.c.push(y); }
  const F = levyBookFlows(eco, { BTC: sb });
  assert.equal(F.BTC.leader, "L2"); assert.ok(F.BTC.score > 0.5);
});

test("X coupé par défaut : aucune requête X, aucun avertissement, sources gratuites gardées ; workflow et cycle alignés", async () => {
  assert.equal(CONFIG.x.enabled, false);
  const warns = [], warn = console.warn; console.warn = (...a) => warns.push(a.join(" "));
  try {
    const { alpha } = await runXAlpha({ x: false, env: { TWITTER_AUTH_TOKEN: "a", TWITTER_CT0: "b" }, exec: async () => { throw new Error("X ne doit pas être appelé"); },
      fetch: async () => { throw new Error("pas de réseau"); }, extract: null, scorer: null, now: NOW, free: false, builders: false });
    assert.equal(alpha.source, null); assert.equal(alpha.xEnabled, false); assert.match(alpha.status, /X coupé/); assert.equal(alpha.status, X_OFF_STATUS);
    assert.ok(!alpha.notes.some((n) => /cookies|twitter|agent-reach/i.test(n)));
  } finally { console.warn = warn; }
  assert.ok(!warns.some((w) => /\[X\]/.test(w)), warns.join("\n"));
  const wf = readFileSync(new URL("../../.github/workflows/trading_loop.yml", import.meta.url), "utf8");
  assert.match(wf, /if: vars\.X_ENABLED == 'true'/); assert.match(wf, /--with-x' \|\| '--no-x'/);
  const paper = readFileSync(new URL("../../scripts/paper.mjs", import.meta.url), "utf8");
  assert.match(paper, /--with-x/); assert.match(paper, /x: withX/);
});

test("panel : consigne de style courte et chiffrée, l'avocat du diable reste au siège contrarien", () => {
  assert.match(SYSTEM_PROMPT, /no hedging/); assert.match(SYSTEM_PROMPT, /contrarian seat plays devil's advocate/); assert.match(SYSTEM_PROMPT, /10 words max, numbers first/);
});
