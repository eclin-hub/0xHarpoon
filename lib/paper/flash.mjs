// Bandeau Flash Macro / Alpha (page X Alpha) : événements structurants seulement, 0 appel LLM.
// Sources : Google News RSS (macro, énergie, géopolitique, régulation, marchés) + éléments déjà collectés par la chasse
// « Builders » (Hacker News, Substack, Medium / TDS, threads X indexés, GitHub). Filtre déterministe strict :
//   - rejet : clickbait grand public (« Top 10 stocks », « Why Nvidia is trending today », prédictions de prix, « should
//     you buy »…), promotions crypto (airdrop, presale, VIP, Telegram…), titres sans catégorie structurante ;
//   - gardé : une catégorie au moins — taux directeurs et inflation, pétrole / énergie, liquidations massives et chocs de
//     marché, régulation, géopolitique, recherche / revues quant.
// Publié dans x_alpha.json → flash : { at, items: [{ id, t, title, src, via, cat, url }] }, 48 h, 40 éléments au plus.
import { parseGoogleNews, gnewsUrl, PROMO, fingerprint } from "./x_scraper.mjs";

export const FLASH_CFG = Object.freeze({ keepH: 48, max: 40, perQuery: 12, timeoutMs: 20_000 });
export const FLASH_QUERIES = Object.freeze([
  { id: "rates", q: "(Fed OR FOMC OR ECB OR \"Bank of Japan\" OR \"central bank\") (rate decision OR rate cut OR rate hike OR inflation OR CPI) when:1d" },
  { id: "energy", q: "(OPEC OR Brent OR \"crude oil\" OR \"natural gas\") (output OR supply OR price OR sanctions) when:1d" },
  { id: "geo", q: "(sanctions OR tariffs OR ceasefire OR missile OR \"trade war\") markets when:1d" },
  { id: "regul", q: "(SEC OR CFTC OR MiCA OR regulator) (crypto OR stablecoin OR ETF OR exchange) (rule OR approval OR lawsuit OR ban) when:1d" },
  { id: "market", q: "(liquidations OR selloff OR \"flash crash\" OR \"bond yields\" OR \"Treasury yields\") billion when:1d" },
]);

// catégories structurantes (ordre = priorité d'affichage)
export const FLASH_CATS = Object.freeze([
  ["taux", /\b(fed|fomc|ecb|bce|boj|bank of japan|bank of england|central bank|banque centrale|rate (cut|hike|decision)s?|interest rates?|taux directeurs?|cpi|pce|inflation|payrolls|nfp|treasury yields?|bond yields?)\b/i],
  ["énergie", /\b(opec|brent|wti|crude|oil (price|output|supply)|natural gas|lng|pétrole|énergie)\b/i],
  ["liquidations", /\b(liquidat\w*|flash crash|sell-?off|margin calls?|short squeeze|wiped out|\$\d+(\.\d+)? ?(bn|billion|b)\b.*(liquidat|outflow))/i],
  ["régulation", /\b(sec|cftc|mica|esma|regulat\w*|lawsuit|enforcement|etf (approval|filing)|approved|ban(s|ned)?|stablecoin bill|licen[cs]e)\b/i],
  ["géopolitique", /\b(sanctions?|tariffs?|ceasefire|missile|invasion|war\b|trade war|embargo|taiwan|iran|israel|russia|ukraine|strait of hormuz)\b/i],
  ["quant", /\b(backtest\w*|sharpe|stat(istical)? arb\w*|mean reversion|factor (model|zoo)|volatility (surface|regime|forecast\w*)|garch|kalman|market making|order ?flow|arxiv|working paper|quant(itative)? research|lead-lag|funding rates?)\b/i],
]);
export const CLICKBAIT = /\b(top \d+|\d+ (best|top|hot|cheap) |best (stocks?|coins?|cryptos?) to|stocks? to (buy|watch)|why .{0,40} (is|are) (trending|soaring|surging|falling|down|up) today|here'?s why|should you buy|could (soar|explode|skyrocket|10x|100x)|price prediction|millionaire|retire (early|rich)|you need to know|don'?t miss|motley fool|zacks rank|penny stocks?|meme ?coins? to|next (bitcoin|nvidia)|massive gains|buy (now|before)|price trend today|quotes? (&|and) news|stock (forecast|quote)|live (price|chart)|price today|technical analysis|investor (lawsuit|alert)|class action|settlement explained|how .{0,40} could (hit|affect|impact|boost) .{0,40} stocks?)\b/i;
// quasi-doublon : même catégorie, au moins 3 mots significatifs (5 lettres et plus) et la moitié du titre le plus court en commun
const words = (t) => new Set(String(t).toLowerCase().match(/[a-zà-ÿ0-9+]{5,}/g) || []);
export const nearDup = (a, b) => { const A = words(a), B = words(b); if (!A.size || !B.size) return false; let n = 0; for (const w of A) if (B.has(w)) n++; return n >= 3 && n / Math.min(A.size, B.size) >= 0.5; };

