import { test } from "node:test";
import assert from "node:assert/strict";
import { clean, DAY, days, FIRMS, H, lexicon, match, pick, SPAN, stamps, universe } from "../lib/research/b5.mjs";
test("titres : bonne société, pas de faux ami, texte nettoyé", () => {
  assert.deepEqual(match("Intel and AMD shares jump"), ["INTC", "AMD"]); assert.deepEqual(match("US intel says pineapple metadata"), []); assert.deepEqual(match("Moderna's vaccine approved"), ["MRNA"]); assert.deepEqual(match("Full circle: a micron-sized chip"), []); assert.equal(clean("A &amp; B&#x27;s <b>x</b>\n y"), "A & B's b x /b y"); for (const k of ["NVDA", "SP500", "ANT", "OPENAI", "GOLD"]) assert.ok(!(k in FIRMS));
});
test("horloge : jours ouvrés, fenêtres avant la décision, ni futur ni vieil article", () => {
  const D = days(); assert.ok(D.every((t) => ![0, 6].includes(new Date(t).getUTCDay()))); assert.ok(D[0] >= Date.UTC(2026, 6, 1) && Date.parse(SPAN.to) < Date.UTC(2026, 11, 28)); const d = D[1], S = stamps(d); assert.equal(S.length, 480); assert.ok(Math.min(...S) === d - 4 * H && Math.max(...S) < d + 12 * H);
  const dec = d + 12 * H, a = (o) => ({ seen: dec - H, date: dec - 2 * H, title: "Tesla shares rise on deal " + (o.title ?? ""), ...o, ...(o.title && { title: o.title }) }), L = [a({ title: "Tesla opens a cafe in town" }), a({ seen: dec, title: "Tesla shares futures leak now" }), a({ seen: dec - 20 * H, title: "Tesla stock too old here" }), a({ date: dec - 90 * H, title: "Tesla stock old article" }), a({ seen: dec - 3 * H, title: "Tesla shares rise after results" }), a({ title: "Tesla shares rise after results!" })]; const p = pick(L, dec); assert.deepEqual(p.map((x) => x.title), ["Tesla shares rise after results!", "Tesla opens a cafe in town"]); assert.equal(pick(L, dec, 1).length, 1);
});
test("univers : 20 jours passés, seuil de volume, suite sans effet ; lexique signé", () => {
  const t = Date.UTC(2026, 6, 6), mk = (v, n = 30) => new Map(Array.from({ length: n * 24 }, (_, i) => [t - 25 * DAY + i * H, [1, 1, v]])), B = { A: mk(1e5), B: mk(2e5), C: mk(1e4), D: mk(3e5) }; for (const k of [...B.D.keys()]) if (k < t - 10 * DAY) B.D.delete(k); assert.deepEqual(universe(B, t), ["B", "A"]); assert.deepEqual(universe(B, t, 1), ["B"]); for (const k of B.A.keys()) if (k >= t) B.A.set(k, [9, 9, 9e9]); assert.deepEqual(universe(B, t), ["B", "A"]); assert.equal(lexicon(["Tesla beats and surges", "Tesla faces lawsuit"]), 1);
});
import { priceAt, run, untilt } from "../lib/research/b5.mjs";
test("compte quotidien : prix, frais sur le changement réel, financement, sortie payée ; penchant retiré avec le passé seul", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`), m = new Map([[0, [100, 101]], [H, [102, 103]], [5 * H, [110, 111]]]); assert.deepEqual([priceAt(m, H), priceAt(m, 3 * H), priceAt(m, 5 * H), priceAt(m, -H)], [102, 103, 110, null]);
  const P = { A: [100, 110, 110], B: [50, 50, 50] }, px = (s, t) => P[s][t], plan = [{ U: ["A", "B"], w: [0.3, -0.3] }, { U: ["A", "B"], w: [0.3, -0.3] }], x = run(plan, [0, 1, 2], px, () => 0, 0); near(x.net, 3); const f = run(plan.slice(0, 1), [0, 1], px, (s) => (s === "A" ? 0.01 : 0), 10); near(f.net, 100 * (0.03 - 0.003 - 0.0006 - 0.00063)); near(f.turnover, 0.6 + 0.63);
  const u = untilt([{ U: ["A"], p: [0.6] }, { U: ["A"], p: [0.6] }, { U: ["A"], p: [0.9] }]); near(u[0][0], 0.1); near(u[1][0], 0); near(u[2][0], 0.3);
});
