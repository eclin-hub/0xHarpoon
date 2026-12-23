import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { packOf, lexicon, targetOf, refusal, agentSchedule, evaluateAgent } from "../lib/research/agentic_sentiment.mjs";
import { publicStatus } from "../lib/research/agentic_public.mjs";
import { schedule, evaluate, validDays } from "../lib/research/agentic_lab.mjs";
const rd = (f) => JSON.parse(readFileSync(new URL("../docs/research/" + f, import.meta.url), "utf8")), H = 3600e3, MIN = 60e3, DAY = 24 * H, T0 = Date.UTC(2026, 0, 5);
const SPEC = { ...rd("agentic_h2.json"), startAt: T0 }, ONE = { ...rd("agentic_h1.json"), startAt: T0 };
const item = (title, t) => ({ title, t, src: "s", assets: ["BTC"] }), items = (n, t) => Array.from({ length: n }, (_, i) => item("dépêche " + i, t - i * MIN));
test("paquet : ni futur, ni trop vieux, ni doublon, ni source périmée", () => {
  const at = T0 + 5 * MIN, st = (o = {}) => ({ x: { social: { at, items: [...items(12, at), item("futur", at + 1), item("vieux", at - 13 * H), item("dépêche 0", at - H), { title: "sans actif", t: at, assets: [] }], ...o }, wire: [] } });
  const p = packOf(st(), at + MIN, SPEC); assert.equal(p.status, "ok"); assert.equal(p.items.length, 12); assert.ok(p.items.every((x) => x.title.startsWith("dépêche")));
  assert.equal(packOf(st(), at + 3 * H, SPEC).status, "périmé"); assert.equal(packOf(st({ at: at + H }), at, SPEC).status, "périmé"); assert.equal(packOf({}, at, SPEC).status, "périmé");
  assert.equal(packOf(st({ items: items(3, at) }), at, SPEC).status, "insuffisant");
});
test("règle et lexique figés", () => {
  assert.deepEqual([0.3, 0.29, 0, -0.29, -0.3].map((s) => targetOf(s, SPEC)), [0.5, 0, 0, 0, -0.5]);
  assert.equal(lexicon([{ title: "ETF approved" }, { title: "Exchange hacked" }, { title: "Record high" }, { title: "rien" }], SPEC), 0.33); assert.equal(lexicon([], SPEC), 0);
});
const pack = (slot, status = "ok") => ({ type: "pack", hypothesis: SPEC.id, hash: "p" + slot, slot, receivedAt: slot + 6 * MIN, pack: { status, observedAt: slot, items: items(12, slot), fearGreed: 10 } });
const said = (slot, score, o = {}) => ({ type: "agent_decision", hypothesis: SPEC.id, slot, at: slot + 8 * MIN, pack: "p" + slot, score, confidence: 0.5, rationale: "raison", ...o });
test("décision refusée : retard, paquet absent, futur ou périmé, doublon, score hors bornes", () => {
  const P = [pack(T0)], no = (d, pr = []) => refusal(d, P, pr, SPEC); assert.equal(no(said(T0, 0.4)), null);
  assert.match(no(said(T0, 0.4, { at: T0 + 31 * MIN })), /retard/); assert.match(no(said(T0, 0.4, { at: T0 + 5 * MIN })), /postérieur/); assert.match(no(said(T0, 0.4, { pack: "x" })), /absent/);
  assert.match(no(said(T0, 0.4), [said(T0, 0)]), /déjà/); for (const s of [2, NaN, "1"]) assert.match(no(said(T0, s)), /invalide/); assert.match(refusal(said(T0, 0.4), [pack(T0, "périmé")], [], SPEC), /périmé/);
  assert.match(no(said(T0, 0.4, { rationale: " " })), /invalide/);
});
function world(days, px) { const out = []; for (let t = T0 + 5 * MIN; t < T0 + days * DAY + 20 * MIN; t += 15 * MIN) { const m = { status: "ok", receivedAt: t, bids: [[px(t) - 1, 1e6]], asks: [[px(t) + 1, 1e6]] }; out.push({ type: "tick", receivedAt: t, market: { BTC: m, ETH: m }, candles: { BTC: [] }, fundings: { BTC: [] }, macro: {}, house: { status: "périmé" } }); } return out; }
test("exécution au relevé suivant la décision ; créneau sans agent = maintien motivé ; le futur ne change rien", () => {
  const w = world(1, () => 1e5), rec = [pack(T0), said(T0, 0.8), pack(T0 + 4 * H), pack(T0 + 8 * H, "insuffisant")], s = agentSchedule(w, rec, SPEC);
  assert.deepEqual(s.slice(0, 4).map((x) => x.target), [0.5, null, null, null]); assert.match(s[1].why, /agent/); assert.match(s[2].why, /insuffisantes/); assert.match(s[3].why, /relevé/);
  assert.ok(w[s[0].i].receivedAt <= T0 + 8 * MIN && w[s[0].i + 1].receivedAt > T0 + 8 * MIN); assert.deepEqual(agentSchedule(w.slice(0, 20), rec, SPEC), s.slice(0, 2));
});
test("agent clairvoyant mieux que ses témoins ; petit échantillon toujours insuffisant ; agent identique au lexique sans apport", () => {
  const up = (t) => (Math.floor((t - T0) / DAY) % 2 ? -1 : 1), px = (t) => 1e5 * Math.exp(0.02 * (((t - T0) % DAY) / DAY) * up(t) + (up(t) < 0 ? 0.02 : 0)), w = world(6, px), rec = [];
  for (let s = T0; s < T0 + 6 * DAY; s += 4 * H) rec.push(pack(s), said(s, up(s) * 0.9));
  const e = evaluateAgent(w, rec, SPEC, ONE), n = e.costs["×1"].netUsd; assert.equal(e.verdict, "insuffisant"); assert.ok(n["agent sentiment"] > n["acheteur aux mêmes heures"] && n["agent sentiment"] > 0 && n["signal inversé"] < 0); assert.equal(n["liquidités"], 0);
  assert.ok(e.costs["×2"].netUsd["agent sentiment"] < n["agent sentiment"]); assert.equal(e.costs["×1"].pass, false);
});
test("résumé public : aucun chiffre avant un jour complet, manquants listés, ni titre ni ligne de journal", () => {
  const make = (d) => { const ticks = world(d, () => 1e5), records = [...ticks, pack(T0), said(T0, 0.8)]; return publicStatus({ log: { records, seq: 9, head: "a".repeat(64) }, ticks, spec: ONE, h1: evaluate(ticks, ONE), h1Schedule: schedule(ticks, ONE), agentSpec: SPEC, h2: evaluateAgent(ticks, records, SPEC, ONE), days: validDays(ticks, ONE) }); };
  const a = make(0.4), b = make(2); assert.equal(a.hypotheses[0].books, null); assert.ok(b.hypotheses[0].books.length >= 6); assert.equal(b.hypotheses[0].position, 0.5);
  assert.deepEqual(a.sources.filter((s) => s.status === "manquant").map((s) => s.id), ["macro", "fed", "x", "cohort"]); assert.doesNotMatch(JSON.stringify(b), /dépêche 1|"bids"/);
});
