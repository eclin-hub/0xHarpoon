// Project Zephyr · Brique 1 : collecteur et calibrateur météorologique (Polymarket « Highest temperature in … »).
// 100 % JS pur, fetch natif, aucune clé API, aucun appel LLM.
//
// 1. Détection des marchés : événements Gamma (tag weather) et catalogue relayé (pm_catalog.json) → un groupe par
//    (ville, date locale), ses tranches (« 9°C or below », « 10°C », « 48-49°F », « 60°F or higher », « ≤ 10°C »,
//    « ≥ 13°C »…), jetons Oui / Non, cote et meilleur ask Gamma. Une tranche [lo, hi] porte sur la lecture entière de la
//    station de résolution (Wunderground) : elle couvre l'intervalle continu [lo − 0,5 ; hi + 0,5[ dans l'unité du marché.
// 2. Stations : coordonnées des stations de résolution (aéroports), unité native (°F pour les villes US).
// 3. Consensus multi-modèles Open-Meteo (gratuit, sans clé) :
//    - ensemble-api.open-meteo.com : membres horaires ECMWF IFS 0,25° (51), NCEP GEFS 0,25° (31), DWD ICON EPS (40) ;
//      T max de chaque membre sur la journée LOCALE du marché (timezone=auto) ;
//    - api.open-meteo.com/v1/forecast : T max déterministe ECMWF / GFS / ICON (affichage, secours) ;
//    - archive-api.open-meteo.com : 10 ans de T max quotidienne → normale saisonnière (± 7 jours) de la station.
//    Distribution : mélange de gaussiennes centrées sur chaque membre, poids par modèle (ECMWF 0,45, ICON 0,30,
//    GFS 0,25, renormalisés sur les modèles présents), noyau σk = √(0,7² + (0,35 × échéance en jours)²) °C qui couvre
//    l'écart maille / station et la sous-dispersion connue des ensembles. P(tranche) exacte par la loi normale.
// 4. Carnets CLOB : profondeur à l'ask, plancher de liquidité 150 $ (catégorie weather seulement), ordre ≤ 10 % du
//    notionnel disponible au meilleur prix (zéro impact de marché).
import { fetchJson } from "../util.mjs";
import { Phi } from "./cross_venue.mjs";

const DAY = 86400e3;
export const WEATHER_CFG = Object.freeze({
  minDepthUsd: 150,            // plancher de liquidité CLOB de la catégorie weather (les autres catégories gardent le leur)
  depthBand: 0.1,              // profondeur comptée jusqu'à 10 points au-dessus du meilleur ask
  maxShareOfBest: 0.1,         // ordre ≤ 10 % du notionnel au meilleur prix
  modelWeights: { ecmwf: 0.45, icon: 0.3, gfs: 0.25 },
  kernel: { base: 0.7, perDay: 0.35 },   // °C
  minHours: 6,                 // heures valides exigées pour la T max d'un membre
  maxLeadDays: 4,
  sameDayCutoffHour: 14,       // marché du jour : plus de lecture après 14 h locales (le maximum est souvent atteint)
  climWindow: 7, climYears: 10,
  ensembleModels: ["ecmwf_ifs025", "gfs025", "icon_seamless"],
  forecastModels: ["ecmwf_ifs025", "gfs_seamless", "icon_seamless"],
});

