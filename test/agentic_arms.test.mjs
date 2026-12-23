import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketBlock, officialBlock, socialBlock, question, armTarget, armRefusal, armSchedule, outcome, evaluateArms } from "../lib/research/agentic_arms.mjs";
import { collectSources, seenIds, registryStatus, items, perps, posts, vintage, REGISTRY } from "../lib/research/source_registry.mjs";
import { sha256 } from "../lib/research/sealed_log.mjs";
const H = 3600e3, MIN = 60e3, DAY = 24 * H, T0 = Date.UTC(2026, 0, 12), SPEC = { ...JSON.parse(readFileSync(new URL("../docs/research/agentic_h3.json", import.meta.url), "utf8")), startAt: T0 };
function world(days, px = () => 1e5) {
  const out = [], hist = Array.from({ length: 200 }, (_, i) => { const t = T0 - (200 - i) * H; return [t, 1, 1, 1, px(t + H), 1]; });
  for (let t = T0 + 5 * MIN; t < T0 + days * DAY + 20 * MIN; t += 15 * MIN) { const m = { status: "ok", receivedAt: t, fundingNow: "0.00001", bids: [[px(t) - 1, 1e6]], asks: [[px(t) + 1, 1e6]] }, h = Math.floor(t / H) * H, k = !out.length ? hist : t - h < 15 * MIN ? [[h - H, 1, 1, 1, px(h), 1]] : []; out.push({ type: "tick", receivedAt: t, market: { BTC: m, ETH: m }, candles: { BTC: k, ETH: k }, fundings: {}, macro: {} }); }
  return out;
}
const off = (t) => ({ type: "sources", receivedAt: t, sources: Object.fromEntries(["fed", "ecb", "boj", "bok"].map((k) => [k, { status: "ok", observedAt: t, items: [{ id: k + t, src: k, publishedAt: t - H, firstSeen: t, title: "communiqué " + k }] }])) });
const state = (t, n = 12) => ({ x: { social: { at: t, items: [...Array.from({ length: n }, (_, i) => ({ title: "message " + i, t: t - i * MIN, src: "tg", assets: ["BTC"] })), { title: "futur", t: t + 1, assets: ["BTC"] }] } } });
const pack = (w, slot, st) => { const now = slot + 6 * MIN; return { type: "arm_pack", hash: "p" + slot, slot, receivedAt: now, blocks: { marche: marketBlock(w, now, SPEC), officiel: officialBlock([off(slot + MIN)], now, SPEC), reseaux: socialBlock(st ?? state(now), now, SPEC) } }; };
const r1 = (x) => Math.round(x * 100) / 100, dec = (p, arm, pUp, o = {}) => { const q = question(arm, p, SPEC); return { type: "arm_decision", hypothesis: SPEC.id, slot: p.slot, arm, at: p.slot + 8 * MIN, pack: p.hash, inputHash: q.text && sha256(q.text), pUp, score: r1(2 * pUp - 1), target: armTarget(r1(2 * pUp - 1), SPEC), rationale: "raison", ...o }; };
test("plan 2 x 2 : les quatre bras partagent consigne et chiffres, seul leur bloc change, aucun texte futur", () => {
  const p = pack(world(1), T0), q = Object.fromEntries(Object.keys(SPEC.arms).map((a) => [a, question(a, p, SPEC).text])); for (const a in q) assert.ok(q[a].startsWith(q.chiffres), a);
  const O = q.officiel.slice(q.chiffres.length), S = q.reseaux.slice(q.chiffres.length); assert.equal(q.ensemble, q.chiffres + O + S); assert.match(O, /communiqué fed/); assert.doesNotMatch(O, /message/); assert.match(S, /message 3/); assert.doesNotMatch(S, /communiqué/); assert.doesNotMatch(q.ensemble, /futur/); assert.doesNotMatch(q.chiffres, /202\d/);
});
test("source absente : bras indisponible, jamais neutre ni chiffré ; les autres bras continuent", () => {
  const w = world(1), p = pack(w, T0, state(T0 - 5 * H)); assert.match(question("reseaux", p, SPEC).unavailable, /reseaux/); assert.match(question("ensemble", p, SPEC).unavailable, /reseaux/); assert.ok(question("officiel", p, SPEC).text);
  const d = { ...dec(p, "chiffres", 0.5), arm: "reseaux", inputHash: undefined }; assert.match(armRefusal(d, [p], [], SPEC), /requis/); assert.equal(armRefusal({ ...d, pUp: null, score: null, target: null, unavailable: "x" }, [p], [], SPEC), null); assert.match(armRefusal({ ...d, unavailable: "x" }, [p], [], SPEC), /chiffré/);
  const few = officialBlock([{ ...off(T0), sources: { fed: off(T0).sources.fed } }], T0 + MIN, SPEC); assert.equal(few.status, "insuffisant"); assert.equal(officialBlock([off(T0 + H)], T0, SPEC).items.length, 0);
  assert.equal(marketBlock(w, T0 + 5 * DAY, SPEC).status, "périmé"); assert.equal(marketBlock([{ ...w[0], candles: { BTC: [], ETH: [] } }], T0 + 6 * MIN, SPEC).status, "incomplet");
});
test("décision refusée : retard, doublon, question ou cible altérée, réponse hors bornes", () => {
  const p = pack(world(1), T0), no = (d, pr = []) => armRefusal(d, [p], pr, SPEC), g = dec(p, "chiffres", 0.8); assert.equal(no(g), null); assert.match(no({ ...g, at: T0 + 31 * MIN }), /retard/); assert.match(no({ ...g, at: T0 + MIN }), /postérieur/); assert.match(no(g, [g]), /déjà/); assert.match(no({ ...g, inputHash: "x" }), /question/); assert.match(no({ ...g, target: -0.5 }), /règle/);
  for (const v of [2, NaN, "1"]) assert.match(no({ ...g, pUp: v }), /invalide/); assert.match(no({ ...g, score: 3 }), /invalide/); assert.match(no({ ...g, arm: "toString" }), /inconnu/); assert.deepEqual([0.3, 0.29, 0, -0.29, -0.3].map((x) => armTarget(x, SPEC)), [0.5, 0, 0, 0, -0.5]);
});
test("mesures : Brier, décisions changées et interaction connues d'avance ; futur sans effet ; verdict insuffisant", () => {
  const up = (t) => (Math.floor((t - T0) / DAY) % 2 ? -1 : 1), px = (t) => 1e5 * (1 + 0.02 * (up(t) > 0 ? ((t - T0) % DAY) / DAY : 1 - ((t - T0) % DAY) / DAY)), w = world(4, px), R = [];
  for (let s = T0; s < T0 + 4 * DAY; s += 4 * H) { const p = pack(w, s), good = up(s) > 0 ? 0.9 : 0.1; R.push(p, dec(p, "chiffres", 0.5), dec(p, "officiel", good), dec(p, "reseaux", 0.5), dec(p, "ensemble", good)); }
  const e = evaluateArms(w, R, SPEC), n = e.costs["×1"].netUsd; assert.equal(e.arms.chiffres.brier, 0.25); assert.ok(e.arms.officiel.brierVsNumbers < -0.1); assert.equal(e.arms.officiel.changedPct, 100); assert.equal(e.arms.reseaux.changedPct, 0); assert.ok(Math.abs(e.costs["×1"].interactionBp) < 1e-9);
  assert.ok(n.officiel > 0 && n.chiffres === 0 && n["officiel, inversé"] < 0 && e.costs["×2"].netUsd.officiel < n.officiel); assert.deepEqual(e.verdict, { officiel: "insuffisant", reseaux: "insuffisant", ensemble: "insuffisant" });
  assert.deepEqual(armSchedule(w.slice(0, 40), R, SPEC, "officiel").slice(0, 2), armSchedule(w, R, SPEC, "officiel").slice(0, 2)); assert.equal(outcome(w.filter((t) => t.receivedAt < T0 + H || t.receivedAt > T0 + 6 * H), { at: T0 + 8 * MIN }, SPEC), null);
});
test("registre : panne isolée, première lecture conservée, titre futur écarté, absente jamais reçue", async () => {
  let t = T0; const reg = [{ market: "m", mode: "", sources: [{ id: "a", label: "A", read: async (now) => ({ items: [{ id: "1", src: "a", publishedAt: now, title: "secret" }] }) }, { id: "b", label: "B", read: async () => { throw new Error("HTTP 403 https://x.y/z"); } }, { id: "c", label: "C", missing: "refusé" }] }], o = { registry: reg, clock: () => t };
  const r1 = await collectSources(new Set(), o); t += H; const r2 = await collectSources(seenIds([r1]), o); assert.equal(r1.sources.a.items.length, 1); assert.equal(r2.sources.a.items.length, 0); assert.doesNotMatch(r1.sources.b.reason, /http/);
  const S = registryStatus([r1, r2], {}, reg)[0].sources; assert.deepEqual(S.map((x) => x.status), ["ok", "manquant", "manquant"]); assert.deepEqual([S[0].firstAt, S[0].observedAt, S[1].firstAt], [T0, T0 + H, null]); assert.doesNotMatch(JSON.stringify(S), /secret/); assert.equal(registryStatus([], {}, reg)[0].sources[0].status, "en attente");
  const x = `<item name="z"><title>T</title><pubDate>${new Date(T0 - H).toUTCString()}</pubDate></item><item><title>F</title><pubDate>${new Date(T0 + H).toUTCString()}</pubDate></item>`; assert.deepEqual(items(x, "s", T0).map((i) => i.title), ["T"]);
  assert.throws(() => perps([{ universe: [{ name: "xyz:GOLD" }] }, [{ impactPxs: null }]])); assert.throws(() => vintage("d,v\n2026-01-01,.", "Z")); assert.equal(new Set(REGISTRY.flatMap((g) => g.sources.map((s) => s.id))).size, REGISTRY.flatMap((g) => g.sources).length);
});
test("Bluesky : compte non vérifié, repost et futur écartés ; heure d'indexation retenue ; hors des blocs de H3", () => {
  const iso = (t) => new Date(t).toISOString(), p = (o = {}, a = {}, r) => ({ ...(r ? { reason: {} } : {}), post: { uri: "u" + JSON.stringify([o, a]), indexedAt: iso(T0), author: { handle: "reuters.com", verification: { verifiedStatus: "valid" }, ...a }, record: { text: "titre", createdAt: iso(T0 - DAY) }, ...o } });
  const L = posts({ feed: [p(), p({}, {}, true), p({}, { verification: undefined }), p({}, { handle: "faux.com" }), p({ indexedAt: iso(T0 + 2 * H) }), p({ indexedAt: undefined }), p({ record: { text: " ", createdAt: iso(T0) } })] }, "reuters.com", T0 + H); assert.equal(L.length, 1); assert.equal(L[0].publishedAt, T0); assert.deepEqual(posts({}, "reuters.com", T0), []); assert.ok(!SPEC.official.sources.includes("bluesky"));
});
test("la sortie du relevé ne montre ni score ni cible de H3 avant la décision de H2", () => {
  const src = readFileSync(new URL("../scripts/agentic_lab.mjs", import.meta.url), "utf8"), line = src.split("\n").find((l) => l.includes("bras: Object.fromEntries")); assert.match(line, /répondu: true/); assert.doesNotMatch(line, /d\.(score|pUp|target|rationale|factors)/);
});
