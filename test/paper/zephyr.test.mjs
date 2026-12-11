// Project Zephyr : arbitrage météo d'ensemble (ECMWF / GFS / ICON) sur les marchés Polymarket de température maximale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { parseBin, binLabelFromQuestion, weatherDate, cityKey, detectWeatherMarkets, parseEnsemble, parseForecast, ensembleDistribution, binProbability, bookDepth,
  weatherLiquidityOk, maxOrderUsd, fetchWeatherEvents, climatologyFromArchive, normalFor, forecastGroup, calibrate, calibrated, biasShift, spreadInflation, tradableDate, loOf, hiOf, WEATHER_CFG, STATIONS } from "../../lib/paper/weather_oracle.mjs";
import { kellyFraction, sizeOrder, fillPrice, zephyr1Signals, zephyr2Signals, newZephyrBook, openSignals, payoutOf, settlePosition, markBook, brakeState, simulateZephyr,
  runZephyrBench, runZephyrProtocol35, admitZephyr, stepZephyrLeague, runZephyrCycle, emptyZephyr, ZEPHYR_CFG, ZEPHYR_STRATEGIES, ZEPHYR_LAB,
  rejectReason, emptyRejects, ZEPHYR_REJECTS, TELEMETRY_TARGET } from "../../lib/paper/weather_strategies.mjs";
import { d1Verdict } from "../../lib/paper/league_engine.mjs";
import { PUBLIC_PAPER_FILES, FILES } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 11, 3, 12), DAY = 86400e3;
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
const book = (ask, usdAtBest, { more = [], bid = null, minSize = 5 } = {}) => ({ asks: [[ask, usdAtBest / ask], ...more], bids: bid ? [[bid, 100]] : [], minSize });

/* ---------------- 1. parsing des tranches °C / °F et des marchés ---------------- */

test("tranches : °C / °F, extrêmes, fourchettes, négatifs, libellé tiré de la question", () => {
  const P = (s, u) => { const b = parseBin(s, u); return b && [loOf(b), hiOf(b), b.unit]; };
  assert.deepEqual(P("9°C or below"), [-Infinity, 9, "C"]);
  assert.deepEqual(P("≤ 10°C"), [-Infinity, 10, "C"]);
  assert.deepEqual(P("≥ 13°C"), [13, Infinity, "C"]);
  assert.deepEqual(P("13°C or higher"), [13, Infinity, "C"]);
  assert.deepEqual(P("11-12°C"), [11, 12, "C"]);
  assert.deepEqual(P("10°C"), [10, 10, "C"]);
  assert.deepEqual(P("-2°C"), [-2, -2, "C"]);
  assert.deepEqual(P("between 48-49°F"), [48, 49, "F"]);
  assert.deepEqual(P("48–49°F"), [48, 49, "F"]);
  assert.deepEqual(P("60°F or higher"), [60, Infinity, "F"]);
  assert.deepEqual(P("43°F or below"), [-Infinity, 43, "F"]);
  assert.deepEqual(P("48-49", "F"), [48, 49, "F"]);                 // unité de la station à défaut
  assert.equal(parseBin("48-49"), null);                            // sans unité : refusée
  assert.equal(binLabelFromQuestion("Will the highest temperature in New York City be between 48-49°F on December 4?"), "48-49°F");
  assert.equal(weatherDate("on December 4?", NOW), "2026-12-04");
  assert.equal(weatherDate("on January 2", Date.UTC(2026, 11, 30)), "2027-01-02");   // passage d'année
  assert.equal(cityKey("Highest temperature in NYC on December 4?"), "nyc");
  assert.equal(STATIONS.nyc.icao, "KLGA"); assert.equal(STATIONS.london.icao, "EGLC"); assert.equal(STATIONS.nyc.unit, "F");
});

const gm = (city, label, i, px, { day = 4, closed = false } = {}) => ({ question: `Will the highest temperature in ${city} be ${label} on December ${day}?`, conditionId: `0x${city.replace(/ /g, "")}${day}-${i}`,
  groupItemTitle: label, outcomes: '["Yes","No"]', outcomePrices: JSON.stringify([String(px), String(1 - px)]), clobTokenIds: JSON.stringify([`y${i}${city}`, `n${i}${city}`]), bestAsk: px + 0.01, bestBid: px - 0.01, closed, active: true });
const LONDON = [["8°C or below", 0.05], ["9°C", 0.12], ["10°C", 0.4], ["11°C", 0.25], ["12°C", 0.12], ["13°C or higher", 0.06]];

test("détection : événements Gamma et catalogue relayé → groupes (ville, date), tranches triées, jetons Oui / Non ; marchés fermés et non météo écartés", () => {
  const events = [{ title: "Highest temperature in London on December 4?", slug: "london-dec-4", markets: [...LONDON.map(([l, p], i) => gm("London", l, i, p)).reverse(), gm("London", "14°C", 9, 0.01, { closed: true })] },
    { title: "Will Bitcoin reach $150k?", markets: [{ question: "Will Bitcoin reach $150k?", conditionId: "0xbtc" }] }];
  const catalog = { markets: [{ cid: "0xny1", q: "Will the highest temperature in New York City be 44-45°F on December 4?", outcomes: [{ name: "Yes", price: 0.3, token: "ty" }, { name: "No", price: 0.7, token: "tn" }] },
    { cid: "0xny2", q: "Will the highest temperature in New York City be 46°F or higher on December 4?", outcomes: [{ name: "Yes", price: 0.2, token: "ty2" }, { name: "No", price: 0.8, token: "tn2" }] }] };
  const g = detectWeatherMarkets({ events, catalog, now: NOW });
  assert.deepEqual(g.map((x) => [x.key, x.unit, x.bins.length]), [["london|2026-12-04", "C", 6], ["nyc|2026-12-04", "F", 2]]);
  const L = g[0];
  assert.equal(L.cityName, "London"); assert.equal(L.icao, "EGLC"); assert.equal(L.slug, "london-dec-4");
  assert.deepEqual(L.bins.map((b) => b.label), LONDON.map(([l]) => l));          // triées par borne basse
  assert.deepEqual([L.bins[2].yesToken, L.bins[2].noToken, L.bins[2].price], ["y2London", "n2London", 0.4]);
  assert.deepEqual([g[1].bins[0].lo, g[1].bins[0].hi, g[1].bins[0].yesToken], [44, 45, "ty"]);
});

