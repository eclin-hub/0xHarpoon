// Catalyseurs datés pour la frise narrative du Cockpit (05/12/2026) : historique glissant de 30 jours, gardé dans la branche
// state (data/catalysts.json) par server.mjs. Trois calques :
//   news   « News & Rumeurs »  : dépêches et publications à fort impact (tech / IA, géopolitique, macro, crypto)
//   whales « Baleines & Flux » : mouvements des baleines suivies d'au moins 1 M$
//   macro  « Macro & CFTC »    : publications du calendrier à fort impact, communiqués de la Fed, relevés hebdomadaires CFTC
// Chaque catalyseur est indexé sur les six actifs de la frise par mots-clés (ex. Nvidia / OpenAI / Anthropic → NVDA et S&P 500 ;
// Fed / CPI → S&P 500, Or, BTC ; OPEP / conflit → Pétrole, Or). Pur, sans réseau : testé dans test/catalysts.test.mjs.

import { bitemporal } from "./bitemporal.mjs";

export const FRISE_ASSETS = Object.freeze({
  BTC: { coin: "BTC", label: "Bitcoin" }, ETH: { coin: "ETH", label: "Ether" }, GOLD: { coin: "xyz:GOLD", label: "Or" },
  OIL: { coin: "xyz:CL", label: "Pétrole (WTI)" }, SPX: { coin: "xyz:SP500", label: "S&P 500" }, NVDA: { coin: "xyz:NVDA", label: "Nvidia" },
});
export const CAT_CFG = Object.freeze({ keepDays: 30, newsPerDay: 30, onchainPerDay: 12, whaleMin: 1e6, max: 2500 });
const DAY = 86400e3;

// mots-clés → actifs touchés (français et anglais) ; l'ordre n'a pas d'importance, les ensembles s'additionnent
const KEYS = [
  [/\b(nvidia|nvda|openai|anthropic|chatgpt|claude|gemini|deepmind|intelligence artificielle|\bia\b|\bai\b|gpu|puces?|chips?|semi-?conduct\w*|tsmc|data ?cent\w*|blackwell)\b/i, ["NVDA", "SPX"], "Tech / IA"],
  [/\b(fed|fomc|powell|réserve fédérale|federal reserve|taux directeur|rate (cut|hike)|baisse des taux|hausse des taux|cpi|ipc|inflation|pce|payrolls|nfp|emploi américain|jobs report|chômage|unemployment)\b/i, ["SPX", "GOLD", "BTC"], "Macro"],
  [/\b(opep|opec|p[ée]trole|crude|brent|wti|baril|barrel|ormuz|hormuz|raffinerie)\b/i, ["OIL"], "Énergie"],
  [/\b(guerre|war|missile|frappe|strike|drone|invasion|offensive|cessez-le-feu|ceasefire|conflit|conflict|iran|isra[eë]l|gaza|ukraine|russie|russia|taïwan|taiwan|sanctions?|nucléaire|nuclear)\b/i, ["OIL", "GOLD"], "Géopolitique"],
  [/\b(bitcoin|btc|crypto\w*|stablecoins?|etf bitcoin|bitcoin etf|binance|coinbase|hyperliquid|liquidat\w+)\b/i, ["BTC", "ETH"], "Crypto"],
  [/\b(ethereum|ether\b|eth\b)\b/i, ["ETH"], "Crypto"],
  [/\b(or\b(?= (?:atteint|recule|grimpe|bondit|chute|record))|gold|lingots?|métaux précieux)\b/i, ["GOLD"], "Métaux"],
  [/\b(s&p ?500|wall street|nasdaq|dow jones|bourse de new york|stocks?|actions américaines)\b/i, ["SPX"], "Actions"],
  [/\b(droits de douane|tarifs? douaniers?|tariffs?|guerre commerciale|trade war|export controls?)\b/i, ["SPX", "GOLD", "NVDA"], "Commerce"],
];
// actifs du fil d'info existant (lib/news.mjs) → actifs de la frise
const NEWS_MAP = { BTC: ["BTC"], ETH: ["ETH"], GOLD: ["GOLD"], OIL: ["OIL"], US_EQ: ["SPX"], NDX: ["SPX"], NVDA: ["NVDA", "SPX"], Taux: ["SPX", "GOLD"] };
const COIN_MAP = { BTC: "BTC", ETH: "ETH", "xyz:GOLD": "GOLD", "xyz:CL": "OIL", "xyz:BRENTOIL": "OIL", "xyz:SP500": "SPX", "xyz:NVDA": "NVDA" };
const COT_MAP = { BTC: "BTC", ETH: "ETH", GOLD: "GOLD", OIL: "OIL", US_EQ: "SPX" };

