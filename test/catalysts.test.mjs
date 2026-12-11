// Catalyseurs de la frise du Cockpit : indexation par mots-clés, filtres par calque, fusion sur 30 jours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { index, fromNews, fromWhales, fromMacro, whaleAlert, merge, collect, CAT_CFG, clusterNews, sameStory, titleTokens, amounts } from "../lib/catalysts.mjs";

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
  assert.equal(cot.length, 5); assert.equal(cot[1].event_ts, NOW - 10 * D); assert.ok(Math.abs(cot[0].chg - 0.01) < 1e-9);
  assert.ok(cot.every((c) => c.t > c.event_ts && c.t === c.available_ts));   // posés à la publication (lib/bitemporal.mjs)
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

/* ---------- regroupement des dépêches quasi identiques (lot 3.1) ---------- */
const nw = (id, min, title, assets, extra = {}) => ({ id: "n:" + id, t: NOW + min * 60e3, layer: "news", kind: "catalyst", title, src: id, url: "https://ex/" + id, assets, ...extra });
const BTCN = ["BTC", "ETH"];

test("regroupement : même nouvelle reprise par 5 titres FR en 70 min → 1 repère daté de la première, sources listées", () => {
  const list = [
    nw("bfm", 68, "Le cours du bitcoin replonge de plus belle et dégringole de 11%: cette fois les marchés ont peur", BTCN),
    nw("zone", 0, "Le bitcoin plonge de plus de 10%, peur sur la sécurité crypto", BTCN, { hot: true }),
    nw("parisien", 17, "Alerte américaine sur le chiffrement : le bitcoin perd plus de 10 % de sa valeur", BTCN),
    nw("figaro", 23, "Le bitcoin plonge de plus de 10 % après une alerte américaine sur le chiffrement", BTCN),
    nw("bourso", 64, "MARCHÉS-Le bitcoin s'effondre après l'alerte lancée par les géants de l'IA sur le chiffrement", BTCN),
    { id: "w:1", t: NOW + 5 * 60e3, layer: "whales", kind: "open", title: "baleine", assets: ["BTC"], delta: 2e6 },
  ];
  const out = clusterNews(list), news = out.filter((c) => c.layer === "news");
  assert.equal(news.length, 1); assert.equal(out.length, 2);
  const c = news[0];
  assert.equal(c.t, NOW); assert.equal(c.id, "n:zone"); assert.equal(c.title, list[1].title); assert.equal(c.hot, true);
  assert.deepEqual(c.sources.map((s) => s.src), ["zone", "parisien", "figaro", "bourso", "bfm"]);   // ordre chronologique
  assert.ok(c.sources.every((s) => s.url && s.title && Number.isFinite(s.t)));
  assert.ok(!("_tok" in c) && !("_amt" in c));
  assert.equal(list[0].sources, undefined);   // l'historique brut n'est jamais modifié
});

test("regroupement : FR / EN et Telegram confondus, signatures de canal ignorées ; fenêtre ±90 min ancrée sur la première", () => {
  const out = clusterNews([
    nw("wg1", 0, "BREAKING: 🇺🇸 Federal Reserve raises interest rates by 25bps. @WatcherGuru", ["SPX", "GOLD", "BTC"], { kind: "social" }),
    nw("wg2", 0, "BREAKING: 🇺🇸 Federal Reserve raises interest rates by 25bps. 🔴Detected Instantly on WG Terminal @WatcherGuru", ["SPX", "GOLD", "BTC"], { kind: "social" }),
    nw("ct", 1, "🇺🇸 BREAKING: The Federal Reserve has decided to raise interest rates by 25 bps. News | Markets | YouTube", ["SPX", "GOLD", "BTC"], { kind: "social" }),
    nw("fr", 30, "La Fed relève ses taux de 25 points de base", ["SPX", "GOLD", "BTC"]),
    // même acteur, autre sujet (pas de rattachement en chaîne) ; puis la même dépêche 95 min après la première : nouveau repère
    nw("warsh", 56, "JUST IN: Fed Chair Kevin Warsh did not receive an email from President Trump calling for an interest rate cut", ["SPX", "GOLD", "BTC"], { kind: "social" }),
    nw("late", 95, "Federal Reserve raises interest rates by 25bps, statement shows", ["SPX", "GOLD", "BTC"]),
  ]).filter((c) => c.layer === "news").sort((a, b) => a.t - b.t);
  assert.deepEqual(out.map((c) => c.sources?.length ?? 1), [4, 1, 1]);
  assert.deepEqual(out[0].sources.map((s) => s.src), ["wg1", "wg2", "ct", "fr"]);   // « relève ses taux » = « raises rates »
  assert.ok(out.some((c) => c.id === "n:warsh" && !c.sources)); assert.ok(out.some((c) => c.id === "n:late" && !c.sources));
});

test("regroupement : actifs différents, montants différents ou sujets distincts restent séparés", () => {
  // mêmes mots, actifs différents
  assert.equal(sameStory(nw("a", 0, "Le pétrole bondit après les frappes", ["OIL"]), nw("b", 5, "Le pétrole bondit après les frappes", ["SPX", "NVDA"])), false);
  // même tournure, montants différents
  assert.deepEqual([...amounts("Bitcoin reclaims $50,000")], [50000]); assert.deepEqual([...amounts("KRACH : chute vers 50 000$")], [50000]);
  assert.deepEqual([...amounts("Over $2 trillion wiped out")], [2e12]); assert.deepEqual([...amounts("3,5 milliards de dollars levés")], [3.5e9]);
  assert.equal(sameStory(nw("a", 0, "JUST IN: Bitcoin reclaims $50,000.", BTCN), nw("b", 60, "JUST IN: Bitcoin reclaims $1 trillion market cap.", BTCN)), false);
  assert.equal(sameStory(nw("a", 0, "JUST IN: Bitcoin reclaims $50,000.", BTCN), nw("b", 1, "Bitcoin reclaims $50,000 as shorts get squeezed", BTCN)), true);
  // sujets distincts sur le même actif
  assert.equal(sameStory(nw("a", 0, "Nvidia board sued for reinstating Jensen Huang as CEO", ["NVDA", "SPX"]), nw("b", 40, "JD Vance says Nvidia CEO Jensen Huang is not being investigated", ["NVDA", "SPX"])), false);
  // concepts : synonymes ramenés au même jeton, chiffres ignorés, « Warsh » n'est pas « war »
  assert.ok(titleTokens("Le bitcoin dégringole").has("↓") && titleTokens("Bitcoin tumbles").has("↓") && titleTokens("Bitcoin tumbles").has("btc"));
  assert.ok(!titleTokens("Kevin Warsh speaks").has("war"));
  // calques Baleines / Macro jamais regroupés
  const m = [{ id: "cot:1", t: NOW, layer: "macro", kind: "cftc", title: "CFTC · Or", assets: ["GOLD"] }, { id: "cot:2", t: NOW, layer: "macro", kind: "cftc", title: "CFTC · Or", assets: ["GOLD"] }];
  assert.equal(clusterNews(m).length, 2); assert.deepEqual(clusterNews([]), []); assert.deepEqual(clusterNews(null), []);
});