/* ---------------- stations de résolution ---------------- */
// Polymarket résout sur la lecture Wunderground de la station indiquée dans les règles du marché (aéroport principal).
export const STATIONS = Object.freeze({
  london: { city: "London", station: "London City Airport", icao: "EGLC", lat: 51.5053, lon: 0.0553, unit: "C" },
  nyc: { city: "New York City", station: "LaGuardia Airport", icao: "KLGA", lat: 40.7769, lon: -73.874, unit: "F" },
  paris: { city: "Paris", station: "Paris-Charles de Gaulle", icao: "LFPG", lat: 49.0097, lon: 2.5479, unit: "C" },
  seoul: { city: "Seoul", station: "Incheon International Airport", icao: "RKSI", lat: 37.4602, lon: 126.4407, unit: "C" },
  chicago: { city: "Chicago", station: "Chicago O'Hare", icao: "KORD", lat: 41.9742, lon: -87.9073, unit: "F" },
  miami: { city: "Miami", station: "Miami International Airport", icao: "KMIA", lat: 25.7959, lon: -80.287, unit: "F" },
  dallas: { city: "Dallas", station: "Dallas Love Field", icao: "KDAL", lat: 32.8471, lon: -96.8518, unit: "F" },
  atlanta: { city: "Atlanta", station: "Hartsfield-Jackson Atlanta", icao: "KATL", lat: 33.6407, lon: -84.4277, unit: "F" },
  seattle: { city: "Seattle", station: "Seattle-Tacoma", icao: "KSEA", lat: 47.4502, lon: -122.3088, unit: "F" },
  la: { city: "Los Angeles", station: "Los Angeles International", icao: "KLAX", lat: 33.9416, lon: -118.4085, unit: "F" },
  toronto: { city: "Toronto", station: "Toronto Pearson", icao: "CYYZ", lat: 43.6777, lon: -79.6248, unit: "C" },
  buenosaires: { city: "Buenos Aires", station: "Ministro Pistarini (Ezeiza)", icao: "SAEZ", lat: -34.8222, lon: -58.5358, unit: "C" },
  saopaulo: { city: "Sao Paulo", station: "Guarulhos", icao: "SBGR", lat: -23.4356, lon: -46.4731, unit: "C" },
  ankara: { city: "Ankara", station: "Esenboğa", icao: "LTAC", lat: 40.1281, lon: 32.9951, unit: "C" },
  wellington: { city: "Wellington", station: "Wellington International", icao: "NZWN", lat: -41.3272, lon: 174.8053, unit: "C" },
  tokyo: { city: "Tokyo", station: "Haneda", icao: "RJTT", lat: 35.5494, lon: 139.7798, unit: "C" },
  hongkong: { city: "Hong Kong", station: "Hong Kong International", icao: "VHHH", lat: 22.308, lon: 113.9185, unit: "C" },
  singapore: { city: "Singapore", station: "Changi", icao: "WSSS", lat: 1.3644, lon: 103.9915, unit: "C" },
  munich: { city: "Munich", station: "Munich Airport", icao: "EDDM", lat: 48.3537, lon: 11.775, unit: "C" },
  madrid: { city: "Madrid", station: "Adolfo Suárez Madrid-Barajas", icao: "LEMD", lat: 40.4983, lon: -3.5676, unit: "C" },
});
const CITY_ALIASES = [[/\bnew york( city)?\b|\bnyc\b/i, "nyc"], [/\blondon\b/i, "london"], [/\bparis\b/i, "paris"], [/\bseoul\b/i, "seoul"], [/\bchicago\b/i, "chicago"],
  [/\bmiami\b/i, "miami"], [/\bdallas\b/i, "dallas"], [/\batlanta\b/i, "atlanta"], [/\bseattle\b/i, "seattle"], [/\blos angeles\b|\bl\.a\.\b/i, "la"], [/\btoronto\b/i, "toronto"],
  [/\bbuenos aires\b/i, "buenosaires"], [/\bs[aã]o paulo\b/i, "saopaulo"], [/\bankara\b/i, "ankara"], [/\bwellington\b/i, "wellington"], [/\btokyo\b/i, "tokyo"],
  [/\bhong kong\b/i, "hongkong"], [/\bsingapore\b/i, "singapore"], [/\bmunich\b|\bmünchen\b/i, "munich"], [/\bmadrid\b/i, "madrid"]];
export const cityKey = (text) => CITY_ALIASES.find(([re]) => re.test(String(text || "")))?.[1] ?? null;

/* ---------------- unités ---------------- */
export const cToF = (c) => c * 1.8 + 32;
export const fToC = (f) => (f - 32) / 1.8;
export const toUnit = (c, unit) => (unit === "F" ? cToF(c) : c);
export const fromUnit = (x, unit) => (unit === "F" ? fToC(x) : x);