test("collecte Gamma : tags weather puis temperature, événements dédoublonnés, jamais d'exception", async () => {
  const urls = [];
  const r = await fetchWeatherEvents({ getJson: async (u) => { urls.push(u); if (/temperature/.test(u)) return [{ id: 1, title: "a" }, { id: 2, title: "b" }]; return [{ id: 1, title: "a" }]; } });
  assert.deepEqual(r.events.map((e) => e.id), [1, 2]); assert.equal(r.errors.length, 0);
  assert.ok(urls.every((u) => u.startsWith("https://gamma-api.polymarket.com/events?") && /active=true/.test(u) && /closed=false/.test(u)));
  const ko = await fetchWeatherEvents({ getJson: async () => { throw new Error("HTTP 403"); } });
  assert.deepEqual([ko.events.length, ko.errors.length], [0, 2]);
});

/* ---------------- 2. distribution d'ensemble ---------------- */

// réponse ensemble Open-Meteo synthétique : clés réelles (ecmwf_ifs025_ensemble, ncep_gefs025, icon_seamless_eps)
function ensJson(date, { ecmwf = [11, 0.6, 51], gfs = [10.4, 0.7, 31], icon = [10.8, 0.6, 40], offsetS = 0 } = {}) {
  const time = [], hourly = {};
  for (const d of ["2026-12-03", date]) for (let k = 0; k < 24; k++) time.push(`${d}T${String(k).padStart(2, "0")}:00`);
  const shape = (k) => Math.sin(Math.PI * Math.max(0, k - 6) / 12) ** 2;   // maximum vers 12 h
  const add = (key, tmax) => { hourly[key] = time.map((t) => { const k = Number(t.slice(11, 13)); return t.startsWith(date) ? +(tmax - 6 + 6 * shape(k)).toFixed(2) : 3; }); };
  for (const [suffix, [mu, sd, n]] of [["ecmwf_ifs025_ensemble", ecmwf], ["ncep_gefs025", gfs], ["icon_seamless_eps", icon]]) {
    add(`temperature_2m_${suffix}`, mu);
    for (let m = 1; m < n; m++) add(`temperature_2m_member${String(m).padStart(2, "0")}_${suffix}`, mu + sd * Math.sin(m * 2.399));
  }
  return { timezone: "Europe/London", utc_offset_seconds: offsetS, hourly: { time, ...hourly } };
}

test("ensemble : T max par membre sur la journée locale, poids par modèle, probabilités des tranches (somme 1, °C = °F)", () => {
  const e = parseEnsemble(ensJson("2026-12-04"), "2026-12-04");
  assert.equal(e.members.length, 122);
  assert.deepEqual(Object.fromEntries(["ecmwf", "gfs", "icon"].map((m) => [m, e.members.filter((x) => x.model === m).length])), { ecmwf: 51, gfs: 31, icon: 40 });
  close(e.members.find((x) => x.model === "ecmwf").tmax, 11, 1e-9);                 // maximum de la journée locale, pas de la veille
  const d = ensembleDistribution(e.members, { leadDays: 1 });
  close(d.comps.reduce((a, [, w]) => a + w, 0), 1, 1e-9);
  close(d.mu, 0.45 * 11 + 0.25 * 10.4 + 0.3 * 10.8, 0.05);                            // pondération ECMWF 0,45 / ICON 0,30 / GFS 0,25
  assert.ok(d.sigma > d.spread && d.kernel > 0.7);                                     // noyau maille / station
  const bins = [[-Infinity, 9], [10, 10], [11, 11], [12, Infinity]].map(([lo, hi]) => ({ lo, hi, unit: "C" }));
  close(bins.reduce((a, b) => a + binProbability(d, b), 0), 1, 1e-9);
  // même événement exprimé en °F : [50 ; 51] °F couvre [49,5 ; 51,5[ °F = [9,72 ; 10,83[ °C
  const pF = binProbability(d, { lo: 50, hi: 51, unit: "F" });
  const pC = d.comps.reduce((a, [x, w]) => { const k = d.kernel; const Phi = (z) => 0.5 * (1 + Math.tanh(z * 0.7978845608 * (1 + 0.044715 * z * z))); return a + w * (Phi((10.8333 - x) / k) - Phi((9.7222 - x) / k)); }, 0);
  close(pF, pC, 2e-3);
  assert.equal(parseEnsemble(ensJson("2026-12-04"), "2026-12-09").members.length, 0);   // date absente
});

