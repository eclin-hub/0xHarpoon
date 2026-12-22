// Le juge (public/judge_core.js, judge.js) et les résumés « En bref » : calcul, regroupement des paris, pages et publication.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const rd = (f) => readFileSync(new URL("../../" + f, import.meta.url), "utf8");
const ctx = vm.createContext({ console, App: { views: {}, PAGES: true }, fetch: async () => ({ ok: false }), h: (t, a, ...k) => ({ t, a, k: k.flat(Infinity) }), Ch: { el: () => ({}) }, FAMILY_LBL: {}, cls: () => "", spct: (x) => String(x), coinName: (c) => c });
vm.runInContext(["judge_core", "judge_data", "judge", "brief"].map((f) => rd(`public/${f}.js`)).join("\n") + "\nglobalThis.O = { Juge, JudgeData, LeagueJudge, FundStudies, Brief };", ctx);
const { Juge, JudgeData, LeagueJudge, FundStudies, Brief } = ctx.O, DAY = 86400e3;
const trade = (day, pnl, k = 0) => ({ tOpen: day * DAY, tClose: day * DAY + 3600e3 * (1 + k), pnl, fees: 1, exec: 1 });
const entry = (id, trades, extra = {}) => ({ id, name: id, family: "f", division: "D2", d2: { book: { capital: 10000, trades } }, ...extra });

test("juge : le même gain tient avec un essai et ne tient plus avec 200 essais avoués", () => {
  const s = FundStudies.demo[0], a = LeagueJudge.judge(s, 1), b = LeagueJudge.judge(s, 200);
  assert.equal(a.verdict, "tient"); assert.notEqual(b.verdict, "tient"); assert.ok(b.exige > a.exige); assert.equal(a.gain, b.gain);
});
test("juge : opérations ouvertes au même instant = un seul pari ; frais annualisés ; carnet vide = rien", () => {
  const s = LeagueJudge.subject(entry("x", [trade(1, 50), trade(1, -20, 1), trade(11, 30)]));
  assert.equal(s.x.length, 2); assert.equal(s.ops, 3); assert.ok(Math.abs(s.x[0] - 0.003) < 1e-12); assert.ok(Math.abs(s.connus * s.annees - 0.0006) < 1e-12);
  assert.equal(LeagueJudge.subject(entry("x", [])), null); assert.equal(LeagueJudge.subject({ d2: {} }), null);
});
test("juge : perte nette et régulière = à écarter même sous un an ; peu de recul = trop tôt ; arrêtées reprises du carnet", () => {
  const lose = Array.from({ length: 40 }, (_, i) => trade(i, i % 5 ? -40 : 10)), win = Array.from({ length: 40 }, (_, i) => trade(i, i % 5 ? 40 : -10));
  const R = LeagueJudge.rows({ entries: [entry("perd", lose), entry("gagne", win), entry("neuve", [trade(1, 5)])] }, { strategies: [{ id: "perd" }, { id: "vieille", name: "vieille", d2Stats: { trades: 9, totalReturn: -0.02 }, exitReason: "D2 : PF" }] });
  const by = Object.fromEntries(R.rows.map((r) => [r.id, r])); assert.equal(R.essais, 2);
  assert.equal(by.perd.v, "ecarter"); assert.equal(by.gagne.v, "tot"); assert.equal(by.neuve.v, "tot"); assert.equal(by.neuve.r, null); assert.equal(by.vieille.v, "arret");
  assert.equal(R.rows.at(-1).id, "vieille"); for (const r of R.rows) assert.ok(LeagueJudge.missing(r).length > 5);
});
test("études : onze résumés, neuf aux données contestées, aucune ne tient, aucune série de prix publiée", () => {
  assert.equal(FundStudies.list.length, 11); assert.equal(FundStudies.list.filter((s) => s.conteste).length, 9);
  for (const s of FundStudies.list) { assert.notEqual(s.verdict, "tient"); assert.equal(Object.values(s).some((v) => Array.isArray(v)), false, s.id); }
  assert.equal(JudgeData.refs, undefined);
});
test("pages : chaque page a un nom et une utilité, scripts chargés et publiés, pas de donnée privée", () => {
  const core = rd("public/core.js"), idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs"), c = vm.createContext({});
  vm.runInContext(core.match(/const ROUTES = \[[\s\S]*?\];/)[0] + core.match(/const INFO = \{[\s\S]*?\n\};/)[0] + "globalThis.o = { ROUTES, INFO };", c);
  for (const r of c.o.ROUTES) { const i = c.o.INFO[r.id]; assert.ok(i?.[0] && i[1].length > 20, r.id); }
  for (const k of Object.keys(Brief.TEXT)) assert.ok(c.o.INFO[k], k);
  assert.match(idx, /judge_core\.js[\s\S]*judge_data\.js[\s\S]*judge\.js[\s\S]*brief\.js[\s\S]*main\.js/); assert.match(snap, /"judge_core\.js", "judge_data\.js", "judge\.js", "brief\.js", "main\.js"/);
  assert.doesNotMatch(rd("public/judge_data.js") + rd("public/judge.js") + rd("public/brief.js"), /C:\\|Users[\\/]|@gmail|claude\.ai/);
});
test("En bref : aucune donnée = aucune erreur", () => { for (const [k, f] of Object.entries(Brief.TEXT)) assert.doesNotThrow(() => f({}), k); });
test("juge : une stratégie qui ne gagne plus depuis des années est signalée éteinte, sans changer le verdict", () => {
  const w = (i) => Math.sin(i * 2.4) * 0.01, dead = Array.from({ length: 144 }, (_, i) => (i < 84 ? 0.02 : 0) + w(i)), alive = Array.from({ length: 144 }, (_, i) => 0.01 + w(i));
  const a = Juge.juger(dead, { essais: 1, fraisConnus: 0.01 }), b = Juge.juger(alive, { essais: 1, fraisConnus: 0.01 });
  assert.ok(a.t >= 2); assert.equal(a.recent.eteinte, true); assert.equal(b.recent.eteinte, false); assert.equal(Math.round(a.recent.annees), 5);
  assert.equal(Juge.juger(alive.slice(0, 24), {}).recent, undefined);
});