/* ---------------- parseur de questions et de tranches ---------------- */
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const pad = (n) => String(n).padStart(2, "0");
export const isWeatherQuestion = (q) => /\bhighest temperature\b|\bmax(imum)? temp(erature)?\b/i.test(String(q || ""));
// « on December 4 », « on December 4, 2026 », « Dec 4 » → « 2026-12-04 » (année : la plus proche de now, en avant)
export function weatherDate(text, now = Date.now()) {
  const s = String(text || "").toLowerCase();
  const m = s.match(new RegExp(`\\b(${MONTHS.map((x) => x + "|" + x.slice(0, 3)).join("|")})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?`));
  if (!m) return null;
  const mon = MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3))), day = +m[2];
  if (mon < 0 || !(day >= 1 && day <= 31)) return null;
  let y = m[3] ? +m[3] : new Date(now).getUTCFullYear();
  if (!m[3]) { const t = Date.UTC(y, mon, day); if (t < now - 30 * DAY) y++; else if (t > now + 330 * DAY) y--; }
  return `${y}-${pad(mon + 1)}-${pad(day)}`;
}
// tranche → { lo, hi, unit, label } (bornes entières incluses ; −∞ / +∞ pour les tranches extrêmes) ou null
export function parseBin(label, fallbackUnit = null) {
  const s0 = String(label || "").replace(/[–—−]/g, "-").replace(/\s+/g, " ").trim();
  const um = s0.match(/°\s*([CF])\b|\b(celsius|fahrenheit)\b/i);
  const unit = um ? ((um[1] || um[2])[0].toUpperCase()) : fallbackUnit;
  if (!unit) return null;
  const s = s0.replace(/°\s*[CF]\b/gi, "°");
  const N = "(-?\\d+(?:\\.\\d+)?)";
  let m;
  if ((m = s.match(new RegExp(`(?:≤|<=)\\s*${N}`))) || (m = s.match(new RegExp(`${N}\\s*°?\\s*or (?:below|lower|less|under)`, "i")))) return { lo: -Infinity, hi: Math.round(+m[1]), unit, label: s0 };
  if ((m = s.match(new RegExp(`(?:≥|>=)\\s*${N}`))) || (m = s.match(new RegExp(`${N}\\s*°?\\s*or (?:higher|above|more|over)`, "i")))) return { lo: Math.round(+m[1]), hi: Infinity, unit, label: s0 };
  if ((m = s.match(new RegExp(`\\b(?:below|under|less than)\\s*${N}`, "i")))) return { lo: -Infinity, hi: Math.round(+m[1]) - 1, unit, label: s0 };
  if ((m = s.match(new RegExp(`\\b(?:above|over|more than)\\s*${N}`, "i")))) return { lo: Math.round(+m[1]) + 1, hi: Infinity, unit, label: s0 };
  if ((m = s.match(new RegExp(`${N}\\s*°?\\s*(?:-|to|and)\\s*${N}`, "i")))) { const a = Math.round(+m[1]), b = Math.round(+m[2]); return a <= b ? { lo: a, hi: b, unit, label: s0 } : null; }
  if ((m = s.match(new RegExp(`${N}\\s*°`)))) { const a = Math.round(+m[1]); return { lo: a, hi: a, unit, label: s0 }; }
  return null;
}
// libellé de tranche tiré d'une question « Will the highest temperature in London be 10°C on December 4? »
export function binLabelFromQuestion(q) {
  const m = String(q || "").match(/\bbe\s+(.+?)\s+on\s+[a-z]+\.?\s+\d/i);
  return m ? m[1].replace(/^between\s+/i, "") : null;
}
const arr = (x) => { try { return Array.isArray(x) ? x : JSON.parse(x || "[]"); } catch { return []; } };
const numOr = (x, d = null) => { const n = Number(x); return Number.isFinite(n) ? n : d; };

