// Catalyseurs de la frise du Cockpit : indexation par mots-clés, filtres par calque, fusion sur 30 jours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { index, fromNews, fromWhales, fromMacro, whaleAlert, merge, collect, CAT_CFG } from "../lib/catalysts.mjs";

const NOW = Date.UTC(2026, 11, 5, 12), H = 3600e3, D = 86400e3;
const has = (a, ...x) => x.every((k) => a.includes(k));

test("indexation : Nvidia / OpenAI / Anthropic → NVDA et S&P 500 ; Fed / CPI → S&P 500, Or, BTC ; OPEP / conflit → Pétrole, Or", () => {
  assert.ok(has(index("Anthropic lève 10 milliards").assets, "NVDA", "SPX"));
  assert.ok(has(index("OpenAI announces new model").assets, "NVDA", "SPX"));
  assert.ok(has(index("La Fed baisse ses taux").assets, "SPX", "GOLD", "BTC"));
  assert.ok(has(index("US CPI hotter than expected").assets, "SPX", "GOLD", "BTC"));
  assert.ok(has(index("L'OPEP prolonge ses coupes").assets, "OIL"));
  assert.ok(has(index("Frappes en Iran : le conflit s'étend").assets, "OIL", "GOLD"));
  assert.deepEqual(index("Recette de la tarte aux pommes").assets, []);
  // étiquettes héritées de lib/news.mjs
  assert.ok(has(index("sans mot-clé", ["NDX"]).assets, "SPX"));
});

test("news : garde les dépêches fortes qui touchent un actif de la frise", () => {
  const out = fromNews([
    { title: "Nvidia annonce une nouvelle puce", t: NOW - H, src: "Reuters" },
    { title: "Bitcoin : analyse hebdomadaire calme", t: NOW - H, src: "Blog" },
    { title: "URGENT : missile tiré vers Israël", t: NOW - 2 * H, hot: true },
    { title: "Météo du week-end", t: NOW, hot: true },
  ]);
  assert.equal(out.length, 2);
  assert.ok(out.every((c) => c.layer === "news" && c.assets.length));
});

test("Whale Alert : ≥ 1 M$ sur BTC / ETH / stablecoins vers le calque Baleines, sens du flux décodé", () => {
  const w = whaleAlert({ title: "🚨 🚨 1,200 #BTC (98,123,456 USD) transferred from unknown wallet to #Coinbase", t: NOW });
  assert.equal(w.layer, "whales"); assert.deepEqual(w.assets, ["BTC"]); assert.equal(w.delta, 98123456); assert.match(w.flow, /dépôt/);
  assert.equal(whaleAlert({ title: "500 #BTC (900,000 USD) transferred", t: NOW }), null);
  assert.equal(whaleAlert({ title: "9,000,000 #DOGE (2,000,000 USD) transferred", t: NOW }), null);
  const viaNews = fromNews([{ title: "💵 50,000,000 #USDT (50,012,000 USD) minted at Tether Treasury", t: NOW, whale: true }]);
  assert.equal(viaNews[0].layer, "whales"); assert.match(viaNews[0].flow, /émission/);
});

test("baleines suivies : seuil de 1 M$ et correspondance des coins Hyperliquid", () => {
  const out = fromWhales([
    { src: "hl", coin: "BTC", kind: "open", side: "long", delta: 2.5e6, t: NOW, addr: "0xa", name: "Alpha" },
    { src: "hl", coin: "xyz:GOLD", kind: "add", side: "short", delta: -1.2e6, t: NOW, addr: "0xb" },
    { src: "hl", coin: "BTC", kind: "open", side: "long", delta: 4e5, t: NOW, addr: "0xc" },
    { src: "hl", coin: "DOGE", kind: "open", side: "long", delta: 5e6, t: NOW, addr: "0xd" },
    { src: "pm", title: "Fed rate cut in December?", outcome: "Yes", delta: 1.5e6, t: NOW, addr: "0xe" },
  ]);
  assert.equal(out.length, 3);
  assert.deepEqual(out[1].assets, ["GOLD"]);
  assert.ok(has(out[2].assets, "SPX", "GOLD", "BTC"));
});

test("macro : calendrier à fort impact et 5 relevés CFTC hebdomadaires reconstruits", () => {
  const out = fromMacro({
    calendar: { events: [{ title: "CPI m/m", cur: "USD", t: NOW + D, impact: "High" }, { title: "Retail", cur: "USD", t: NOW, impact: "Low" }] },
    cot: { markets: [{ topic: "GOLD", code: "088691", name: "Or", date: NOW - 3 * D, net: 0.21, spark: [0.1, 0.12, 0.15, 0.18, 0.2, 0.21] }] },
  });
  const cal = out.filter((c) => c.kind === "calendar"), cot = out.filter((c) => c.kind === "cftc");
  assert.equal(cal.length, 1); assert.ok(has(cal[0].assets, "SPX", "GOLD", "BTC"));
  assert.equal(cot.length, 5); assert.equal(cot[1].t, NOW - 10 * D); assert.ok(Math.abs(cot[0].chg - 0.01) < 1e-9);
});

test("fusion : dédoublonnage, fenêtre de 30 jours, quota de news par jour, idempotence", () => {
  const n = (i, t, hot = false) => ({ id: "n:" + i, t, layer: "news", title: "x" + i, assets: ["BTC"], hot });
  const old = [n("vieux", NOW - 31 * D), n("a", NOW - 2 * D)];
  const fresh = [n("a", NOW - 2 * D + H), n("b", NOW - H), { id: "cot:1", t: NOW - 3 * D, layer: "macro", assets: ["GOLD"] }];
  const m = merge(old, fresh, NOW);
  assert.deepEqual(m.map((c) => c.id), ["n:b", "n:a", "cot:1"]);
  assert.equal(m[1].t, NOW - 2 * D);   // première heure vue conservée
  assert.deepEqual(merge(m, fresh, NOW), m);
  const many = Array.from({ length: CAT_CFG.newsPerDay + 10 }, (_, i) => n("d" + i, NOW - 5 * D + i * 60e3, i === 39));
  const q = merge([], many, NOW);
  assert.equal(q.length, CAT_CFG.newsPerDay);
  assert.ok(q.some((c) => c.id === "n:d39"));   // l'urgente passe le quota en premier
});

test("collect : rassemble les trois calques depuis l'état du serveur", () => {
  const S = { events: [{ src: "hl", coin: "ETH", kind: "open", side: "long", delta: 3e6, t: NOW, addr: "0x1" }],
    x: { wire: [{ title: "Powell : la Fed décide de baisser ses taux", t: NOW, assets: ["Taux"] }], social: { items: [] },
      catalystNews: [{ title: "1,000 #ETH (3,500,000 USD) transferred from #Binance to unknown wallet", t: NOW, whale: true }],
      calendar: { events: [] }, cot: { markets: [] } } };
  const layers = collect(S, NOW).map((c) => c.layer).sort();
  assert.deepEqual(layers, ["news", "whales", "whales"]);
});
