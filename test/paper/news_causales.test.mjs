// Dépêches et posts : heure de publication, heure de réception, jamais de date inventée. Aucun réseau.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rss, published } from "../../lib/news.mjs";
import { buildFlash } from "../../lib/paper/flash.mjs";
import { ingest, epsilonSummary, normalizePost, postBias } from "../../lib/paper/x_scraper.mjs";

const NOW = Date.UTC(2026, 11, 23, 12), MIN = 60e3, iso = (t) => new Date(t).toISOString();
const item = (title, date) => `<item><title>${title}</title><link>u</link>${date ? `<pubDate>${date}</pubDate>` : ""}</item>`;

test("RSS : date absente, illisible ou future écartée avant la limite ; publication et réception distinctes", () => {
  const xml = item("Sans date") + item("Illisible", "bientôt") + item("Future", new Date(NOW + MIN).toUTCString()) + item("Publiée", new Date(NOW - 30 * MIN).toUTCString());
  assert.deepEqual(rss(xml, "Fed", 1, NOW).map((x) => [x.title, x.t, x.rx]), [["Publiée", NOW - 30 * MIN, NOW]]);
  assert.equal(rss(xml, "Fed", 5, NOW + 2 * MIN).length, 2);                          // la future est lue une fois publiée
  assert.deepEqual(published([{ t: NaN }, { t: null }, { t: undefined }, { t: NOW + 1 }], NOW), []);
});

test("bandeau : une date future n'est pas ramenée à maintenant, une date absente n'est pas inventée", () => {
  const text = "Fed holds rates steady as inflation cools", f = (createdAt, now = NOW) => buildFlash(null, [{ id: "a", text, createdAt }], { now });
  assert.deepEqual([f(iso(NOW + MIN)).items.length, f(iso(NOW + MIN)).stats.future], [0, 1]);
  assert.deepEqual([f(null).items.length, f(null).stats.undated], [0, 1]);
  const ok = f(iso(NOW + MIN), NOW + 5 * MIN).items[0]; assert.deepEqual([ok.t, ok.rx], [iso(NOW + MIN), iso(NOW + 5 * MIN)]);
});

test("flux ε : post sans date ou daté du futur jamais actif, relu une fois publié ; idée de stratégie sans date gardée", () => {
  const p = (createdAt, id = "1") => ({ id, text: "BREAKING: $BTC ETF inflows hit a record", author: "DeItaone", createdAt });
  assert.equal(normalizePost(p(null), NOW).t, null); assert.equal(normalizePost(p(iso(NOW - MIN)), NOW).rx, NOW);
  const none = ingest([p(null)], {}, { env: {}, now: NOW }); assert.deepEqual([none.stats.undated, Object.keys(none.cache.posts).length], [1, 0]);
  const fut = ingest([p(iso(NOW + MIN))], {}, { env: {}, now: NOW }); assert.equal(fut.stats.future, 1); assert.deepEqual(epsilonSummary(fut.cache, NOW), {});
  assert.equal(ingest([p(iso(NOW + MIN))], fut.cache, { env: {}, now: NOW + 2 * MIN }).stats.epsilon, 1);
  const old = { posts: { x: { id: "x", kind: "epsilon", tickers: ["BTC"], t: NOW + MIN, w: 1, bias: 1, text: "", author: "a" } } };
  assert.deepEqual(epsilonSummary(old, NOW), {});                                     // cache d'avant : le futur reste muet
  const idea = ingest([{ id: "g", src: "github", text: "Kalman filter pairs trading backtest, sharpe 1.4, z-score entry", author: "q" }], {}, { env: {}, now: NOW });
  assert.equal(idea.stats.infinity, 1); assert.equal(Object.values(idea.cache.posts)[0].undated, true);
});

test("promotion : « pump » et « moon » ne valent aucun biais haussier ; une information, si", () => {
  assert.equal(postBias("$BTC PUMP incoming, to the moon"), 0); assert.equal(postBias("ETF approved, record inflows"), 1); assert.equal(postBias("exchange hacked"), -1);
});
