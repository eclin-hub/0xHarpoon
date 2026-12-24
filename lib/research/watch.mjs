// Carnet de veille. Deux registres scellés et distincts : les observations (lien, résumé, heures) et les carnets (synthèse sans texte).
// Aucune lecture du site X : une observation X vient d'une personne, qui donne le lien et un résumé dans ses mots.
import path from "node:path";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { rss, tag } from "../news.mjs";
import { fetchJson, fetchText } from "../util.mjs";
import { sha256, readLog, append, withLock } from "./sealed_log.mjs";
import { AGENCIES } from "./source_registry.mjs";
export const SCHEMA = "veille.v1", H = 3600e3, DAY = 24 * H, NATURES = ["fait", "opinion"], LANGS = ["fr", "en", "ja", "zh", "ko", "de", "es", "it", "pt"], MAX_TTL = 14 * DAY;
const EPOCH_X = 1288834974657n, fail = (m) => { throw new Error(m); }, id16 = (s) => sha256(s).slice(0, 16);
/* ---------- liens ---------- */
const CLOSED = /(^|\.)(discord\.com|discord\.gg|web\.whatsapp\.com|chat\.whatsapp\.com|mail\.google\.com|docs\.google\.com|drive\.google\.com|messenger\.com|slack\.com|localhost)$/;
const clean = (u, keep) => { const q = [...u.searchParams].filter(([k]) => keep(k) && !/^(utm_.*|fbclid|gclid|igshid|mc_.*|ref|ref_src|si|s|t)$/i.test(k)); return `https://${u.hostname.toLowerCase()}${u.pathname.replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1")}${q.length ? "?" + new URLSearchParams(q) : ""}`; };
// Lien public canonique, sans paramètre de suivi. L'heure d'un post X se lit dans son numéro (format Snowflake), sans ouvrir la page.
export function link(raw) {
  let u; try { u = new URL(String(raw).trim()); } catch { fail("lien illisible"); }
  const host = u.hostname.toLowerCase().replace(/^(www|mobile|m)\./, ""); if (u.protocol !== "https:" || u.username || u.password || u.port || !host.includes(".") || /^[\d.]+$/.test(host)) fail("lien https public attendu");
  if (CLOSED.test(host) || (host === "t.me" && /^\/(\+|joinchat|c\/)/.test(u.pathname))) fail("espace privé ou sur invitation");
  if (host === "x.com" || host === "twitter.com") { const m = u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d{15,20})(\/|$)/); if (!m) fail("lien X : il faut l'adresse d'un post public (…/status/numéro)"); return { source: "x", origin: "x:" + m[1].toLowerCase(), key: "x:" + m[2], url: `https://x.com/${m[1]}/status/${m[2]}`, publishedAt: Number((BigInt(m[2]) >> 22n) + EPOCH_X) }; }
  const social = /^(tiktok\.com|youtube\.com|youtu\.be|bsky\.app|t\.me)$/.test(host), url = clean(u, (k) => (social ? host === "youtube.com" && k === "v" : true)), author = host === "tiktok.com" || host === "bsky.app" ? u.pathname.split("/").find((s) => s.startsWith("@") || /\.\w/.test(s)) : null;
  return { source: { "tiktok.com": "tiktok", "youtube.com": "youtube", "youtu.be": "youtube", "bsky.app": "bluesky" }[host] ?? "web", origin: author ? `${host}:${author.toLowerCase()}` : host, key: url, url, publishedAt: null };
}
/* ---------- une ligne de Lin ---------- */
// lien | actif(s) | fait ou opinion | langue | résumé | publié AAAA-MM-JJ HH:MM (UTC, facultatif) | durée en heures (facultatif)
export function humanLine(text, now, { reviewer = "Lin", test = false } = {}) {
  const c = String(text).split("|").map((x) => x.trim()); if (c.length < 5 || c.length > 7) fail("il faut : lien | actif | fait ou opinion | langue | résumé");
  const L = link(c[0]), assets = [...new Set(c[1].toUpperCase().split(/[ ,;]+/).filter(Boolean))], nature = c[2].toLowerCase(), language = c[3].toLowerCase(), summary = c[4];
  if (!assets.length || assets.length > 6 || assets.some((a) => !/^[A-Z0-9_]{2,12}$/.test(a))) fail("actif illisible (exemple : BTC)"); if (!NATURES.includes(nature)) fail("écrire « fait » ou « opinion »"); if (!LANGS.includes(language)) fail("langue inconnue (exemple : fr, en, ja)");
  if (summary.length < 8 || summary.length > 280 || /[\u0000-\u001f\u007f]/.test(summary)) fail("résumé de 8 à 280 caractères"); if (/0x[0-9a-f]{40}|[\w.+-]+@[\w-]+\.\w{2,}|(\+|00)\d[\d .-]{8,}/i.test(summary)) fail("donnée personnelle ou adresse de portefeuille dans le résumé");
  let publishedAt = L.publishedAt; if (c[5]) { const m = c[5].match(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)Z?$/), t = m ? Date.parse(`${m[1]}T${m[2]}:00Z`) : NaN; if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== m[1]) fail("date attendue : 2026-12-24 13:05 (heure UTC)"); publishedAt ??= t; }
  if (publishedAt !== null && publishedAt > now) fail("publication dans le futur"); const h = c[6] ? Number(c[6].replace(/\s*h$/i, "")) : 24; if (!(h > 0 && h * H <= MAX_TTL)) fail("durée entre 1 et 336 heures");
  return { type: "observation", schema: SCHEMA, id: id16(L.key), provenance: "humaine", reviewer, test, source: L.source, origin: L.origin, url: L.url, publishedAt, observedAt: now, assets, nature, basis: "déclaré par " + reviewer, language, summary, expiresAt: now + h * H };
}
/* ---------- sources automatiques autorisées : flux officiels et interface publique de Bluesky ---------- */
const FEEDS = [["fed", "Fed", "https://www.federalreserve.gov/feeds/press_all.xml", ["USD"]], ["ecb", "BCE", "https://www.ecb.europa.eu/rss/press.html", ["EUR"]], ["boj", "BoJ", "https://www.boj.or.jp/en/rss/whatsnew.xml", ["JPY"]], ["bok", "BoK", "https://www.bok.or.kr/eng/bbs/E0000634/news.rss?menuNo=400069", ["KRW"]], ["bea", "BEA", "https://apps.bea.gov/rss/rss.xml", ["USD"]]];
const topics = (title) => tag({ title: title.replace(/\bchang(e|es|ed|ing)\b/gi, "") }).assets;   // « change » vise les devises en français, pas l'anglais courant
const auto = (o, now, ttl) => ({ type: "observation", schema: SCHEMA, test: false, reviewer: null, observedAt: now, expiresAt: o.publishedAt + ttl, ...o });
export function fromFeed(xml, [id, name, base, assets], now) {
  return rss(xml.replace(/<item\s[^>]*>/g, "<item>"), name, 40, now).filter((x) => x.url && Number.isFinite(x.t) && x.t <= now).flatMap((x) => { let url; try { url = clean(new URL(x.url, base), () => true); } catch { return []; }
    return [auto({ id: id16(url), provenance: "flux officiel", source: id, origin: new URL(base).hostname.split(".").slice(-2).join("."), url, publishedAt: x.t, assets: [...new Set([...assets, "Taux", ...topics(x.title)])], nature: /\b(interview|speech|remarks|opening statement|lecture|blog)\b/i.test(x.title) ? "opinion" : "fait", basis: "publication de l'institution", language: "en", summary: x.title.slice(0, 280) }, now, 3 * DAY)]; });
}
export function fromBluesky(j, handle, now) {
  return (j.feed ?? []).filter((x) => !x.reason && x.post?.author?.handle === handle && x.post.author.verification?.verifiedStatus === "valid").flatMap(({ post }) => { const t = Math.max(Date.parse(post.record?.createdAt), Date.parse(post.indexedAt)), title = String(post.record?.text ?? "").replace(/\s+/g, " ").trim(), k = post.uri?.match(/\/app\.bsky\.feed\.post\/(\w+)$/)?.[1], assets = topics(title); if (!title || !k || !(t <= now) || !assets.length) return [];
    const url = `https://bsky.app/profile/${handle}/post/${k}`; return [auto({ id: id16(url), provenance: "interface publique Bluesky", source: "bluesky", origin: handle, url, publishedAt: t, assets, nature: /\b(opinion|analysis|commentary|column|editorial)\b/i.test(title) ? "opinion" : "fait", basis: "titre d'agence, non vérifié", language: "en", summary: title.slice(0, 280) }, now, 12 * H)]; });
}
export async function readOpen(now, { text = fetchText, json = fetchJson } = {}) {
  const opt = { timeout: 8000 }, out = {}, items = [], one = async (id, f) => { try { const L = await f(); items.push(...L); out[id] = { status: "ok", n: L.length, lastAt: L.length ? Math.max(...L.map((x) => x.publishedAt)) : null }; } catch (e) { out[id] = { status: "manquant", reason: String(e?.message ?? e).replace(/https?:\S+/g, "").trim().slice(0, 80) }; } };
  await Promise.all([...FEEDS.map((F) => one(F[0], async () => fromFeed(await text(F[2], opt, 1), F, now))), ...AGENCIES.map((h) => one("bluesky:" + h, async () => fromBluesky(await json(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${h}&limit=30&filter=posts_no_replies`, opt, 1), h, now)))]);
  return { sources: out, items };
}
/* ---------- synthèse ---------- */
const words = (s) => new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{4,}/g) ?? []);
// Rapprochement par mots communs, entre éditeurs différents, à 12 h près : un indice, pas une vérification. Un même éditeur ne se confirme jamais.
export function corroboration(L) {
  const W = L.map((x) => words(x.summary)); return L.map((a, i) => { const by = new Set(); L.forEach((b, j) => { if (i === j || a.origin === b.origin || a.publishedAt === null || b.publishedAt === null || Math.abs(a.publishedAt - b.publishedAt) > 12 * H || !a.assets.some((k) => b.assets.includes(k))) return; let c = 0; for (const w of W[i]) if (W[j].has(w)) c++; if (c >= 3 && c / (W[i].size + W[j].size - c) >= 0.3) by.add(b.origin); }); return by.size; });
}
// État à l'instant `at` : seulement ce qui était déjà observé, pas encore expiré, hors essais.
export function notebook(records, at) {
  const seen = new Set(), live = records.filter((r) => r.type === "observation" && !r.test && r.observedAt <= at && r.expiresAt > at && (r.publishedAt === null || r.publishedAt <= r.observedAt) && !seen.has(r.id) && seen.add(r.id)), c = corroboration(live), n = (f) => live.filter(f).length, assets = {};
  live.forEach((x, i) => { for (const a of x.assets) { const o = (assets[a] ??= { faits: 0, opinions: 0, corroborés: 0, humaines: 0 }); o[x.nature === "fait" ? "faits" : "opinions"]++; if (c[i]) o.corroborés++; if (x.provenance === "humaine") o.humaines++; } });
  return { type: "carnet", at, entries: live.map((x, i) => [x.id, c[i]]), assets, provenance: { humaine: n((x) => x.provenance === "humaine"), "flux officiel": n((x) => x.provenance === "flux officiel"), bluesky: n((x) => x.provenance === "interface publique Bluesky") }, x: n((x) => x.source === "x" && x.provenance === "humaine") || "manquant", undated: n((x) => x.publishedAt === null) };
}
/* ---------- passage de 15 min ---------- */
export const TEMPLATE = `# Carnet de veille de Lin. Une ligne par lien, puis enregistrer : le collecteur la lit dans les 15 minutes.
# Seulement des pages publiques, avec un résumé dans tes mots. Rien de privé, rien de copié d'un compte privé.
#
# lien | actif | fait ou opinion | langue | résumé | publié (UTC, facultatif) | durée en heures (facultatif, 24 par défaut)
#
# Exemple (les lignes qui commencent par # sont ignorées) :
# https://x.com/compte/status/1234567890123456789 | BTC | opinion | en | pense que le bitcoin va monter avant la fin de semaine
#
# Lien X : l'heure de publication est lue dans le lien. Ligne refusée : la raison est écrite dans a-corriger.txt.
`;
export async function watchPass(dir, { now = Date.now(), read = readOpen, minGapMin = 10, test = false, open = true } = {}) {
  await mkdir(dir, { recursive: true }); const RAW = path.join(dir, "observations.jsonl"), SYN = path.join(dir, "carnets.jsonl"), BOX = path.join(dir, "a-ajouter.txt");
  return withLock(RAW, async () => {
    let raw = await readLog(RAW); const syn = await readLog(SYN); let box = await readFile(BOX, "utf8").catch(() => null); if (box === null) await writeFile(BOX, (box = TEMPLATE), { flag: "wx" });
    const ids = new Set(raw.records.filter((r) => r.type === "observation").map((r) => r.id)), done = new Map(raw.records.filter((r) => r.line).map((r) => [r.line, r])), add = [], refus = [];
    box.replace(/^\ufeff/, "").split(/\r?\n/).forEach((l, i) => { const t = l.trim(); if (!t || t.startsWith("#")) return; const line = sha256(t), old = done.get(line); if (old) { if (old.type === "refus") refus.push([i + 1, old.reason]); return; } let r; try { r = { ...humanLine(t, now, { test }), line }; if (ids.has(r.id)) r = { type: "refus", at: now, line, reason: "déjà dans le carnet" }; else ids.add(r.id); } catch (e) { r = { type: "refus", at: now, line, reason: e.message }; } done.set(line, r); add.push(r); if (r.type === "refus") refus.push([i + 1, r.reason]); });
    const last = raw.records.findLast((r) => r.type === "lecture"), due = open && (!last || now - last.at >= minGapMin * 60e3); let sources = null;
    if (due) { const r = await read(now); sources = r.sources; for (const x of r.items) if (!ids.has(x.id) && x.expiresAt > now) { ids.add(x.id); add.push(x); } add.push({ type: "lecture", at: now, sources }); }
    if (add.length) raw = await append(RAW, add);
    await writeFile(path.join(dir, "a-corriger.txt"), refus.length ? "Lignes de a-ajouter.txt non prises. Corrige la ligne et enregistre.\n" + refus.map(([n, r]) => `ligne ${n} : ${r}`).join("\n") + "\n" : "Rien à corriger.\n");
    if (!due && !add.length) return { skipped: "lecture récente", seq: raw.seq };
    const at = Math.max(now, Date.now()), book = notebook(raw.records, at); await append(SYN, [{ ...book, through: raw.head }]);
    return { nouvelles: add.filter((r) => r.type === "observation").length, humaines: add.filter((r) => r.provenance === "humaine").length, refusées: add.filter((r) => r.type === "refus").length, vivantes: book.entries.length, x: book.x, sources: sources && `${Object.values(sources).filter((s) => s.status === "ok").length} sur ${Object.keys(sources).length}`, carnet: syn.seq + 1 };
  });
}
// Carnet scellé le plus récent avant un instant donné, avec ses textes : ce qu'un décideur H4 pourrait lire, jamais ce qui a suivi.
export async function notebookFor(dir, at, maxAgeMin = 30) {
  const raw = await readLog(path.join(dir, "observations.jsonl")), syn = await readLog(path.join(dir, "carnets.jsonl")), c = syn.records.findLast((r) => r.at <= at); if (!c || at - c.at > maxAgeMin * 60e3) return { status: "périmé", at: c?.at ?? null };
  const by = new Map(raw.records.filter((r) => r.type === "observation").map((r) => [r.id, r])); return { status: "ok", at: c.at, hash: c.hash, x: c.x, items: c.entries.map(([id, n]) => ({ ...by.get(id), corroboration: n })).sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)) };
}