// marché Gamma (ou ligne du catalogue relayé) → tranche complète, ou null
export function weatherBinOf(m, { title = null, now = Date.now() } = {}) {
  const q = String(m?.question ?? m?.q ?? ""), text = `${title || ""} ${q}`;
  if (!isWeatherQuestion(text)) return null;
  const city = cityKey(text), date = weatherDate(q, now) ?? weatherDate(title, now);
  if (!city || !date) return null;
  const st = STATIONS[city];
  const bin = parseBin(m.groupItemTitle, null) ?? parseBin(binLabelFromQuestion(q), st.unit) ?? parseBin(m.groupItemTitle, st.unit);
  if (!bin) return null;
  let yesToken = null, noToken = null, price = null;
  if (Array.isArray(m.outcomes) && m.outcomes[0] && typeof m.outcomes[0] === "object") {   // ligne de pm_catalog.json
    const y = m.outcomes.find((o) => /^yes$/i.test(o.name)), n = m.outcomes.find((o) => /^no$/i.test(o.name));
    yesToken = y?.token ?? null; noToken = n?.token ?? null; price = y?.price ?? null;
  } else {
    const names = arr(m.outcomes), toks = arr(m.clobTokenIds), px = arr(m.outcomePrices);
    const iy = names.findIndex((x) => /^yes$/i.test(x)), ino = names.findIndex((x) => /^no$/i.test(x));
    yesToken = toks[iy >= 0 ? iy : 0] ?? null; noToken = toks[ino >= 0 ? ino : 1] ?? null; price = numOr(px[iy >= 0 ? iy : 0]);
  }
  const cid = m.conditionId ?? m.cid ?? null;
  if (!cid) return null;
  return { cid, q: q.slice(0, 160), city, date, ...bin, yesToken: yesToken ? String(yesToken) : null, noToken: noToken ? String(noToken) : null,
    price, bestAsk: numOr(m.bestAsk), bestBid: numOr(m.bestBid), liq: numOr(m.liquidityNum ?? m.liquidity ?? m.liq, 0), end: m.endDate ?? m.end ?? null, slug: m.slug ?? null };
}

// événements Gamma + catalogue relayé → groupes { key, city, date, unit, station, bins (triées), slug }
export function detectWeatherMarkets({ events = [], catalog = null, now = Date.now() } = {}) {
  const groups = new Map(), seen = new Set();
  const add = (b, slug) => {
    if (!b || seen.has(b.cid)) return; seen.add(b.cid);
    const key = `${b.city}|${b.date}`;
    if (!groups.has(key)) { const { city: cityName, ...st } = STATIONS[b.city]; groups.set(key, { key, city: b.city, cityName, date: b.date, ...st, unit: b.unit, unitStation: st.unit, slug: slug ?? b.slug ?? null, bins: [] }); }
    const g = groups.get(key);
    if (b.unit !== g.unit) return;   // tranches d'unités mélangées : on garde l'unité de la première
    g.bins.push(b);
  };
  for (const ev of Array.isArray(events) ? events : []) {
    if (ev?.closed || !isWeatherQuestion(ev?.title) && !(ev?.markets || []).some((m) => isWeatherQuestion(m.question))) continue;
    for (const m of ev.markets || []) if (!m.closed && m.active !== false) add(weatherBinOf(m, { title: ev.title, now }), ev.slug);
  }
  for (const m of catalog?.markets || []) add(weatherBinOf(m, { now }), m.slug);
  const out = [...groups.values()].map((g) => ({ ...g, bins: g.bins.sort((a, b) => loOf(a) - loOf(b) || hiOf(a) - hiOf(b)) }));
  return out.filter((g) => g.bins.length >= 2).sort((a, b) => a.date.localeCompare(b.date) || a.city.localeCompare(b.city));
}

/* ---------------- Open-Meteo ---------------- */
const q = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
export const ensembleUrl = (st, days = 5, cfg = WEATHER_CFG) => `https://ensemble-api.open-meteo.com/v1/ensemble?${q({ latitude: st.lat, longitude: st.lon, hourly: "temperature_2m", models: cfg.ensembleModels.join(","), timezone: "auto", forecast_days: days })}`;
export const forecastUrl = (st, days = 5, cfg = WEATHER_CFG) => `https://api.open-meteo.com/v1/forecast?${q({ latitude: st.lat, longitude: st.lon, daily: "temperature_2m_max", models: cfg.forecastModels.join(","), timezone: "auto", forecast_days: days, past_days: 2 })}`;
export const archiveUrl = (st, from, to) => `https://archive-api.open-meteo.com/v1/archive?${q({ latitude: st.lat, longitude: st.lon, daily: "temperature_2m_max", start_date: from, end_date: to, timezone: "auto" })}`;
export const modelOf = (key) => (/ecmwf/i.test(key) ? "ecmwf" : /gfs|gefs|ncep/i.test(key) ? "gfs" : /icon|dwd/i.test(key) ? "icon" : null);

