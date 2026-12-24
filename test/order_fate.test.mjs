import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { orderFates, rateLedger, reference, usage } from "../lib/research/order_fate.mjs";
import { venueState, silence, fillable } from "../lib/research/venue_hours.mjs";
const rd = (f) => JSON.parse(readFileSync(new URL("../docs/research/" + f, import.meta.url), "utf8")), MIN = 60e3, H = 60 * MIN, T0 = Date.UTC(2026, 0, 5), S = { ...rd("agentic_h1.json"), startAt: T0 }, ARMS = { ...rd("agentic_h3.json"), startAt: T0 };
const tick = (t, pct, o = {}) => { const m = { status: "ok", bids: [[99, 1e6]], asks: [[101, 1e6]] }; return { type: "tick", receivedAt: t, market: { BTC: m }, fundings: {}, macro: pct === undefined ? {} : { fred: { status: "ok", series: [{ id: "DGS3MO", value: pct, observation: "o" + pct }] } }, ...o }; };
test("sort des ordres : exécuté, expiré après un trou, inchangé, maintien, en attente", () => {
  const T = [0, 15, 180, 195, 210, 225, 240, 255].map((m) => tick(T0 + m * MIN)), sch = [{ i: 1, target: 0.5 }, { i: 2, target: 0.5 }, { i: 4, target: 0.5 }, { i: 5, target: null }, { i: 6, target: 0 }, { i: 7, target: -0.5 }];
  assert.deepEqual(orderFates(T, sch, S), ["expiré", "exécuté", "inchangé", "maintien", "exécuté", "en attente"]); assert.deepEqual(orderFates(T, sch, S, 2), [null, null, null, null, "exécuté", "en attente"]);
  assert.deepEqual(orderFates(T.slice(0, 5), sch.slice(0, 2), S), ["expiré", "exécuté"]); assert.deepEqual(orderFates(T, [], S), []);
});
test("registre des taux : daté par la réception, ne fait que s'allonger, vide sans lecture", () => {
  const T = [tick(T0), tick(T0 + H, 4), tick(T0 + 2 * H, 4), tick(T0 + 3 * H, 5)], a = rateLedger(T.slice(0, 3)), b = rateLedger(T); assert.deepEqual(a, { ledger: [{ from: T0 + H, pct: 4, observation: "o4" }], seenAt: T0 + 2 * H });
  assert.deepEqual(b.ledger.slice(0, 1), a.ledger); assert.equal(b.ledger[1].from, T0 + 3 * H); assert.equal(rateLedger(T.slice(0, 1)), null); assert.equal(rateLedger([tick(T0, NaN)]), null);
  assert.deepEqual(reference(T, [], S, T0, b), { at: T0 + H, net: 0 }); assert.equal(reference(T, [], S, T0, null), null); assert.equal(reference(T, [], S, T0 + 9 * H, b), null);
  assert.ok(reference(T, [{ i: 0, target: 0.5 }], S, T0, b).net < 0);   // coûts payés avant la référence : retirés du gain comparé
});
test("usage : flux lu, éligible et remis à un décideur sont trois faits ; sans réponse, rien n'est utilisé", () => {
  const at = T0 + H, it = (id, src, h) => ({ id, src, publishedAt: at - h * H, title: id, firstSeen: at - MIN }), src = { type: "sources", receivedAt: at - MIN, sources: { fed: { status: "ok", observedAt: at - MIN, lastAt: at - 2 * H, items: [it("a", "Fed", 2), it("b", "Fed", 100)] }, sec: { status: "ok", observedAt: at - MIN, lastAt: at - 5 * H, items: [] }, boj: { status: "ok", observedAt: at, lastAt: at + 9 * H } } };
  const pack = { type: "arm_pack", slot: T0, receivedAt: at, blocks: { officiel: { status: "ok", items: [it("a", "Fed", 2)], values: { DFR: { value: 2 } } } } }, yes = { type: "arm_decision", slot: T0, arm: "officiel" };
  const u = usage([src, pack, yes], ARMS); assert.deepEqual([u.fed.eligible, u.fed.used, u.fed.lastEventAt], [1, 1, at - 2 * H]); assert.deepEqual([u.ecb_rate.used, u.macro.used], [1, 0]); assert.deepEqual(u.sec, { lastEventAt: at - 5 * H }); assert.equal(u.boj.lastEventAt, undefined);
  for (const r of [[src, pack], [src, pack, { ...yes, arm: "chiffres" }], [src, pack, { ...yes, unavailable: "x" }]]) { const v = usage(r, ARMS); assert.deepEqual([v.fed.eligible, v.fed.used], [1, 0]); }
  assert.deepEqual(usage([], ARMS), {});
});
test("horaires : 24/12 le NYSE ferme à 18 h UTC, fermeture prévue sans panne ; Hyperliquid garde sa propre horloge ; hors calendrier vérifié, inconnu", () => {
  const u = (d, h, m = 0) => Date.UTC(2026, 11, d, h, m); assert.deepEqual([venueState("nyse", u(24, 14, 29)), venueState("nyse", u(24, 14, 30)), venueState("nyse", u(24, 17, 59)), venueState("nyse", u(24, 18)), venueState("nyse", u(25, 16)), venueState("nyse", u(28, 16)), venueState("cme", u(24, 16)), venueState("nyse", NaN)], ["fermé", "ouvert", "ouvert", "fermé", "fermé", "inconnu", "inconnu", "inconnu"]);
  assert.equal(silence("nyse", [], u(24, 19)), "fermeture prévue"); assert.equal(silence("nyse", [], u(24, 16)), "panne"); assert.equal(silence("nyse", [], u(28, 16)), "inconnu");
  assert.equal(silence("hyperliquid", [], u(25, 16)), "panne"); assert.equal(silence("hyperliquid", [u(25, 15, 30)], u(25, 16)), "coté"); assert.equal(silence("hyperliquid", [u(25, 17)], u(25, 16)), "panne"); assert.equal(silence("hyperliquid:xyz", [], u(25, 16)), "panne");
  const q = { kind: "carnet", venue: "nyse", at: u(24, 16), bid: 1, ask: 2 }; assert.equal(fillable(q, "nyse"), true); for (const x of [{ ...q, kind: "règlement" }, { ...q, at: u(24, 18) }, { ...q, ask: 0 }, { ...q, venue: "hyperliquid:xyz" }, { ...q, venue: "cme", kind: "règlement" }, null]) assert.equal(fillable(x, "nyse"), false);
});
