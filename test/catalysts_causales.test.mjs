// Causalité de la frise : première réception gardée, jamais inventée ; aucun fait daté dans le futur hors calendrier.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromNews, merge } from "../lib/catalysts.mjs";

const NOW = Date.UTC(2026, 11, 23, 12), H = 3600e3, D = 24 * H;
const T = "URGENT : la Fed baisse ses taux";
const dep = (t, rx, x = {}) => fromNews([{ title: T, t, rx, hot: true, ...x }])[0];
const wa = (t, rx) => fromNews([{ title: "1,200 #BTC (98,123,456 USD) transferred from unknown wallet to #Coinbase", t, rx, whale: true }])[0];

test("relire une dépêche ne repousse pas sa première réception, quel que soit l'ordre", () => {
  const a = dep(NOW - 3 * H, NOW - 2 * H), b = dep(NOW - 3 * H, NOW);
  for (const [s, f] of [[a, b], [b, a]]) {
    const [m] = merge([s], [f], NOW);
    assert.equal(m.t, NOW - 3 * H); assert.equal(m.available_ts, NOW - 2 * H);
  }
  assert.equal(merge([wa(NOW - 3 * H, NOW - 2 * H)], [wa(NOW - 3 * H, NOW)], NOW)[0].available_ts, NOW - 2 * H);
});

test("une date de publication avancée après coup ne rend pas la dépêche connue plus tôt", () => {
  const [m] = merge([dep(NOW - 2 * H, NOW - H)], [dep(NOW - 5 * H, NOW)], NOW);
  assert.equal(m.t, NOW - 5 * H); assert.equal(m.available_ts, NOW - H);
});

test("réception inconnue : absente, et la relecture d'une ancienne entrée ne l'invente pas", () => {
  const old = dep(NOW - 3 * H);
  assert.ok(!("available_ts" in old));
  const [m] = merge([old], [dep(NOW - 3 * H, NOW)], NOW);
  assert.ok(!("available_ts" in m));
});

test("futur : dépêche, Whale Alert et baleine écartées ; calendrier macro gardé", () => {
  const cal = { id: "c:USD:cpi", t: NOW + D, layer: "macro", kind: "calendar", title: "USD · CPI", assets: ["SPX"] };
  const whale = { id: "w:1", t: NOW + 1, layer: "whales", kind: "open", title: "x", assets: ["BTC"], delta: 2e6 };
  assert.deepEqual(merge([dep(NOW + H, NOW)], [wa(NOW + H, NOW), whale, cal], NOW).map((c) => c.id), ["c:USD:cpi"]);
  assert.equal(merge([], [dep(NOW, NOW), { ...whale, t: NOW }], NOW).length, 2);
});