// réponse ensemble → { members: [{ model, tmax }] (°C) , tz, offsetS } pour la date locale demandée
export function parseEnsemble(json, date, cfg = WEATHER_CFG) {
  const h = json?.hourly, t = h?.time;
  if (!Array.isArray(t)) return { members: [], tz: json?.timezone ?? null, offsetS: json?.utc_offset_seconds ?? 0 };
  const idx = t.map((x, i) => (String(x).startsWith(date) ? i : -1)).filter((i) => i >= 0);
  const single = cfg.ensembleModels.length === 1 ? modelOf(cfg.ensembleModels[0]) : null;
  const members = [];
  for (const [k, v] of Object.entries(h)) {
    if (k === "time" || !/^temperature_2m/.test(k) || !Array.isArray(v)) continue;
    const model = modelOf(k) ?? single;
    if (!model) continue;
    const vals = idx.map((i) => v[i]).filter((x) => typeof x === "number" && Number.isFinite(x));
    if (vals.length < cfg.minHours) continue;
    members.push({ model, tmax: Math.max(...vals) });
  }
  return { members, tz: json.timezone ?? null, offsetS: json.utc_offset_seconds ?? 0 };
}
// réponse forecast → { ecmwf, gfs, icon } (°C) pour la date locale, et la T max de la veille (observation approchée)
export function parseForecast(json, date) {
  const d = json?.daily, t = d?.time, i = Array.isArray(t) ? t.indexOf(date) : -1, out = {};
  if (i < 0) return out;
  for (const [k, v] of Object.entries(d)) { const m = modelOf(k); if (m && typeof v?.[i] === "number") out[m] = v[i]; }
  return out;
}