test("normales saisonnières (archive 10 ans) et prévision complète d'un groupe", () => {
  const time = [], v = [];
  for (let t = Date.UTC(2016, 0, 1); t < Date.UTC(2026, 10, 25); t += DAY) { const d = new Date(t); time.push(d.toISOString().slice(0, 10)); const doy = (t - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY; v.push(12 + 8 * Math.sin((2 * Math.PI * (doy - 110)) / 365) + ((doy * 7) % 5) - 2); }
  const clim = climatologyFromArchive({ daily: { time, temperature_2m_max: v } });
  const n = normalFor(clim, "2026-12-04");
  assert.ok(n.n > 100 && n.mu > 4 && n.mu < 9 && n.sigma > 0.5, JSON.stringify(n));
  const groups = detectWeatherMarkets({ events: [{ title: "Highest temperature in London on December 4?", markets: LONDON.map(([l, p], i) => gm("London", l, i, p)) }], now: NOW });
  const det = { utc_offset_seconds: 0, daily: { time: ["2026-12-03", "2026-12-04"], temperature_2m_max_ecmwf_ifs025: [9, 12], temperature_2m_max_gfs_seamless: [9, 11.5], temperature_2m_max_icon_seamless: [9, 11.2] } };
  assert.deepEqual(parseForecast(det, "2026-12-04"), { ecmwf: 12, gfs: 11.5, icon: 11.2 });
  const g = forecastGroup(groups[0], { ens: ensJson("2026-12-04"), det }, clim, { now: NOW });
  assert.equal(g.tradable, true); close(g.leadDays, 1.125, 0.006);                       // 15 h locales le 04/12
  assert.equal(g.consensus, 11.75); assert.equal(g.dist.n, 122); assert.ok(g.normal.mu > 4);
  close(g.bins.reduce((a, b) => a + b.pMeteo, 0), 1, 2e-3);
  // repli déterministe sans ensemble
  const g2 = forecastGroup(groups[0], { det }, clim, { now: NOW });
  assert.equal(g2.dist.deterministic, true); assert.ok(g2.bins.every((b) => b.pMeteo != null));
  // fenêtre de lecture : après 14 h locales le jour même, ou au-delà de 4 jours, le marché n'est plus lisible
  assert.equal(tradableDate("2026-12-03", 0, Date.UTC(2026, 11, 3, 15)), false);
  assert.equal(tradableDate("2026-12-03", 0, Date.UTC(2026, 11, 3, 9)), true);
  assert.equal(tradableDate("2026-12-09", 0, NOW), false);
});

/* ---------------- 3. profondeur CLOB, micro-bankroll, anti-slippage ---------------- */

test("profondeur CLOB : plancher 150 $ (météo seulement), ordre ≤ 10 % du meilleur niveau", () => {
  const thin = bookDepth(book(0.5, 100, { more: [[0.55, 80]] }));                       // 100 $ + 44 $ = 144 $
  assert.equal(thin.depthUsd, 144); assert.equal(weatherLiquidityOk(thin), false);
  const ok = bookDepth(book(0.5, 100, { more: [[0.55, 100]] }));
  assert.equal(ok.depthUsd, 155); assert.equal(weatherLiquidityOk(ok), true);
  assert.equal(bookDepth(book(0.5, 100, { more: [[0.7, 1000]] })).depthUsd, 100);       // au-delà de 10 points : hors profondeur
  close(maxOrderUsd(ok), 10, 1e-9);
  assert.equal(WEATHER_CFG.minDepthUsd, 150); assert.equal(WEATHER_CFG.maxShareOfBest, 0.1);
  const z = sizeOrder({ p: 0.9, book: book(0.5, 100, { more: [[0.55, 80]] }), bankroll: 1000, scale: "micro" });
  assert.equal(z.ok, false); assert.match(z.why, /profondeur 144 \$ < 150 \$/);
});

test("dimensionnement micro-bankroll : ¼ Kelly, plafonds par ticket, impact, exposition ; minimum de parts", () => {
  close(kellyFraction(0.7, 0.5), 0.4); assert.equal(kellyFraction(0.4, 0.5), 0);
  const deep = book(0.5, 2000, { more: [[0.52, 500]] });
  // 1 000 $ réels : ¼ Kelly = 100 $, ticket 1,5 % = 15 $ → 15 $
  const m = sizeOrder({ p: 0.7, book: deep, bankroll: 1000, scale: "micro" });
  assert.deepEqual([m.ok, m.usd, m.capBy, m.price], [true, 15, "ticket", 0.5]); close(m.shares, 30, 1e-9);
  // 10 000 $ Paper : ¼ Kelly 1 000 $, ticket 400 $, impact 10 % × 2 000 $ = 200 $ → 200 $
  const p = sizeOrder({ p: 0.7, book: deep, bankroll: 10_000, scale: "paper" });
  assert.deepEqual([p.usd, p.capBy], [200, "impact"]);
  // exposition déjà prise : 8 % de 1 000 $ = 80 $, 75 $ engagés → 5 $
  assert.deepEqual((({ usd, capBy }) => [usd, capBy])(sizeOrder({ p: 0.7, book: deep, bankroll: 1000, exposure: 75, scale: "micro" })), [5, "exposition"]);
  // edge faible : ¼ Kelly sous le ticket minimal
  const tiny = sizeOrder({ p: 0.505, book: deep, bankroll: 1000, scale: "micro" });
  assert.equal(tiny.ok, false); assert.match(tiny.why, /ticket .* < 5 \$/);
  // disjoncteur / rodage : multiplicateur sur la taille finale
  assert.equal(sizeOrder({ p: 0.7, book: deep, bankroll: 1000, scale: "micro", riskMult: 0.5 }).usd, 7.5);
  // minimum de parts du carnet (min_order_size)
  const z = sizeOrder({ p: 0.95, book: book(0.85, 2000, { minSize: 50, more: [[0.86, 100]] }), bankroll: 1000, scale: "micro" });
  assert.equal(z.ok, false); assert.match(z.why, /parts < minimum 50/);
});

test("garde-fou anti-slippage : prix moyen en remontant le carnet ; refus au-delà de 0,5 point", () => {
  const b = { asks: [[0.4, 25], [0.45, 100]], bids: [], minSize: 5 };     // 10 $ à 0,40 puis 45 $ à 0,45
  close(fillPrice(b, 10).avg, 0.4); close(fillPrice(b, 30).avg, 30 / (25 + 20 / 0.45), 1e-9);
  assert.equal(fillPrice(b, 1000), null);                                   // carnet trop court
  // en temps normal la règle des 10 % garde l'ordre au meilleur prix ; avec une part plus large, le garde-fou refuse
  const wide = { ...WEATHER_CFG, maxShareOfBest: 5, minDepthUsd: 0 };
  const z = sizeOrder({ p: 0.9, book: b, bankroll: 10_000, scale: "paper", wcfg: wide });
  assert.equal(z.ok, false); assert.match(z.why, /glissement 0\.0\d+ > 0\.005/);
  // règle normale : 10 % des 100 $ du meilleur niveau → 10 $ exécutés en entier à 0,40, sans glissement
  const ok = sizeOrder({ p: 0.9, book: { asks: [[0.4, 250], [0.45, 100]], bids: [], minSize: 5 }, bankroll: 10_000, scale: "paper", wcfg: { ...WEATHER_CFG, minDepthUsd: 0 } });
  assert.deepEqual([ok.ok, ok.price, ok.usd, ok.capBy], [true, 0.4, 10, "impact"]);
});

/* ---------------- 4. signaux Zephyr-1 et Zephyr-2 ---------------- */

const grp = (bins, extra = {}) => ({ key: "london|2026-12-04", city: "london", cityName: "London", date: "2026-12-04", unit: "C", tradable: true, calN: 20, dist: { mu: 10.9, sigma: 1.1 },
  normal: { mu: 8.6, sigma: 3 }, bins: bins.map(([label, lo, hi, pMeteo, price], i) => ({ cid: `c${i}`, label, lo, hi, unit: "C", pMeteo, price, yesToken: `y${i}`, noToken: `n${i}` })), ...extra });

test("Zephyr-1 : edge net ≥ 12 points sur le meilleur ask, cote dans [0,08 ; 0,88], côté Non compris, 2 paris par événement au plus", () => {
  const g = grp([["9°C", 9, 9, 0.1, 0.1], ["10°C", 10, 10, 0.25, 0.4], ["11°C", 11, 11, 0.45, 0.3], ["12°C", 12, 12, 0.15, 0.15], ["13°C+", 13, Infinity, 0.05, 0.05]]);
  const books = { y0: book(0.11, 500), n0: book(0.9, 500), y1: book(0.41, 500), n1: book(0.6, 500), y2: book(0.32, 500), n2: book(0.69, 500), y3: book(0.04, 500), n3: book(0.86, 500), y4: book(0.06, 500), n4: book(0.95, 500) };
  const s = zephyr1Signals([g], books);
  assert.deepEqual(s.map((x) => [x.label, x.side, x.edge]), [["10°C", "No", 0.15], ["11°C", "Yes", 0.13]]);   // 15 et 13 points ; 12°C Oui à 0,04 hors bande
  assert.ok(s.every((x) => x.edge >= 0.12 && x.ask >= 0.08 && x.ask <= 0.88));
  // 11,9 points : pas de signal
  assert.equal(zephyr1Signals([g], { ...books, y2: book(0.331, 500), n1: book(0.751, 500) }).length, 0);
  assert.equal(zephyr1Signals([{ ...g, tradable: false }], books).length, 0);
  // télémétrie : un refus par tranche × côté évaluée (10 carnets : 2 signaux, 8 sous le seuil — le premier filtre qui échoue
  // compte), cote hors bande malgré l'edge → hors univers, marché hors fenêtre compté une fois
  const t = emptyRejects(), tally = (k) => t[k]++;
  assert.equal(zephyr1Signals([g], books, ZEPHYR_CFG, WEATHER_CFG, tally).length, 2);
  assert.deepEqual([t.edge_insuffisant, t.hors_univers], [8, 0]);
  zephyr1Signals([g], { ...books, y3: book(0.02, 500) }, ZEPHYR_CFG, WEATHER_CFG, tally); assert.equal(t.hors_univers, 1);   // 12°C Oui à 0,02 : edge 13 pts, cote sous 0,08
  zephyr1Signals([{ ...g, tradable: false }], books, ZEPHYR_CFG, WEATHER_CFG, tally); assert.equal(t.hors_univers, 2);
});

test("télémétrie D2 : motif de chaque refus de dimensionnement (edge, spread, profondeur L2, autres)", () => {
  assert.deepEqual([...ZEPHYR_REJECTS], ["edge_insuffisant", "spread_trop_large", "profondeur_L2", "hors_univers", "autre"]); assert.equal(TELEMETRY_TARGET, 30);
  assert.equal(rejectReason({ why: "pas d'edge" }), "edge_insuffisant");
  assert.equal(rejectReason({ why: "glissement 0.012 > 0.005" }), "spread_trop_large");
  for (const why of ["carnet vide", "profondeur 120 $ < 150 $", "3.2 parts < minimum 5"]) assert.equal(rejectReason({ why }), "profondeur_L2", why);
  assert.equal(rejectReason({ why: "ticket 1.34 $ < 5 $ (plafond : impact)", capBy: "impact" }), "profondeur_L2");
  assert.equal(rejectReason({ why: "ticket 3 $ < 5 $ (plafond : kelly)", capBy: "kelly" }), "autre");
  for (const why of ["déjà joué", "rodage de la calibration (1 observation(s) < 3)", "disjoncteur : drawdown 6.1 %"]) assert.equal(rejectReason({ why }), "autre", why);
  // de vrais refus de sizeOrder
  assert.equal(rejectReason(sizeOrder({ p: 0.3, book: book(0.4, 900), bankroll: 10_000 })), "edge_insuffisant");
  assert.equal(rejectReason(sizeOrder({ p: 0.8, book: book(0.4, 100), bankroll: 10_000 })), "profondeur_L2");
});

test("Zephyr-2 : cotes à |z| > 2,2 de la normale, ensemble revenu d'au moins 0,5 σ, queue sur-cotée → tranche centrale sous-cotée", () => {
  // normale 8 °C ± 2 ; les cotes centrées vers 13 °C (z ≈ 2,5) ; l'ensemble à 11 °C (z 1,5)
  const g = grp([["10°C or below", -Infinity, 10, 0.2, 0.03], ["11°C", 11, 11, 0.42, 0.12], ["12°C", 12, 12, 0.25, 0.25], ["13°C", 13, 13, 0.09, 0.3], ["14°C or higher", 14, Infinity, 0.04, 0.3]],
    { dist: { mu: 11, sigma: 1 }, normal: { mu: 8, sigma: 2 } });
  const books = Object.fromEntries(g.bins.flatMap((b) => [[b.yesToken, book(b.price + 0.01, 400, { bid: b.price - 0.01 })]]));
  const s = zephyr2Signals([g], books);
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].strategy, s[0].label, s[0].side, s[0].edge], ["zephyr-2", "11°C", "Yes", 0.29]);
  assert.ok(s[0].anomaly.zMkt > 2.2 && s[0].anomaly.zEns <= s[0].anomaly.zMkt - 0.5 && s[0].anomaly.tailOverpriced >= 0.05);
  // l'ensemble suit la foule (pas de retour vers la normale) : pas de signal
  assert.equal(zephyr2Signals([{ ...g, dist: { mu: 12.8, sigma: 1 } }], books).length, 0);
  // anomalie modeste : pas de signal
  assert.equal(zephyr2Signals([{ ...g, normal: { mu: 11, sigma: 2 } }], books).length, 0);
});

