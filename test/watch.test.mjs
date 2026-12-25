import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, appendFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { link, humanLine, fromFeed, fromBluesky, corroboration, notebook, watchPass, notebookFor } from "../lib/research/watch.mjs";
import { breakeven, proposal, portfolio } from "../lib/research/h4.mjs";
import { readLog } from "../lib/research/sealed_log.mjs";
const NOW = Date.UTC(2026, 11, 24, 14), H = 3600e3, MIN = 60e3, idAt = (t) => String((BigInt(t) - 1288834974657n) << 22n), X = `https://x.com/compte_fictif/status/${idAt(NOW - H)}`, line = (o = {}) => { const d = { l: X, a: "BTC", n: "opinion", g: "en", s: "avis fictif pour le test", ...o }; return [d.l, d.a, d.n, d.g, d.s, ...(d.p !== undefined || d.h ? [d.p ?? ""] : []), ...(d.h ? [d.h] : [])].join(" | "); };
// Horloge figée à la date des exemples : le carnet est scellé à l'heure réelle, et ces exemples expirent après 24 heures.
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW })); afterEach(() => mock.timers.reset());
test("lien X : heure lue dans le numéro, suivi retiré, même post reconnu ; pages privées et formes inattendues refusées", () => {
  const a = link(X + "?s=20&t=abc"), b = link(X.replace("x.com", "twitter.com").replace("compte_fictif", "Autre") + "/photo/1"); assert.equal(a.publishedAt, NOW - H); assert.equal(a.url, X); assert.equal(a.key, b.key);
  for (const l of ["http://x.com/a/status/1234567890123456789", "https://x.com/a", "https://x.com/messages/1", "https://x.com/i/bookmarks", "https://t.me/+abc", "https://t.me/c/12/3", "https://discord.com/channels/1", "https://a:b@site.com/x", "https://127.0.0.1/x", "https://localhost/x", "https://site.com:8080/x", "javascript:alert(1)", "rien"]) assert.throws(() => link(l), Error, l);
  assert.equal(link("https://www.site.com/a/?id=3&utm_source=x").url, "https://www.site.com/a?id=3"); assert.equal(link("https://www.youtube.com/watch?v=abcdef123&t=4").url, "https://www.youtube.com/watch?v=abcdef123"); assert.equal(link("https://www.tiktok.com/@compte/video/12?lang=fr").origin, "tiktok.com:@compte");
});
test("ligne humaine : champs exigés, données personnelles et dates impossibles refusées", () => {
  const e = humanLine(line(), NOW); assert.deepEqual([e.source, e.provenance, e.nature, e.publishedAt, e.observedAt, e.expiresAt, e.test], ["x", "humaine", "opinion", NOW - H, NOW, NOW + 24 * H, false]); assert.equal(humanLine(line({ l: "https://site.com/a" }), NOW).publishedAt, null); assert.equal(humanLine(line({ l: "https://site.com/a", p: "2026-12-24 13:05", h: "48h" }), NOW).expiresAt, NOW + 48 * H);
  for (const o of [{ a: "" }, { n: "rumeur" }, { g: "xx" }, { s: "court" }, { s: "a".repeat(281) }, { s: "écrire à nom@site.com vite" }, { s: "portefeuille 0x" + "a".repeat(40) }, { s: "appelle le +33 6 12 34 56 78" }, { h: "400" }, { p: "2026-02-30 10:00", l: "https://site.com/a" }, { p: "2026-12-25 10:00", l: "https://site.com/a" }, { l: `https://x.com/a/status/${idAt(NOW + H)}` }]) assert.throws(() => humanLine(line(o), NOW), Error, JSON.stringify(o)); assert.throws(() => humanLine(X, NOW));
});
test("sources ouvertes : lien absolu, futur et compte non vérifié écartés, entretien classé opinion", () => {
  const xml = (t, d, l = "/a//b") => `<item><title>${t}</title><link>${l}</link><pubDate>${new Date(d).toUTCString()}</pubDate></item>`, F = ["ecb", "BCE", "https://www.ecb.europa.eu/rss/press.html", ["EUR"]], L = fromFeed(xml("Interview with a paper", NOW - H) + xml("Monetary policy decision", NOW - H, "/c") + xml("Later", NOW + H, "/d"), F, NOW);
  assert.deepEqual(L.map((x) => [x.nature, x.url]), [["opinion", "https://www.ecb.europa.eu/a/b"], ["fait", "https://www.ecb.europa.eu/c"]]);
  const post = (o = {}, v = "valid") => ({ feed: [{ post: { uri: "at://did/app.bsky.feed.post/abc", author: { handle: "reuters.com", verification: { verifiedStatus: v } }, indexedAt: new Date(NOW - H).toISOString(), record: { text: "Oil slips", createdAt: new Date(NOW - 2 * H).toISOString() }, ...o } }] }); assert.equal(fromBluesky(post(), "reuters.com", NOW)[0].publishedAt, NOW - H); assert.equal(fromBluesky(post({}, "none"), "reuters.com", NOW).length, 0); assert.equal(fromBluesky(post({ record: { text: "Team lineup change", createdAt: new Date(NOW).toISOString() } }), "reuters.com", NOW).length, 0);
});
test("rapprochement : éditeurs différents seulement ; le carnet ne contient ni futur, ni expiré, ni essai, ni texte", () => {
  const o = (id, origin, summary, x = {}) => ({ type: "observation", id, origin, source: "bluesky", provenance: "interface publique Bluesky", url: "u" + id, summary, assets: ["OIL"], nature: "fait", publishedAt: NOW - H, observedAt: NOW - 30 * MIN, expiresAt: NOW + H, test: false, ...x }), t = "Oil prices slip after Iran remarks", L = [o("1", "a", t), o("2", "a", t), o("3", "b", "Oil prices slip on Iran remarks"), o("4", "c", "Gold steady before holiday")]; assert.deepEqual(corroboration(L), [1, 1, 1, 0]); assert.deepEqual(corroboration([L[0], { ...L[2], publishedAt: NOW - 20 * H }]), [0, 0]);
  const c = notebook([...L, o("5", "d", t, { observedAt: NOW + 1 }), o("6", "e", t, { expiresAt: NOW }), o("7", "f", t, { test: true }), o("1", "a", t)], NOW); assert.deepEqual(c.entries.map((x) => x[0]), ["1", "2", "3", "4"]); assert.equal(c.x, "manquant"); assert.doesNotMatch(JSON.stringify(c), /slip|"u1"/);
  assert.equal(notebook([o("8", "x:a", t, { source: "x", provenance: "humaine" })], NOW).x, 1); assert.equal(notebook([o("9", "x:a", t, { source: "x" })], NOW).x, "manquant");
});
test("passage : ajout seul, doublon et refus expliqués une fois, fichier de Lin jamais modifié, carnet lisible à sa date", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "harpoon-veille-")), dir = path.join(root, "veille"), box = path.join(dir, "a-ajouter.txt"), read = async (now) => ({ sources: { fed: { status: "ok", n: 0 } }, items: [] }), go = (now, o = {}) => watchPass(dir, { now, read, ...o });
  try {
    assert.equal((await go(NOW)).x, "manquant"); appendFileSync(box, `${line()}\n${line({ s: "le même post, relu une autre fois" })}\n${line({ n: "?" })}\n`); const mine = readFileSync(box, "utf8"), raw = path.join(dir, "observations.jsonl"), before = readFileSync(raw, "utf8");
    const r = await go(NOW + 15 * MIN); assert.deepEqual([r.humaines, r.refusées, r.x], [1, 2, 1]); assert.equal(readFileSync(box, "utf8"), mine); assert.ok(readFileSync(raw, "utf8").startsWith(before)); assert.match(readFileSync(path.join(dir, "a-corriger.txt"), "utf8"), /ligne \d+ : déjà dans le carnet[\s\S]*ligne \d+ : écrire/);
    const n = (await readLog(raw)).seq; assert.match((await go(NOW + 16 * MIN)).skipped, /récente/); assert.equal((await readLog(raw)).seq, n); assert.equal((await go(NOW + 30 * MIN)).nouvelles, 0);
    const past = await notebookFor(dir, NOW + 1); assert.ok(past.status === "périmé" || past.items.length === 0); assert.ok(readdirSync(dir).every((f) => !f.endsWith(".lock")));
    writeFileSync(raw, readFileSync(raw, "utf8").replace('"seq":0', '"seq":9')); await assert.rejects(go(NOW + 60 * MIN), /chaîne rompue/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("H4 : seuil de rentabilité par régime, refus sans données, proposition sans position ni coût", () => {
  const T = breakeven({ calme: Array(40).fill(30), agité: Array(40).fill(-100), court: [50], muet: undefined, sansCoût: Array(40).fill(50) }, { calme: 6, agité: 8, court: 6, muet: 6 }); assert.ok(Math.abs(T.calme.edge - 0.2) < 1e-12 && Math.abs(T.agité.edge - 0.08) < 1e-12); assert.deepEqual([T.court, T.muet, T.sansCoût], [null, null, null]);
  const p = proposal({ slot: 1, at: 2, pUp: 0.62, evidence: ["a"], carnet: "h", position: 1, cost: 2 }); assert.deepEqual(Object.keys(p), ["type", "slot", "at", "pUp", "evidence", "carnet"]); assert.deepEqual([portfolio(p, { regime: "calme", table: T }).target, portfolio(p, { regime: "agité", table: T }).target, portfolio({ ...p, pUp: 0.3 }, { regime: "agité", table: T }).target, portfolio(p, { regime: "court", table: T }).target, portfolio(p, {}).target], [0, 0.5, -0.5, null, null]); assert.throws(() => proposal({ slot: 1, at: 2, pUp: NaN, evidence: [], carnet: "h" }));
});