const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
export const kernelSigma = (leadDays, cfg = WEATHER_CFG) => Math.sqrt(cfg.kernel.base ** 2 + (cfg.kernel.perDay * Math.max(0, leadDays)) ** 2);
// membres → distribution empirique pondérée { mu, sigma (°C, noyau compris), spread, n, kernel, models: { m: { n, mu } }, comps }
export function ensembleDistribution(members, { leadDays = 1, cfg = WEATHER_CFG } = {}) {
  const ok = (members || []).filter((x) => Number.isFinite(x?.tmax) && cfg.modelWeights[x.model] != null);
  if (!ok.length) return null;
  const by = {};
  for (const x of ok) (by[x.model] ??= []).push(x.tmax);
  const wTot = Object.keys(by).reduce((a, m) => a + cfg.modelWeights[m], 0);
  const comps = [];
  for (const [m, xs] of Object.entries(by)) for (const x of xs) comps.push([x, cfg.modelWeights[m] / wTot / xs.length]);
  const mu = comps.reduce((a, [x, w]) => a + w * x, 0), varM = comps.reduce((a, [x, w]) => a + w * (x - mu) ** 2, 0), k = kernelSigma(leadDays, cfg);
  return { mu: r2(mu), sigma: r2(Math.sqrt(varM + k * k)), spread: r2(Math.sqrt(varM)), n: comps.length, kernel: r2(k), leadDays: r2(leadDays), comps,
    models: Object.fromEntries(Object.entries(by).map(([m, xs]) => [m, { n: xs.length, mu: r2(xs.reduce((a, b) => a + b, 0) / xs.length) }])) };
}
// Calibration du biais par station : erreur (observé − moyenne de l'ensemble à J−1, °C) lissée exponentiellement, et
// appliquée rétrécie (n / (n + 3)) : un biais systématique des modèles ou de la maille est corrigé en quelques jours.
export const CALIB = Object.freeze({ alpha: 0.12, shrink: 3, cap: 4 });
// Dispersion : moyenne mobile de z² = ((observé − biais − moyenne) / σ)² ; au-delà de 1, la distribution est élargie
// d'un facteur √z² (borné à 2), rétréci de la même façon : un ensemble trop sûr de lui est corrigé.
export function calibrate(cal, city, err, sigma = null, c = CALIB) {
  if (!Number.isFinite(err)) return cal;
  const x = cal[city] ?? { n: 0, bias: 0, z2: 1 }, e = Math.max(-c.cap, Math.min(c.cap, err));
  const z2 = sigma > 0 ? Math.min(9, ((e - (x.n ? x.bias : 0)) / sigma) ** 2) : null;
  cal[city] = { n: x.n + 1, bias: r2(x.n ? (1 - c.alpha) * x.bias + c.alpha * e : e), z2: r2(z2 == null ? x.z2 ?? 1 : (1 - c.alpha) * (x.z2 ?? 1) + c.alpha * z2) };
  return cal;
}
export const biasShift = (x, c = CALIB) => (x?.n ? x.bias * (x.n / (x.n + c.shrink)) : 0);
export const spreadInflation = (x, c = CALIB) => (x?.n && x.z2 > 1 ? 1 + (Math.min(2, Math.sqrt(x.z2)) - 1) * (x.n / (x.n + c.shrink)) : 1);
export function shiftDist(dist, delta, inflate = 1) {
  if (!dist || (!delta && inflate === 1)) return dist;
  const mu = dist.mu;
  return { ...dist, mu: r2(mu + delta), sigma: r2(dist.sigma * inflate), kernel: dist.kernel * inflate, comps: dist.comps.map(([x, w]) => [mu + (x - mu) * inflate + delta, w]), bias: r2(delta), inflate: r2(inflate) };
}
export const calibrated = (dist, cal) => shiftDist(dist, biasShift(cal), spreadInflation(cal));
// P(lecture entière de la station ∈ [lo, hi]) dans l'unité du marché
// bornes d'une tranche relue depuis un JSON (±Infinity y devient null)
export const loOf = (b) => (b?.lo == null || b.lo === -Infinity ? -Infinity : b.lo);
export const hiOf = (b) => (b?.hi == null || b.hi === Infinity ? Infinity : b.hi);
export const inBin = (reading, b) => reading >= loOf(b) && reading <= hiOf(b);
export function binProbability(dist, bin) {
  if (!dist?.comps?.length || !bin) return null;
  const unit = bin.unit, f = unit === "F" ? 1.8 : 1, kU = (dist.kernel ?? 0.7) * f;
  const a = loOf(bin) === -Infinity ? -Infinity : bin.lo - 0.5, b = hiOf(bin) === Infinity ? Infinity : bin.hi + 0.5;
  let p = 0;
  for (const [xC, w] of dist.comps) {
    const x = toUnit(xC, unit);
    p += w * ((b === Infinity ? 1 : Phi((b - x) / kU)) - (a === -Infinity ? 0 : Phi((a - x) / kU)));
  }
  return Math.min(1, Math.max(0, p));
}
// distribution de secours (sans ensemble) : gaussienne autour du consensus déterministe
export function deterministicDistribution(det, { leadDays = 1, cfg = WEATHER_CFG } = {}) {
  const members = Object.entries(det || {}).filter(([m, v]) => cfg.modelWeights[m] != null && Number.isFinite(v)).map(([model, tmax]) => ({ model, tmax }));
  if (!members.length) return null;
  const d = ensembleDistribution(members, { leadDays, cfg: { ...cfg, kernel: { base: 1.2, perDay: 0.45 } } });
  return d && { ...d, deterministic: true };
}