/* ---------------- 5. carnets, règlement, calibration, disjoncteur ---------------- */

test("carnets : ouverture, rodage de la calibration, règlement CLOB ou lecture de la station, un pari par marché", () => {
  const g = grp([["10°C", 10, 10, 0.25, 0.4], ["11°C", 11, 11, 0.45, 0.3]]);
  const books = { y0: book(0.41, 500), n0: book(0.6, 500), y1: book(0.32, 500), n1: book(0.69, 500) };
  const b = newZephyrBook(1000);
  const cold = openSignals(b, zephyr1Signals([{ ...g, calN: 1 }], books), books, { now: NOW, scale: "micro" });
  assert.ok(cold.every((x) => !x.size.ok && /rodage/.test(x.size.why))); assert.equal(b.positions.length, 0);
  openSignals(b, zephyr1Signals([g], books), books, { now: NOW, scale: "micro" });
  assert.equal(b.positions.length, 2); close(b.cash, 1000 - 15 - 15, 1e-9);
  assert.ok(openSignals(b, zephyr1Signals([g], books), books, { now: NOW, scale: "micro" }).every((x) => x.size.why === "déjà joué"));
  const [no10, yes11] = [b.positions.find((x) => x.side === "No"), b.positions.find((x) => x.side === "Yes")];
  // lecture 11 °C : Non « 10 °C » gagne, Oui « 11 °C » gagne
  assert.deepEqual([payoutOf(no10, { reading: 11 }), payoutOf(yes11, { reading: 11 }), payoutOf(yes11, { reading: 12 })], [1, 1, 0]);
  assert.equal(payoutOf(yes11, { res: { resolved: true, winner: { token: "y1" } } }), 1);
  assert.equal(payoutOf(no10, { res: { resolved: true, winner: { token: "y0" } } }), 0);
  const t = settlePosition(b, yes11, 1, { now: NOW + DAY });
  close(t.pnl, 15 / 0.32 - 15, 0.01); assert.equal(b.positions.length, 1);
  markBook(b, { n0: 0.7 }, NOW + DAY);
  close(b.equity, b.cash + no10.shares * 0.7, 1e-9);
});