// → { keep, cat, why } ; aucun LLM
export function classifyFlash(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length < 25) return { keep: false, why: "trop court" };
  if (CLICKBAIT.test(t)) return { keep: false, why: "clickbait grand public" };
  if (PROMO.test(t) || /\b(presale|giveaway|airdrop|100x|vip)\b/i.test(t)) return { keep: false, why: "promotion" };
  const hit = FLASH_CATS.find(([, re]) => re.test(t));
  return hit ? { keep: true, cat: hit[0] } : { keep: false, why: "aucun événement structurant" };
}

// items : éléments au format post ({ id, text, src, url, createdAt, via?, author? }) → bandeau filtré, dédoublonné, trié
export function buildFlash(prev, items, { now = Date.now(), cfg = FLASH_CFG } = {}) {
  const out = new Map((prev?.items || []).filter((x) => now - Date.parse(x.t) < cfg.keepH * 3600e3).map((x) => [x.fp || x.id, x]));
  const stats = { read: items.length, kept: 0, clickbait: 0, promo: 0, offTopic: 0, dup: 0, undated: 0, future: 0 };
  for (const it of items) {
    const title = String(it.text || "").split(/(?<=[.!?])\s|\s—\s/)[0].slice(0, 180), c = classifyFlash(it.text);
    if (!c.keep) { stats[c.why === "clickbait grand public" ? "clickbait" : c.why === "promotion" ? "promo" : "offTopic"]++; continue; }
    const t = Date.parse(it.createdAt || "");   // heure de la source : ni remplacée par maintenant, ni ramenée du futur
    if (!Number.isFinite(t)) { stats.undated++; continue; }
    if (t > now) { stats.future++; continue; }
    if (now - t >= cfg.keepH * 3600e3) continue;
    const fp = fingerprint(title);
    if (out.has(fp) || [...out.values()].some((x) => x.cat === c.cat && nearDup(x.title, title))) { stats.dup++; continue; }
    out.set(fp, { id: it.id, fp, t: new Date(t).toISOString(), rx: new Date(now).toISOString(), title, src: it.src || "news", via: it.via || it.author || null, cat: c.cat, url: it.url || null });
    stats.kept++;
  }
  const items2 = [...out.values()].sort((a, b) => Date.parse(b.t) - Date.parse(a.t)).slice(0, cfg.max);
  return { at: new Date(now).toISOString(), items: items2, stats };
}

// Google News macro / énergie / géopolitique / régulation / marchés ; jamais d'exception → { items, notes }
export async function collectFlashNews({ fetch: f = globalThis.fetch, queries = FLASH_QUERIES, cfg = FLASH_CFG } = {}) {
  const items = [], notes = [];
  await Promise.all(queries.map(async (q) => {
    try {
      const r = await f(gnewsUrl(q.q), { headers: { "user-agent": "Mozilla/5.0 (compatible; boussole-paper/1.0; +https://github.com)", accept: "application/rss+xml, text/xml" }, signal: AbortSignal.timeout(cfg.timeoutMs) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      items.push(...parseGoogleNews(await r.text(), "news").slice(0, cfg.perQuery).map((x) => ({ ...x, src: x.src === "news" ? "news" : x.src, via: x.author })));
    } catch (e) { notes.push(`Flash ${q.id} : ${String(e.message || e).slice(0, 80)}`); }
  }));
  return { items, notes };
}