/* ---------------- climatologie de la station ---------------- */
const doyOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / DAY); };
// archive → normales par jour de l'année [[mu, sd, n] × 366] sur une fenêtre ± window jours
export function climatologyFromArchive(json, { window = WEATHER_CFG.climWindow } = {}) {
  const t = json?.daily?.time, v = json?.daily?.temperature_2m_max;
  if (!Array.isArray(t) || !Array.isArray(v)) return null;
  const byDoy = Array.from({ length: 366 }, () => []);
  t.forEach((d, i) => { if (typeof v[i] === "number") byDoy[Math.min(365, doyOf(d))].push(v[i]); });
  const doy = [];
  for (let k = 0; k < 366; k++) {
    const xs = [];
    for (let j = -window; j <= window; j++) xs.push(...byDoy[(k + j + 366) % 366]);
    if (xs.length < 20) { doy.push(null); continue; }
    const mu = xs.reduce((a, b) => a + b, 0) / xs.length, sd = Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / (xs.length - 1));
    doy.push([r2(mu), r2(sd), xs.length]);
  }
  return { doy, days: t.length, from: t[0], to: t.at(-1) };
}
export const normalFor = (clim, date) => { const x = clim?.doy?.[Math.min(365, doyOf(date))]; return x ? { mu: x[0], sigma: x[1], n: x[2] } : null; };

/* ---------------- carnets CLOB ---------------- */
// carnet normalisé (pm.normalizePmBook : asks croissants [[prix, parts]]) → profondeur côté achat
export function bookDepth(book, cfg = WEATHER_CFG) {
  const asks = (book?.asks || []).filter(([p, s]) => p > 0 && p < 1 && s > 0).sort((a, b) => a[0] - b[0]);
  if (!asks.length) return null;
  const best = asks[0][0], bestLevelUsd = asks.filter(([p]) => Math.abs(p - best) < 1e-9).reduce((a, [p, s]) => a + p * s, 0);
  const depthUsd = asks.filter(([p]) => p <= best + cfg.depthBand + 1e-9).reduce((a, [p, s]) => a + p * s, 0);
  const bid = (book?.bids || []).length ? Math.max(...book.bids.map(([p]) => p)) : null;
  return { bestAsk: best, bestBid: bid, spread: bid != null ? r4(best - bid) : null, bestLevelUsd: r2(bestLevelUsd), depthUsd: r2(depthUsd), minSize: book?.minSize ?? null };
}
// plancher 150 $ (catégorie weather seulement) et plafond anti-impact : 10 % du notionnel au meilleur prix
export const weatherLiquidityOk = (depth, cfg = WEATHER_CFG) => !!depth && depth.depthUsd >= cfg.minDepthUsd;
export const maxOrderUsd = (depth, cfg = WEATHER_CFG) => (depth ? depth.bestLevelUsd * cfg.maxShareOfBest : 0);

/* ---------------- heure locale ---------------- */
// échéance en jours entre now et le milieu de la journée locale du marché (15 h locales, heure typique du maximum)
export function leadDaysOf(date, offsetS = 0, now = Date.now()) {
  const [y, m, d] = date.split("-").map(Number);
  return (Date.UTC(y, m - 1, d, 15) - offsetS * 1000 - now) / DAY;
}
export function localHour(offsetS, now = Date.now()) { return new Date(now + offsetS * 1000).getUTCHours(); }
export function localDate(offsetS, now = Date.now()) { return new Date(now + offsetS * 1000).toISOString().slice(0, 10); }
// marché encore lisible ? (date à venir, ou le jour même avant 14 h locales ; au plus maxLeadDays)
export function tradableDate(date, offsetS, now = Date.now(), cfg = WEATHER_CFG) {
  const today = localDate(offsetS, now);
  if (date < today) return false;
  if (date === today && localHour(offsetS, now) >= cfg.sameDayCutoffHour) return false;
  return leadDaysOf(date, offsetS, now) <= cfg.maxLeadDays;
}