test("calibration des stations : biais (observé − prévu) ajouté, dispersion élargie si l'ensemble est trop sûr de lui", () => {
  const cal = {};
  for (let k = 0; k < 20; k++) calibrate(cal, "london", 1.5, 1);                         // les modèles sous-estiment de 1,5 °C
  assert.equal(cal.london.n, 20); close(cal.london.bias, 1.5, 0.01); close(biasShift(cal.london), 1.5 * 20 / 23, 0.01);
  const d = ensembleDistribution([{ model: "ecmwf", tmax: 10 }, { model: "gfs", tmax: 10 }], { leadDays: 1 });
  assert.ok(calibrated(d, cal.london).mu > d.mu + 1.2);                                   // décalé vers le haut
  const wide = {};
  for (let k = 0; k < 30; k++) calibrate(wide, "x", k % 2 ? 3 : -3, 1);                   // erreurs de ± 3 σ
  assert.ok(spreadInflation(wide.x) > 1.5); assert.ok(calibrated(d, wide.x).sigma > d.sigma * 1.5);
  assert.equal(calibrated(d, null), d);                                                     // station inconnue : inchangée
});

test("disjoncteur : taille ÷ 2 dès 4 % de drawdown, pause de 3 jours à 6 %, puis ÷ 4 jusqu'au retour sous 4 %", () => {
  const b = newZephyrBook(1000);
  assert.equal(brakeState(b, NOW).mult, 1);
  b.peak = 1000; b.equity = 955; assert.equal(brakeState(b, NOW).mult, 0.5);
  b.equity = 935; const s = brakeState(b, NOW);
  assert.deepEqual([s.paused, s.mult], [true, 0]);
  assert.equal(brakeState(b, NOW + 2 * DAY).paused, true);
  assert.equal(brakeState(b, NOW + 3 * DAY + 1).mult, 0.25);
  b.equity = 965; assert.equal(brakeState(b, NOW + 4 * DAY).mult, 1);
  b.equity = 935; b.pausedUntil = new Date(NOW + DAY).toISOString();
  assert.ok(openSignals(b, [{ strategy: "zephyr-1", cid: "x", key: "k", p: 0.9, token: "t", calN: 20 }], {}, { now: NOW }).every((x) => /disjoncteur/.test(x.size.why)));
});

