// Registre des sources par marché : une source n'est « reçue » qu'après un premier échantillon valide, gardé avec son heure de lecture.
// Lecture ponctuelle de pages publiques. Un refus reste un refus : jamais de contournement, jamais de valeur inventée.
import { rss } from "../news.mjs";
import { fetchJson, fetchText } from "../util.mjs";
import { sha256 } from "./sealed_log.mjs";
const H = 3600e3, DAY = 24 * H, opt = { timeout: 10000 };
export const PERPS = { GOLD: "Or", SILVER: "Argent", CL: "Pétrole WTI", BRENTOIL: "Pétrole Brent", SP500: "S&P 500", XYZ100: "Nasdaq 100", NVDA: "Nvidia" };
// Titres datés : identifiant stable, heure de publication, première lecture. Un titre daté du futur est écarté.
export const items = (xml, src, now) => rss(xml.replace(/<item\s[^>]*>/g, "<item>"), src, 40, now).filter((x) => x.title && Number.isFinite(x.t) && x.t <= now).map((x) => ({ id: sha256(`${src}|${x.t}|${x.title}`).slice(0, 16), src, publishedAt: x.t, title: x.title.slice(0, 240) }));
const feed = (url, src) => async (now) => { const L = items(await fetchText(url, opt, 1), src, now); if (!L.length) throw new Error("flux sans élément daté"); return { items: L, lastAt: Math.max(...L.map((x) => x.publishedAt)) }; };
const csvLast = (csv) => csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(",")).filter((x) => x[1] && x[1] !== "." && Number.isFinite(Number(x[1]))).at(-1);
// Échéance connue d'avance pour chaque contrat perpétuel : milieu de carnet et volume, observation seule.
export function perps(raw) {
  const [m, c] = raw, out = {}; m.universe.forEach((u, i) => { const k = u.name.replace(/^xyz:/, ""), x = c[i], [bid, ask] = (x?.impactPxs ?? []).map(Number); if (PERPS[k] && !u.isDelisted && bid > 0 && ask >= bid) out[k] = { bid, ask, mark: Number(x.markPx), funding: Number(x.funding), volume24h: Number(x.dayNtlVlm) }; });
  if (!Object.keys(out).length) throw new Error("aucun contrat lisible"); return out;
}
export function vintage(csv, id) { const r = csvLast(csv); if (!r) throw new Error("série vide"); return { id, observation: r[0], value: Number(r[1]) }; }
// Titres publiés par des comptes Bluesky dont l'identité est vérifiée ; un post n'est daté que par l'heure d'indexation du service, jamais par celle déclarée seule.
export const AGENCIES = ["reuters.com", "bloomberg.com", "nytimes.com", "wsj.com"];
export function posts(j, handle, now) {
  return (j.feed ?? []).filter((x) => !x.reason && x.post?.author?.handle === handle && x.post.author.verification?.verifiedStatus === "valid").map(({ post }) => ({ id: sha256(post.uri).slice(0, 16), src: handle, publishedAt: Math.max(Date.parse(post.record?.createdAt), Date.parse(post.indexedAt)), title: String(post.record?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 240) })).filter((x) => x.title && Number.isFinite(x.publishedAt) && x.publishedAt <= now);
}
async function agencies(now) {
  const L = (await Promise.all(AGENCIES.map(async (h) => { try { return posts(await fetchJson(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${h}&limit=30&filter=posts_no_replies`, opt, 1), h, now); } catch { return []; } }))).filter((x) => x.length);
  if (L.length < 3) throw new Error(`${L.length} compte sur ${AGENCIES.length} lisible`); const items = L.flat(); return { items, lastAt: Math.max(...items.map((x) => x.publishedAt)) };
}
// market, mode, id, libellé, usage ; read : lecture ; sans read : absente, avec la raison écrite d'avance
export const REGISTRY = [
  { market: "Cryptomonnaies", mode: "essai papier", sources: [{ id: "market", label: "Prix, carnet et financement BTC, ETH", from: "tick" }] },
  { market: "Banques centrales", mode: "contexte", sources: [
    { id: "fed", label: "Fed, communiqués", read: feed("https://www.federalreserve.gov/feeds/press_all.xml", "Fed"), maxAgeH: 3 },
    { id: "ecb", label: "BCE, communiqués", read: feed("https://www.ecb.europa.eu/rss/press.html", "BCE"), maxAgeH: 3 },
    { id: "ecb_rate", label: "BCE, taux de dépôt", maxAgeH: 3, read: async () => { const j = await fetchText("https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?lastNObservations=1&format=csvdata", opt, 1), [h, r] = j.trim().split(/\r?\n/).map((l) => l.split(",")), v = Number(r[h.indexOf("OBS_VALUE")]); if (!Number.isFinite(v)) throw new Error("valeur illisible"); return { value: { id: "DFR", observation: r[h.indexOf("TIME_PERIOD")], value: v } }; } },
    { id: "boj", label: "Banque du Japon", read: feed("https://www.boj.or.jp/en/rss/whatsnew.xml", "BoJ"), maxAgeH: 3 },
    { id: "bok", label: "Banque de Corée", read: feed("https://www.bok.or.kr/eng/bbs/E0000634/news.rss?menuNo=400069", "BoK"), maxAgeH: 3 } ] },
  { market: "Économie américaine", mode: "contexte", sources: [
    { id: "macro", label: "Taux et VIX (FRED)", from: "tick" },
    { id: "alfred", label: "Inflation, version du jour (ALFRED)", maxAgeH: 3, read: async (now) => { const d = new Date(now - 6 * H).toISOString().slice(0, 10); return { value: { ...vintage(await fetchText(`https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=CPIAUCSL&cosd=${new Date(now - 200 * DAY).toISOString().slice(0, 10)}&vintage_date=${d}`, opt, 1), "CPIAUCSL"), vintage: d } }; } },
    { id: "bea", label: "BEA, comptes nationaux", read: feed("https://apps.bea.gov/rss/rss.xml", "BEA"), maxAgeH: 3 },
    { id: "bls", label: "BLS, emploi et prix", missing: "accès automatique refusé (403)" } ] },
  { market: "Or, pétrole, indices, actions", mode: "observation seule", sources: [
    { id: "perps", label: "Contrats perpétuels or, pétrole, indices, Nvidia", maxAgeH: 3, note: "perpétuels Hyperliquid, pas des contrats à terme", read: async () => ({ value: perps(await fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "metaAndAssetCtxs", dex: "xyz" }), ...opt }, 1)) }) },
    { id: "cftc", label: "CFTC, positions des fonds sur l'or", maxAgeH: 3, note: "hebdomadaire", read: async () => { const j = await fetchJson("https://publicreporting.cftc.gov/resource/72hh-3qpy.json?$where=" + encodeURIComponent("cftc_contract_market_code='088691'") + "&$order=report_date_as_yyyy_mm_dd%20DESC&$limit=1", opt, 1), r = j[0], l = Number(r?.m_money_positions_long_all), s = Number(r?.m_money_positions_short_all); if (!(l >= 0 && s >= 0)) throw new Error("rapport illisible"); return { value: { id: "GOLD", observation: r.report_date_as_yyyy_mm_dd.slice(0, 10), long: l, short: s } }; } },
    { id: "sec", label: "SEC, dépôts de Nvidia", maxAgeH: 3, read: async (now) => { const r = (await fetchJson("https://data.sec.gov/submissions/CIK0001045810.json", opt, 1)).filings.recent, L = r.accessionNumber.slice(0, 40).map((a, i) => ({ id: a, src: "SEC", publishedAt: Date.parse(r.acceptanceDateTime[i]), title: `Nvidia, formulaire ${r.form[i]}` })).filter((x) => x.publishedAt <= now); if (!L.length) throw new Error("aucun dépôt daté"); return { items: L, lastAt: L[0].publishedAt }; } },
    { id: "eia", label: "EIA, stocks de pétrole", missing: "accès automatique refusé" }, { id: "usda", label: "USDA, récoltes", missing: "accès automatique refusé (403)" }, { id: "futures", label: "Contrats à terme CME", missing: "pas de source gratuite avec carnet" } ] },
  { market: "Presse et réseaux", mode: "", sources: [
    { id: "news", label: "Dépêches relayées", from: "tick" }, { id: "bluesky", label: "Reuters, Bloomberg, NYT, WSJ sur Bluesky", maxAgeH: 3, note: "comptes vérifiés, titres seulement, observation", read: agencies }, { id: "agencies", label: "Fils complets Bloomberg et Reuters", missing: "licence payante" }, { id: "x", label: "X", missing: "pas d'accès autorisé sans dépense" }, { id: "tiktok", label: "TikTok", missing: "aucune fiche observée reçue" } ] },
];
const each = (f) => REGISTRY.flatMap((g) => g.sources.map((s) => f(s, g)));
// Un relevé : chaque lecture est indépendante, une panne n'en arrête aucune autre. seen : identifiants déjà enregistrés.
export async function collectSources(seen = new Set(), { registry = REGISTRY, clock = Date.now } = {}) {
  const startedAt = clock(), out = {};
  await Promise.all(registry.flatMap((g) => g.sources).filter((s) => s.read).map(async (s) => {
    try { const r = await s.read(startedAt), observedAt = clock(); out[s.id] = { status: "ok", observedAt, lastAt: r.lastAt ?? null, ...(r.value ? { value: r.value } : {}), ...(r.items ? { items: r.items.filter((x) => !seen.has(x.id)).map((x) => ({ ...x, firstSeen: observedAt })) } : {}) }; }
    catch (e) { out[s.id] = { status: "manquant", observedAt: clock(), reason: String(e?.message ?? e).replace(/https?:\S+/g, "").trim().slice(0, 80) }; }
  }));
  return { type: "sources", startedAt, receivedAt: clock(), sources: out };
}
export const seenIds = (recs) => new Set(recs.filter((r) => r.type === "sources").flatMap((r) => Object.values(r.sources).flatMap((s) => (s.items ?? []).map((x) => x.id))));
// Santé publique : premier échantillon, dernier échantillon valide, raison d'absence. Aucun titre ni valeur tierce.
export function registryStatus(recs, fromTick, registry = REGISTRY) {
  const R = recs.filter((r) => r.type === "sources"), last = R.at(-1);
  return registry.map((g) => ({ market: g.market, mode: g.mode, sources: g.sources.map((s) => {
    const base = { id: s.id, label: s.label, ...(s.maxAgeH ? { maxAgeH: s.maxAgeH } : {}) };
    if (s.missing) return { ...base, status: "manquant", observedAt: null, firstAt: null, note: s.missing };
    if (s.from) { const t = fromTick[s.id]; return { ...base, status: t?.status ?? "manquant", observedAt: t?.observedAt ?? null, firstAt: t?.firstAt ?? null, note: t?.note ?? "" }; }
    const ok = R.filter((r) => r.sources[s.id]?.status === "ok"), now = last?.sources[s.id];
    return { ...base, status: ok.length ? now?.status ?? "manquant" : now ? "manquant" : "en attente", observedAt: ok.at(-1)?.sources[s.id].observedAt ?? null, firstAt: ok[0]?.sources[s.id].observedAt ?? null, note: now && now.status !== "ok" ? "dernière lecture en échec" : s.note ?? "" };
  }) }));
}
export const count = () => each((s) => s.id).length;