/* ---------------- collecte réseau (jamais d'exception) ---------------- */
// Gamma (lu par le runner GitHub Actions : Polymarket est bloqué depuis la France) : tags « weather » puis « temperature »,
// dédoublonnés ; les événements non météo sont écartés par detectWeatherMarkets
export const WEATHER_TAGS = Object.freeze(["weather", "temperature"]);
export const GAMMA_WEATHER = (limit = 100, offset = 0, tag = "weather") => `https://gamma-api.polymarket.com/events?${q({ tag_slug: tag, active: "true", closed: "false", limit, offset })}`;
export async function fetchWeatherEvents({ getJson = (u) => fetchJson(u, {}, 2), pages = 2, tags = WEATHER_TAGS } = {}) {
  const out = [], errors = [], seen = new Set();
  for (const tag of tags) for (let k = 0; k < pages; k++) {
    try {
      const r = await getJson(GAMMA_WEATHER(100, k * 100, tag)), ev = Array.isArray(r) ? r : r?.events ?? r?.data ?? [];
      for (const e of ev) { const id = e?.id ?? e?.slug; if (id != null && seen.has(id)) continue; seen.add(id); out.push(e); }
      if (ev.length < 100) break;
    } catch (e) { errors.push(`gamma ${tag} : ${String(e.message || e).slice(0, 100)}`); break; }
  }
  return { events: out, errors };
}
// prévisions des stations des groupes : ensemble + déterministe, normales (archive gardée 30 jours dans cache.clim)
export async function collectForecasts(groups, { getJson = (u) => fetchJson(u, {}, 2), cache = {}, now = Date.now(), cfg = WEATHER_CFG } = {}) {
  const cities = [...new Set(groups.map((g) => g.city))], out = {}, errors = [];
  const clim = { ...(cache.clim || {}) };
  for (const c of cities) {
    const st = STATIONS[c], r = { ens: null, det: null };
    try { r.ens = await getJson(ensembleUrl(st, cfg.maxLeadDays + 2, cfg)); } catch (e) { errors.push(`open-meteo ensemble ${c} : ${String(e.message || e).slice(0, 80)}`); }
    try { r.det = await getJson(forecastUrl(st, cfg.maxLeadDays + 2, cfg)); } catch (e) { errors.push(`open-meteo forecast ${c} : ${String(e.message || e).slice(0, 80)}`); }
    if (!clim[c] || now - Date.parse(clim[c].at || 0) > 30 * DAY) {
      const to = new Date(now - 6 * DAY).toISOString().slice(0, 10), from = `${new Date(now).getUTCFullYear() - cfg.climYears}-01-01`;
      try { const cl = climatologyFromArchive(await getJson(archiveUrl(st, from, to))); if (cl) clim[c] = { at: new Date(now).toISOString(), ...cl }; }
      catch (e) { errors.push(`open-meteo archive ${c} : ${String(e.message || e).slice(0, 80)}`); }
    }
    out[c] = r;
  }
  return { raw: out, clim, errors };
}

// groupe + réponses Open-Meteo → prévision complète du groupe et probabilité de chaque tranche
export function forecastGroup(g, raw, clim, { now = Date.now(), cfg = WEATHER_CFG, cal = null } = {}) {
  const offsetS = raw?.ens?.utc_offset_seconds ?? raw?.det?.utc_offset_seconds ?? 0, leadDays = leadDaysOf(g.date, offsetS, now);
  const ens = raw?.ens ? parseEnsemble(raw.ens, g.date, cfg) : { members: [] };
  const det = raw?.det ? parseForecast(raw.det, g.date) : {};
  const raw0 = ensembleDistribution(ens.members, { leadDays, cfg }) ?? deterministicDistribution(det, { leadDays, cfg });
  const dist = calibrated(raw0, cal);
  const normal = normalFor(clim, g.date);
  const consensus = det.ecmwf != null && det.gfs != null ? (det.ecmwf + det.gfs) / 2 : det.ecmwf ?? det.gfs ?? det.icon ?? null;
  const bins = g.bins.map((b) => ({ ...b, pMeteo: dist ? r4(binProbability(dist, b)) : null }));
  return { ...g, calN: cal?.n ?? 0, offsetS, tz: raw?.ens?.timezone ?? raw?.det?.timezone ?? null, leadDays: r2(leadDays), tradable: tradableDate(g.date, offsetS, now, cfg),
    dist: dist ? { mu: dist.mu, rawMu: raw0.mu, rawSigma: raw0.sigma, bias: dist.bias ?? 0, inflate: dist.inflate ?? 1, sigma: dist.sigma, spread: dist.spread, n: dist.n, kernel: dist.kernel, models: dist.models, deterministic: !!dist.deterministic } : null, comps: dist?.comps ?? null,
    det: Object.fromEntries(Object.entries(det).map(([k, v]) => [k, r2(v)])), consensus: r2(consensus), normal, bins };
}