/* ---------------- 6. labo Monte Carlo, ligue Zephyr ---------------- */

test("labo Monte Carlo : déterministe par graine ; Zephyr-2 passe le verdict D1 officiel ; la foule efficiente ne laisse presque aucun edge", () => {
  const a = simulateZephyr("zephyr-2", 7, "base"), b = simulateZephyr("zephyr-2", 7, "base");
  assert.equal(a.trades.length, b.trades.length); assert.equal(a.equity, b.equity);
  assert.deepEqual(ZEPHYR_LAB.scenarios, ["base", "biais_chaud", "sous_dispersion", "foule_efficiente", "carnets_minces"]);
  const r = runZephyrBench("zephyr-2");
  const v = d1Verdict({ trades: r.trades, profitFactor: r.profitFactor, maxDrawdown: r.maxDrawdown, stressSurvivalRate: r.stressSurvivalRate });
  assert.equal(v.pass, true, v.why.join(", "));
  assert.equal(r.byScenario.foule_efficiente.trades, 0);
  const eff = simulateZephyr("zephyr-1", 3, "foule_efficiente"), base = simulateZephyr("zephyr-1", 3, "base");
  assert.ok(eff.trades.length * 20 < base.trades.length, `${eff.trades.length} contre ${base.trades.length}`);
});

test("protocole 35 graines météo (mêmes jeux et seuils que PROTOCOL_35) : Zephyr-2 réussi ; Zephyr-1 qualifié au verdict D1 du labo", () => {
  const p = runZephyrProtocol35("zephyr-2");
  assert.equal(p.pass, true, p.why.join(" ; "));
  assert.ok(p.oosPooled.profitFactor > 1.2 && p.maxDrawdown < 0.1 && p.survival === 1);
  assert.deepEqual(Object.keys(p.sets), ["lab", "oos", "reserve", "fresh"]);
  const r = runZephyrBench("zephyr-1");
  assert.equal(d1Verdict({ trades: r.trades, profitFactor: r.profitFactor, maxDrawdown: r.maxDrawdown, stressSurvivalRate: r.stressSurvivalRate }).pass, true);
});

test("ligue Zephyr : admission D1 (labo + protocole 35) → D2 sans toucher aux 6 places des ligues ; éliminée si le protocole échoue ; relégation aux seuils officiels", () => {
  const good = () => ({ trades: 200, profitFactor: 1.6, winRate: 0.6, psr: 0.9, maxDrawdown: 0.05, stressSurvivalRate: 1, byScenario: {} });
  const st = admitZephyr(null, { now: NOW, bench: good, protocol: (id) => ({ pass: id === "zephyr-1", why: id === "zephyr-1" ? [] : ["DD max 12 % ≥ 10 %"], oosPooled: { profitFactor: 1.5, trades: 900 }, maxDrawdown: 0.08, survival: 1, sets: {} }) });
  assert.deepEqual(st.entries.map((e) => [e.id, e.division]), [["zephyr-1", "D2"], ["zephyr-2", "OUT"]]);
  assert.match(st.entries[1].outReason, /protocole 35 graines : DD max 12 %/);
  assert.equal(st.entries[0].books.paper.capital, 10_000); assert.equal(st.entries[0].books.micro.capital, 1_000);
  assert.equal(admitZephyr(st, { now: NOW, bench: () => { throw new Error("pas de second passage"); } }).entries.length, 2);   // idempotente
  // relégation : drawdown au-delà du profil Polymarket (20 %)
  const e = st.entries[0]; e.books.paper.maxDD = 0.25;
  stepZephyrLeague(st, { now: NOW + DAY });
  assert.equal(e.division, "OUT"); assert.match(e.outReason, /drawdown 25\.0 % > 20 %/);
  assert.deepEqual(ZEPHYR_STRATEGIES.map((s) => s.name), ["Zephyr-1 · Ensemble Forecast Arbitrage", "Zephyr-2 · Thermal Anomaly Mean-Reversion"]);
});