export function index(text, base = []) {
  const assets = new Set(), themes = new Set();
  for (const a of base) for (const x of NEWS_MAP[a] || []) assets.add(x);
  for (const [re, as, th] of KEYS) if (re.test(text || "")) { as.forEach((a) => assets.add(a)); themes.add(th); }
  return { assets: [...assets], themes: [...themes] };
}
const norm = (s) => String(s || "").toLowerCase().replace(/\|fj$/i, "").replace(/[^a-z0-9à-ÿ]+/g, " ").trim().slice(0, 80);
const hourOf = (t) => Math.floor(t / 3600e3) * 3600e3;
const IMPORTANT = /\b(urgent|breaking|just in|alerte|flash|record\w*|krach|crash\w*|plong\w*|effondr\w*|bondi\w*|flamb\w*|chut\w*|soar\w*|plung\w*|tumbl\w*|surg\w*|jump\w*|annon\w*|announc\w*|lanc\w*|launch\w*|accord|deal|décid\w*|décision|decid\w*|decision|hauss\w*|baiss\w*|relève|abaisse|cuts?|hikes?|raises?|frapp\w*|attaqu\w*|sanction\w*|lève|valuation|valorisation|résultats|earnings|guidance)\b/i;

// news : dépêches / publications déjà étiquetées par lib/news.mjs (wire, social, catalystNews). Gardées si elles touchent un
// actif de la frise ET sont urgentes, ou relèvent d'un thème à fort impact avec un verbe d'action.
// Whale Alert (Telegram) : « 1,200 #BTC (98,123,456 USD) transferred from … to #Coinbase » → calque Baleines si ≥ 1 M$
const WA_COIN = { BTC: ["BTC"], WBTC: ["BTC"], ETH: ["ETH"], WETH: ["ETH"], STETH: ["ETH"], USDT: ["BTC", "ETH"], USDC: ["BTC", "ETH"], PAXG: ["GOLD"], XAUT: ["GOLD"] };
// première réception ici (rx de lib/news.mjs) : absente si inconnue, jamais déduite de l'heure de publication
const seen = (n) => Number.isFinite(n?.rx) ? { available_ts: Math.max(n.t, n.rx) } : {};
export function whaleAlert(n, min = CAT_CFG.whaleMin) {
  const m = String(n?.title || "").match(/([\d,.]+)\s*[#$]?([A-Za-z]{2,6})\s*\(([\d,.]+)\s*USD\)/);
  if (!m) return null;
  const usd = Number(m[3].replace(/,/g, "")), sym = m[2].toUpperCase(), assets = WA_COIN[sym];
  if (!(usd >= min) || !assets) return null;
  const EX = "(coinbase|binance|kraken|okx|bybit|bitfinex|gemini|htx|kucoin|deribit|bitstamp)", stable = /^USD[TC]$/.test(sym);
  const toEx = new RegExp("to #?" + EX, "i").test(n.title), fromEx = new RegExp("from #?" + EX, "i").test(n.title);
  const flow = /minted/i.test(n.title) ? "émission (liquidité entrante)" : /burned/i.test(n.title) ? "destruction (liquidité sortante)"
    : toEx && !fromEx ? (stable ? "stablecoins vers une plateforme (pouvoir d'achat)" : "dépôt sur une plateforme (pression vendeuse possible)")
    : fromEx && !toEx ? (stable ? "stablecoins sortis d'une plateforme" : "retrait de plateforme (accumulation possible)") : "transfert entre portefeuilles";
  const who = (s) => String(s || "").trim().replace(/^#/, "").replace(/unknown (wallet|new wallet)/i, "portefeuille inconnu").replace(/\s*Details$/, "");
  const ft = String(n.title).match(/from (.+?) to (.+?)(?:\s+Details)?$/i), at = String(n.title).match(/(?:minted|burned) at (.+?)(?:\s+Details)?$/i);
  const qty = Number(m[1].replace(/,/g, "")), mUsd = usd >= 1e9 ? (usd / 1e9).toFixed(2).replace(".", ",") + " Md$" : (usd / 1e6).toFixed(1).replace(".", ",") + " M$";
  const route = ft ? `${who(ft[1])} → ${who(ft[2])}` : at ? `${/minted/i.test(n.title) ? "émis par" : "détruits par"} ${who(at[1])}` : "transfert";
  return { id: "wa:" + norm(n.title) + ":" + hourOf(n.t), t: n.t, layer: "whales", kind: "onchain", title: `${Math.round(qty).toLocaleString("fr-FR")} ${sym} (${mUsd}) · ${route}`,
    src: "Whale Alert", url: n.url || null, assets, delta: usd, flow, ...seen(n) };
}
export function fromNews(items = [], src = "news") {
  const out = [];
  for (const n of items) {
    if (!n?.title || !Number.isFinite(n.t)) continue;
    if (n.whale) { const w = whaleAlert(n); if (w) out.push(w); continue; }
    const ix = index(n.title, n.assets || []);
    if (!ix.assets.length) continue;
    const strong = n.hot || IMPORTANT.test(n.title) || n.feed === "Officiel" || /financialjuice|watcherguru|deitaone/i.test(n.src || "");
    if (!strong) continue;
    out.push({ id: "n:" + norm(n.title), t: n.t, layer: "news", kind: src, title: n.title.replace(/\|FJ$/, ""), src: n.src || n.feed || "", url: n.url || null,
      assets: ix.assets, themes: ix.themes, hot: !!n.hot, ...seen(n) });
  }
  return out;
}
// baleines : mouvements ≥ 1 M$ des comptes suivis sur un actif de la frise (Polymarket : via les mots-clés du marché)
export function fromWhales(events = [], min = CAT_CFG.whaleMin) {
  const out = [];
  for (const e of events) {
    const v = Math.abs(e?.delta || 0);
    if (v < min || !Number.isFinite(e.t)) continue;
    const assets = e.src === "hl" ? (COIN_MAP[e.coin] ? [COIN_MAP[e.coin]] : []) : index(e.title || "").assets;
    if (!assets.length) continue;
    out.push({ id: `w:${e.src}:${e.addr}:${e.coin || e.slug || e.title}:${e.t}`, t: e.t, layer: "whales", kind: e.kind, title: e.src === "hl"
      ? `${e.name || (e.addr || "").slice(0, 8)} ${{ open: "ouvre", add: "renforce", reduce: "réduit", close: "ferme" }[e.kind] || e.kind} un ${e.side} ${e.coin.replace("xyz:", "")}`
      : `${e.name || (e.addr || "").slice(0, 8)} · ${e.outcome || ""} sur « ${e.title} »`,
      src: e.src === "hl" ? "Hyperliquid" : "Polymarket", url: null, assets, delta: e.delta, side: e.side, addr: e.addr });
  }
  return out;
}
// macro : calendrier (impact fort ; USD → S&P 500, Or, BTC ; OPEP → Pétrole) et CFTC (une entrée par marché et par semaine,
// reconstruite sur 5 semaines à partir de l'historique hebdomadaire spark). Bi-temporel (lib/bitemporal.mjs) : event_ts =
// mardi d'arrêté des positions, available_ts = t = publication (vendredi 15 h 30 ET) ; l'id reste celui du mardi.
export function fromMacro({ calendar, cot } = {}) {
  const out = [];
  for (const e of calendar?.events || []) {
    if (e.impact !== "High" || !Number.isFinite(e.t)) continue;
    const ix = index(e.title), assets = new Set(ix.assets);
    if (e.cur === "USD") ["SPX", "GOLD", "BTC"].forEach((a) => assets.add(a));
    if (!assets.size) continue;
    out.push(bitemporal({ id: `c:${e.cur}:${norm(e.title)}:${e.t}`, t: e.t, layer: "macro", kind: "calendar", title: `${e.cur} · ${e.title}`, src: "Calendrier économique",
      assets: [...assets], forecast: e.forecast || null, previous: e.previous || null, actual: e.actual || null }));
  }
  for (const m of cot?.markets || []) {
    const a = COT_MAP[m.topic]; if (!a || !Number.isFinite(m.date)) continue;
    const sp = Array.isArray(m.spark) ? m.spark : [];
    for (let k = 0; k < Math.min(5, Math.max(1, sp.length)); k++) {
      const t = m.date - k * 7 * DAY, net = k === 0 ? m.net : sp[sp.length - 1 - k] ?? null, prev = sp[sp.length - 2 - k] ?? null;
      out.push(bitemporal({ id: `cot:${m.code}:${t}`, t, layer: "macro", kind: "cftc", title: `CFTC · ${m.name} : net spéculatif ${net == null ? "?" : (net * 100).toFixed(1) + " %"} de l'OI`,
        src: "CFTC (hebdomadaire, arrêté au mardi)", assets: [a], net, chg: net != null && prev != null ? net - prev : null }));
    }
  }
  return out;
}
// fusion dans l'historique : dédoublonnage par id (et par titre normalisé à l'heure près pour les news), fenêtre de 30 jours,
// au plus newsPerDay news par jour (les urgentes d'abord), plafond global. Les relevés macro gardés avant le 11/12/2026
// (CFTC datés du mardi) sont remis en bi-temporel au passage (t = publication, event_ts = arrêté).
// Dépêches, Whale Alert et baleines : un fait daté dans le futur est écarté (seul le calendrier macro annonce l'avenir) ;
// available_ts garde la PREMIÈRE réception. Entrée déjà connue sans réception : elle reste sans, la relecture d'aujourd'hui
// ne prouve pas quand elle a été reçue.
const firstSeen = (prev, c) => {
  const { available_ts: a, ...rest } = c, { available_ts: b, ...old } = prev;
  return { ...old, ...rest, ...(Number.isFinite(a) && Number.isFinite(b) ? { available_ts: Math.min(a, b) } : {}) };
};
export function merge(store = [], fresh = [], now = Date.now(), cfg = CAT_CFG) {
  const by = new Map();
  for (const c0 of [...(Array.isArray(store) ? store : []), ...fresh]) {
    const c = bitemporal(c0);
    if (!c?.id || !(c.t > now - cfg.keepDays * DAY) || c.t > (c.layer === "macro" ? now + 14 * DAY : now)) continue;
    const prev = by.get(c.id);
    by.set(c.id, prev ? { ...(c.layer === "macro" ? { ...prev, ...c } : firstSeen(prev, c)), t: Math.min(prev.t, c.t), assets: [...new Set([...prev.assets, ...c.assets])] } : c);
  }
  const all = [...by.values()], keep = [];
  const quota = (list, max) => { const perDay = new Map(); for (const c of list) { const d = Math.floor(c.t / DAY), n = perDay.get(d) || 0; if (n >= max) continue; perDay.set(d, n + 1); keep.push(c); } };
  quota(all.filter((c) => c.layer === "news").sort((a, b) => (b.hot - a.hot) || (b.t - a.t)), cfg.newsPerDay);
  quota(all.filter((c) => c.kind === "onchain").sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)), cfg.onchainPerDay);   // Whale Alert : les plus gros d'abord
  keep.push(...all.filter((c) => c.layer !== "news" && c.kind !== "onchain"));
  return keep.sort((a, b) => b.t - a.t).slice(0, cfg.max);
}

/* ---------- regroupement des dépêches quasi identiques (11/12/2026) ----------
   Une même nouvelle reprise par plusieurs titres (Google Actualités FR / EN, canaux Telegram et autres comptes) ne fait qu'un
   repère sur la frise. Deux dépêches du calque News sont regroupées si :
     - elles tombent à moins de ±90 min de la PREMIÈRE dépêche du groupe et disent la même chose qu'elle (ancrage fixe : pas
       de dérive en chaîne vers un sujet voisin) ;
     - elles touchent les mêmes actifs (au moins la moitié des actifs en commun, indice de Jaccard ≥ 0,5) ;
     - leurs titres disent la même chose : mots porteurs (sans mots-outils, accents ni chiffres), synonymes ramenés à un même
       concept, français et anglais confondus (« plonge » / « chute » / « tumbles » → baisse ; « pétrole » / « crude » → pétrole),
       racine de 6 lettres ; au moins 3 mots porteurs en commun et 60 % du plus court des deux titres, ou 2 en commun si
       l'un des deux titres n'en a que 3 ou moins ;
     - et ne citent pas deux montants différents (« Bitcoin repasse 50 000 $ » ≠ « Bitcoin repasse 1 000 Md$ de capitalisation »).
   Les signatures des canaux (« @WatcherGuru », « 🔴 Live Crypto Liquidations », « News | Markets ») sont retirées avant.
   Le repère garde l'horodatage le plus précoce (référence des variations 1 h / 4 h / 24 h), le titre de cette première
   dépêche, l'union des actifs, et la liste des sources agrégées (heure, source, titre, lien). Pur, sans réseau. */
export const CLUSTER_CFG = Object.freeze({ windowMin: 90, minShared: 3, minOverlap: 0.6, minAssetJaccard: 0.5 });
const STOP = new Set(("le la les l un une des du de d au aux et ou en dans sur sous pour par avec sans selon apres avant contre entre vers chez plus moins "
  + "tres deja encore aussi mais donc car que qui quoi dont ce cet cette ces son sa ses leur leurs il elle ils elles on se s y ne pas est sont a ont "
  + "etre fait font va vont peut pourrait doit comme quand ou depuis lors fois jour jours semaine hier aujourd demain an ans annee "
  + "the a an of to in on for at by with from as is are was were be been has have had will would could should may might its it this that these those "
  + "and or but not after before over under into amid says said say new news just live update updates report reports "
  + "he she they we you his her their did does do done about other others than then there here what which who whom how why "
  + "interest interet interets "
  + "breaking urgent alerte flash direct video photos").split(" "));
const SYN = [
  [/^(chut|plong|effond|degring|recul|baiss|abaiss|perd|perte|repli|decroch|tumbl|plung|plummet|fall|fell|drop|slid|slump|sink|sank|crash|declin|lower|tomb)/, "↓"],
  [/^(bond|grimp|mont|hauss|progres|flamb|envol|rebond|surg|soar|jump|rall|rise|rose|rais|relev|hike|gain|climb|spike|higher|record)/, "↑"],
  [/^(bitcoin|btc)$/, "btc"], [/^(ether|ethereum|eth)$/, "eth"], [/^(petrol|crude|oil|brent|wti|baril|barrel)/, "oil"], [/^(gold|lingot)$/, "gold"],
  [/^(fed|fomc|powell|federal|reserve|federale)$/, "fed"], [/^(inflat|cpi|ipc|prix a la consommation)/, "inflation"], [/^(taux|rate|rates)$/, "rates"],
  [/^(nvidia|nvda)$/, "nvda"], [/^(guerr|wars?$|conflit|conflict)/, "war"], [/^(frapp|strike|strikes|missil|attaqu|attack)/, "strike"],
  [/^(droit|tarif|douan)/, "tariff"], [/^(action|stock|bours|equit)/, "stocks"], [/^(chiffr|encrypt|crypto)/, "crypto"],
];
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// signatures de canal et pieds de message : @compte, tout ce qui suit 🔴 / ❗ / 🚨 en fin de message, « | rubrique »
const bare = (title) => String(title || "").replace(/\s[🔴❗][^]*$/u, "").replace(/\s\|\s[^]*$/, "").replace(/@\w+/g, " ");
const MULT = { k: 1e3, m: 1e6, million: 1e6, millions: 1e6, b: 1e9, bn: 1e9, billion: 1e9, md: 1e9, mds: 1e9, milliard: 1e9, milliards: 1e9, t: 1e12, trillion: 1e12 };
// montants en dollars cités par le titre (« $48,000 », « $1.9 billion », « 92 dollars », « 3,5 milliards de dollars ») → valeurs arrondies
export function amounts(title) {
  const t = String(title || "").toLowerCase(), out = new Set();
  const add = (num, unit) => { const v = Number(String(num).replace(/[\s\u202f\u00a0]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", ".")) * (MULT[unit] || 1); if (v > 0) out.add(Number(v.toPrecision(3))); };
  for (const m of t.matchAll(/\$\s?(\d[\d,.\s\u202f\u00a0]*\d|\d)\s?(k|m|bn|b|t|million|billion|trillion)?\b/g)) add(m[1].trim(), m[2]);
  for (const m of t.matchAll(/(\d[\d,.\s\u202f\u00a0]*\d|\d)\s?(k|m|md|mds|milliards?|millions?|billion|trillion)?\s?(?:\$|dollars?\b|usd\b)/g)) add(m[1].trim(), m[2]);
  for (const m of t.matchAll(/(\d[\d,.\s\u202f\u00a0]*\d|\d)\s?(milliards?|millions?) de dollars/g)) add(m[1].trim(), m[2]);
  return out;
}
export function titleTokens(title) {
  const out = new Set();
  for (const w of fold(bare(title)).replace(/['’]/g, " ").split(/[^a-z0-9]+/)) {
    if (!w || w.length < 2 || STOP.has(w) || /^\d+$/.test(w)) continue;
    const syn = SYN.find(([re]) => re.test(w));
    out.add(syn ? syn[1] : w.slice(0, 6));
  }
  return out;
}
const jac = (a, b) => { const A = new Set(a), B = new Set(b); let n = 0; for (const x of A) if (B.has(x)) n++; return A.size + B.size - n ? n / (A.size + B.size - n) : 0; };
export function sameStory(a, b, cfg = CLUSTER_CFG) {
  if (jac(a.assets || [], b.assets || []) < cfg.minAssetJaccard) return false;
  const A = a._tok || titleTokens(a.title), B = b._tok || titleTokens(b.title);
  let n = 0; for (const x of A) if (B.has(x)) n++;
  const small = Math.min(A.size, B.size);
  if (!small) return false;
  const mA = a._amt || amounts(a.title), mB = b._amt || amounts(b.title);
  if (mA.size && mB.size && ![...mA].some((x) => mB.has(x))) return false;
  return (n >= cfg.minShared && n / small >= cfg.minOverlap) || (small <= 3 && n >= 2 && n / small >= cfg.minOverlap);
}
// → liste publiée : news regroupées (repère = première dépêche, sources[] si au moins 2), autres calques inchangés ; tri décroissant
export function clusterNews(list = [], cfg = CLUSTER_CFG) {
  const W = cfg.windowMin * 60e3, groups = [];
  const news = (Array.isArray(list) ? list : []).filter((c) => c?.layer === "news" && Number.isFinite(c.t)).map((c) => ({ ...c, _tok: titleTokens(c.title), _amt: amounts(c.title) })).sort((a, b) => a.t - b.t);
  for (const c of news) {
    // même histoire que la première dépêche du groupe (pas de rattachement en chaîne d'un sujet voisin)
    const g = groups.find((x) => c.t - x[0].t <= W && sameStory(x[0], c, cfg));
    g ? g.push(c) : groups.push([c]);
  }
  const out = groups.map((g) => {
    const [first] = g, strip = ({ _tok, _amt, ...x }) => x;
    if (g.length === 1) return strip(first);
    return { ...strip(first), assets: [...new Set(g.flatMap((m) => m.assets || []))], themes: [...new Set(g.flatMap((m) => m.themes || []))], hot: g.some((m) => m.hot),
      sources: g.map((m) => ({ id: m.id, t: m.t, src: m.src || "", title: m.title, url: m.url || null, kind: m.kind })) };
  });
  return [...out, ...(Array.isArray(list) ? list : []).filter((c) => c?.layer !== "news")].sort((a, b) => b.t - a.t);
}
export function collect(state, now = Date.now()) {
  const x = state?.x || {};
  return [...fromNews(x.wire, "wire"), ...fromNews(x.social?.items, "social"), ...fromNews(x.catalystNews, "catalyst"),
    ...fromWhales(state?.events), ...fromMacro({ calendar: x.calendar, cot: x.cot })].filter((c) => c.t <= now + 14 * DAY);
}
export { hourOf };