test("cycle complet : prévisions → signaux → ouvertures aux deux échelles → règlement par la résolution CLOB ; publication pour l'onglet", async () => {
  const groups = detectWeatherMarkets({ events: [{ title: "Highest temperature in London on December 4?", markets: LONDON.map(([l, p], i) => gm("London", l, i, p)) }], now: NOW });
  const det = { utc_offset_seconds: 0, daily: { time: ["2026-12-02", "2026-12-03", "2026-12-04"], temperature_2m_max_ecmwf_ifs025: [9, 9, 12], temperature_2m_max_gfs_seamless: [9, 9, 11.5], temperature_2m_max_icon_seamless: [9, 9, 11.2] } };
  const forecasts = { raw: { london: { ens: ensJson("2026-12-04"), det } }, clim: {} };
  const books = {};
  for (const b of groups[0].bins) { books[b.yesToken] = book(Math.round((b.price + 0.01) * 100) / 100, 900, { bid: b.price - 0.01 }); books[b.noToken] = book(Math.round((1 - b.price + 0.01) * 100) / 100, 900, { bid: 1 - b.price - 0.01 }); }
  const stub = () => ({ trades: 200, profitFactor: 1.6, winRate: 0.6, psr: 0.9, maxDrawdown: 0.05, stressSurvivalRate: 1, byScenario: {} });
  const prev = admitZephyr(null, { now: NOW, bench: stub, protocol: () => ({ pass: true, why: [], oosPooled: { profitFactor: 1.5, trades: 900 }, maxDrawdown: 0.05, survival: 1, sets: {} }) });
  prev.cache.cal = { london: { n: 12, bias: 0, z2: 1 } };                                  // station rodée
  const deps = { fetchBook: async (t) => books[t], fetchResolution: async () => ({ resolved: true, winner: { token: groups[0].bins[3].yesToken } }) };   // 11 °C
  const z = await runZephyrCycle(prev, { groups, forecasts, deps, now: NOW });
  assert.ok(z.pub.signals.length >= 1, "au moins un signal");
  const e1 = z.state.entries.find((e) => e.id === "zephyr-1");
  assert.ok(e1.books.paper.positions.length >= 1 && e1.books.micro.positions.length >= 1);
  assert.ok(e1.books.micro.positions.every((p) => p.cost <= 15 + 1e-9));                 // tickets micro ≤ 1,5 % de 1 000 $
  assert.ok(e1.books.paper.positions.every((p) => p.cost <= 90 + 1e-9));                 // ≤ 10 % du meilleur niveau (900 $)
  assert.ok(z.pub.signals.every((s) => s.micro.usd == null || s.micro.usd <= 15));
  assert.equal(z.pub.markets[0].dist.n, 122); assert.equal(z.pub.league.length, 2);
  // télémétrie cumulée des filtres d'entrée, pour les stratégies live seulement, publiée avec l'échantillon vers 30 trades
  const T1 = e1.telemetry;
  assert.equal(T1.cycles, 1); assert.deepEqual(Object.keys(T1.rejects), [...ZEPHYR_REJECTS]);
  assert.ok(T1.rejects.edge_insuffisant > 0); assert.deepEqual(T1.last, T1.rejects);
  const p1 = z.pub.league.find((l) => l.id === "zephyr-1").telemetry;
  assert.deepEqual(p1.sample, { trades: 0, target: 30 }); assert.equal(p1.rejects.edge_insuffisant, T1.rejects.edge_insuffisant);
  // calibration : la prévision J−1 est gardée pour être comparée à l'observation du lendemain
  assert.ok(z.state.cache.fc["london|2026-12-04"]);
  // lendemain + 6 h : règlement par la résolution CLOB
  const z2 = await runZephyrCycle(z.state, { groups: [], forecasts: null, deps, now: Date.UTC(2026, 11, 5, 19) });
  const e2 = z2.state.entries.find((e) => e.id === "zephyr-1");
  assert.equal(e2.books.paper.positions.length, 0); assert.ok(e2.books.paper.trades.length >= 1);
  assert.equal(e2.telemetry.cycles, 2); assert.equal(e2.telemetry.since, T1.since);                        // cumul, pas de remise à zéro
  assert.ok(e2.telemetry.rejects.edge_insuffisant >= T1.rejects.edge_insuffisant);
  assert.equal(z2.pub.league.find((l) => l.id === "zephyr-1").telemetry.sample.trades, e2.books.paper.trades.length);
  // stratégie éliminée : compteurs figés (aucun cycle ajouté)
  const out = structuredClone(z2.state); out.entries.forEach((e) => { e.division = "OUT"; });
  const z4 = await runZephyrCycle(out, { groups, forecasts, deps, now: Date.UTC(2026, 11, 5, 20) });
  assert.equal(z4.state.entries.find((e) => e.id === "zephyr-1").telemetry.cycles, 2);
  assert.ok(e2.books.paper.trades.every((t) => t.by === "clob" && (t.payout === 0 || t.payout === 1)));
  // sans réseau : jamais d'exception
  const z3 = await runZephyrCycle(prev, { groups, forecasts: null, noNet: true, now: NOW });   // prev : ligue déjà admise (le labo complet prend ~20 s)
  assert.equal(z3.pub.signals.length, 0);
  assert.ok(FILES.zephyr === "zephyr.json" && PUBLIC_PAPER_FILES.includes("zephyr.json") && !PUBLIC_PAPER_FILES.includes(FILES.zephyrState));
  assert.ok(emptyZephyr().entries.length === 0 && ZEPHYR_CFG.z1.minEdge === 0.12 && ZEPHYR_CFG.z2.zMin === 2.2 && ZEPHYR_CFG.z1.kellyFrac === 0.25);
});

/* ---------------- 7. onglet Zephyr ---------------- */

function loadCore() {
  const ctx = { globalThis: {} };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../../public/zephyr_core.js", import.meta.url), "utf8") + "\nglobalThis.ZephyrCore = ZephyrCore;", ctx);
  return ctx.globalThis.ZephyrCore;
}
test("onglet Zephyr : repli gracieux, sélecteur 1 000 $ Réel / 10 000 $ Paper, enregistré et publié", () => {
  const C = loadCore();
  for (const d of [null, undefined, {}, "x", { markets: "?" }]) { const m = C.model(d); assert.equal(m.empty, true); assert.deepEqual([m.markets.length, m.signals.length, m.league.length], [0, 0, 0]); }
  const data = { at: "2026-12-03T12:00:00Z", markets: [{ key: "london|2026-12-04", city: "london", cityName: "London", name: "London City Airport", icao: "EGLC", date: "2026-12-04", unit: "C", tradable: true, leadDays: 1.1,
    consensus: 11.75, dist: { mu: 10.87, sigma: 1.12, n: 122, models: { ecmwf: { n: 51, mu: 11.16 } } }, normal: { mu: 8.6, sigma: 3.1 }, anomaly: { zMkt: 0.6, zEns: 0.7 },
    bins: [{ label: "10°C", ask: 0.41, pMeteo: 0.25, edge: -0.16, depthUsd: 549 }] }],
    signals: [{ strategy: "zephyr-1", city: "london", cityName: "London", date: "2026-12-04", label: "10°C", side: "No", p: 0.75, ask: 0.61, edge: 0.139, depthUsd: 549, paper: { usd: 54.9, capBy: "impact" }, micro: { usd: 15, capBy: "ticket" } }],
    league: [{ id: "zephyr-1", name: "Zephyr-1 · Ensemble Forecast Arbitrage", division: "D2", paper: { equity: 10000, trades: 0 }, micro: { equity: 1000, trades: 0 }, positions: [] }] };
  const real = C.model(data, "real"), paper = C.model(data, "paper");
  assert.equal(real.signals[0].ticket, "15,00 $"); assert.equal(paper.signals[0].ticket, "54,90 $");
  assert.equal(real.signals[0].bet, "NON « 10°C »"); assert.equal(real.signals[0].edge, "+13,9 pts"); assert.equal(real.signals[0].where, "London · ven. 04/12");
  assert.equal(real.markets[0].ensemble, "10,9 °C"); assert.equal(real.markets[0].consensus, "11,8 °C"); assert.equal(real.markets[0].bins[0].edgeTone, "down");
  assert.equal(real.league[0].division, "D2 · live"); assert.equal(real.scaleLabel, "1 000 $ Réel"); assert.equal(paper.scaleLabel, "10 000 $ Paper");
  assert.equal(real.league[0].telemetry, null);                                                                // pas encore de télémétrie : rien d'affiché
  const tl = C.model({ ...data, league: [{ ...data.league[0], telemetry: { since: "2026-12-11T20:00:00Z", cycles: 3, rejects: { edge_insuffisant: 1200, spread_trop_large: 0, profondeur_L2: 45, hors_univers: 12, autre: 0 },
    last: { edge_insuffisant: 20 }, sample: { trades: 12, target: 30 } } }, { ...data.league[0], id: "z-out", division: "OUT", telemetry: { rejects: {} } }] }, "paper").league;
  const T = tl[0].telemetry;
  assert.equal(T.total, "1 257".replace(" ", "\u202f")); assert.equal(T.cycles, 3); assert.equal(T.since, "ven. 11/12");
  assert.deepEqual([...T.rows.map((r) => r.key)], ["edge_insuffisant", "spread_trop_large", "profondeur_L2", "hors_univers"]);   // « autres » masqué à 0
  assert.equal(T.rows[0].share, "95 %"); assert.equal(T.rows[0].last, 20);
  assert.deepEqual([T.progress.n, T.progress.target, T.progress.label, T.progress.done], [12, 30, "12 / 30 trades live", false]); close(T.progress.pct, 0.4);
  assert.equal(tl[1].telemetry, null);                                                                         // hors D2 / D3 : rien
  assert.equal(C.telemetry(null), null); assert.equal(C.telemetry({}).progress.label, "0 / 30 trades live");
  const core = readFileSync(new URL("../../public/core.js", import.meta.url), "utf8"), idx = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8"), snap = readFileSync(new URL("../../scripts/snapshot.mjs", import.meta.url), "utf8");
  assert.match(core, /id: "zephyr"/); assert.match(idx, /zephyr_core\.js[\s\S]*zephyr\.js/); assert.match(snap, /"zephyr_core\.js", "zephyr\.js"/);
  assert.match(readFileSync(new URL("../../public/zephyr.js", import.meta.url), "utf8"), /App\.views\.zephyr/);
});
