// Laboratoire prospectif : journal inaltérable, décisions causales, exécution au relevé suivant, témoins, refus d'un petit échantillon.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseLog, readLog, append, withLock, canon } from "../lib/research/sealed_log.mjs";
import { socialItem, cohortNet, decide, schedule, replay, evaluate, validDays, walk, slotOf } from "../lib/research/agentic_lab.mjs";
const H = 3600e3, MIN = 60e3, DAY = 24 * H, T0 = Date.UTC(2026, 0, 5), SPEC = { ...JSON.parse(await readFile(new URL("../docs/research/agentic_h1.json", import.meta.url), "utf8")), startAt: T0 };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`), book = (px, d = 1) => ({ status: "ok", bids: [[px - d, 1e6]], asks: [[px + d, 1e6]] });
// px(t) : prix à l'instant t ; relevés toutes les `step` minutes, à +5 min
function world(px, { days = 3, step = 30, skip = () => false, rate = 0 } = {}) {
  const out = []; let known = T0 - 200 * H, paid = T0;
  for (let t = T0 + 5 * MIN; t < T0 + days * DAY + 10 * MIN; t += step * MIN) {
    if (skip(t)) continue; const c = [], f = [];
    for (; known + H <= t; known += H) c.push([known, 0, 0, 0, px(known + H), 1]);
    for (; paid <= t; paid += H) f.push([paid, rate]);
    out.push({ type: "tick", receivedAt: t, market: { BTC: book(px(t)) }, candles: { BTC: c }, fundings: { BTC: f } });
  }
  return out;
}
const wave = (t) => 100000 * Math.exp(0.05 * Math.sin((t - T0) / (3 * DAY)) + 0.004 * Math.sin((t - T0) / (1.7 * H)));

test("journal : chaîne vérifiée, modification, retrait et réécriture détectés ; un seul écrivain", async (t) => {
  const d = await mkdtemp(join(tmpdir(), "harpoon-journal-")), f = join(d, "j.jsonl"); t.after(() => rm(d, { recursive: true, force: true }));
  await append(f, [{ a: 1 }, { b: { z: 1, y: 2 } }]); const first = await readFile(f, "utf8"); const l = await append(f, [{ c: 3 }]);
  assert.equal(l.seq, 3); const text = await readFile(f, "utf8"); assert.ok(text.startsWith(first)); assert.equal(parseLog(text).head, l.head);
  const L = text.trim().split("\n"); for (const bad of [text.replace('"a":1', '"a":2'), [L[0], L[2]].join("\n") + "\n", [L[1], L[0], L[2]].join("\n") + "\n"]) assert.throws(() => parseLog(bad), /chaîne rompue/);
  await withLock(f, async () => { await assert.rejects(withLock(f, async () => {}), /verrouillé/); });
});
test("journal : écriture coupée gardée telle quelle, suivie d'une rupture ; ligne abîmée ailleurs refusée", async (t) => {
  const d = await mkdtemp(join(tmpdir(), "harpoon-rupture-")), f = join(d, "j.jsonl"); t.after(() => rm(d, { recursive: true, force: true }));
  await append(f, [{ a: 1 }]); await appendFile(f, '{"a":2,"se'); assert.ok((await readLog(f)).torn);
  await append(f, [{ a: 3 }]); const l = await readLog(f); assert.deepEqual([l.records.map((r) => r.type ?? r.a), l.torn], [[1, "rupture", 3], null]); assert.ok((await readFile(f, "utf8")).includes('{"a":2,"se\n'));
  const L = (await readFile(f, "utf8")).split("\n"); L.splice(1, 1, "autre"); await writeFile(f, L.join("\n")); await assert.rejects(readLog(f), /chaîne rompue/);
});
test("décision : aucune donnée postérieure ; changer le futur ne change aucune décision passée", () => {
  const a = world(wave), cut = 60, b = world((t) => (t > a[cut].receivedAt ? wave(t) * 2 : wave(t)));
  const f = (w) => schedule(w, SPEC).filter((d) => d.i <= cut); assert.ok(f(a).length > 5 && f(a).some((d) => d.target)); assert.deepEqual(f(a), f(b)); assert.deepEqual(schedule(a.slice(0, cut + 1), SPEC), f(a));
  // bougie encore ouverte ou reçue plus tard que son heure : ignorée
  const early = structuredClone(a); early[0].candles.BTC.push([T0, 0, 0, 0, 1, 1]); assert.deepEqual(schedule(early, SPEC)[0], schedule(a, SPEC)[0]);
});
test("maintien explicite : retard, bougie manquante, marché illisible ; une seule décision par créneau", () => {
  const late = schedule(world(wave, { skip: (t) => t % (4 * H) < 40 * MIN }), SPEC); assert.ok(late.length && late.every((d) => d.target === null && d.why === "retard"));
  const hole = world(wave); hole[0].candles.BTC.splice(150, 1); assert.equal(schedule(hole, SPEC)[0].why, "bougie manquante");
  const blind = world(wave); blind[0].market.BTC = { status: "périmé" }; const s = schedule(blind, SPEC); assert.equal(s[0].why, "marché illisible"); assert.equal(new Set(s.map((d) => d.slot)).size, s.length);
  assert.deepEqual(schedule(world(wave), { ...SPEC, startAt: T0 + DAY })[0].slot, T0 + DAY); assert.equal(slotOf(T0 + 7.9 * H, SPEC), T0 + 4 * H);
});
test("signal : hausse nette achat, baisse nette vente, faible : liquidités", () => {
  const by = (f) => new Map(Array.from({ length: 169 }, (_, i) => [T0 - (i + 1) * H, f(i)])), n = (i) => (i % 2 ? 1.001 : 1), at = (f) => decide(by(f), T0, T0 + MIN, SPEC).target;
  assert.deepEqual([at((i) => 100 * n(i) * (i < 24 ? 1.05 : 1)), at((i) => 100 * n(i) * (i < 24 ? 0.95 : 1)), at((i) => 100 * n(i))], [0.5, -0.5, 0]);
});
test("exécution : carnet du relevé suivant, frais, écart et financement ; coûts doublés ; ordre expiré après un trou", () => {
  const w = world((t) => (t < T0 + 20 * MIN ? 100 : 110), { days: 1, rate: 0.001 }), s = { ...SPEC, takerFee: 0.001 }, one = [{ i: 0, target: 0.5 }];
  w.forEach((r) => (r.fundings.BTC = [])); const x = replay(w, one, s), q = 5000 / 110; near(x.qty, q); near(x.fees, Math.round(q * 111 * 0.001 * 100) / 100); near(x.slippage, Math.round(q * 100) / 100);
  near(replay(w, one, s, { costs: 2 }).fees, Math.round(q * 112 * 0.002 * 100) / 100); assert.equal(x.equity[0].e, 10000);
  w[5].fundings.BTC = [[w[0].receivedAt, 0.5], [w[4].receivedAt, 0.001]]; near(replay(w, one, s).funding, Math.round(q * 110 * 0.001 * 100) / 100);   // réglé avant l'achat : rien
  const gap = replay([w[0], ...w.slice(4)], one, s); assert.deepEqual([gap.fills, gap.expired], [0, 1]);
  const ruin = replay(world((t) => (t < T0 + 2 * H ? 100 : t < T0 + 4 * H ? 400 : 100), { days: 1 }), [{ i: 0, target: -0.5 }, { i: 12, target: 0.5 }], s); assert.ok(ruin.ruined && ruin.qty === 0 && ruin.equity.at(-1).e === 0 && ruin.fills === 1);
  assert.equal(walk([[100, 1], [101, 1]], 3), null); near(walk([[100, 1], [101, 1]], 2), 100.5);
});
test("jours valides : trou de plus d'une heure écarte le jour, sans regarder les prix", () => {
  const d = (o) => validDays(world(wave, o), SPEC).map((x) => (x - T0) / DAY); assert.deepEqual(d({}), [1, 2]); assert.deepEqual(d({ skip: (t) => t > T0 + 30 * H && t < T0 + 32 * H }), [2]);
});
test("évaluation : petit échantillon refusé ; témoins et ablations présents ; signal inversé opposé ; rien n'est promu", () => {
  const e = evaluate(world(wave), SPEC); assert.equal(e.verdict, "insuffisant"); assert.equal(e.costs["×1"].pass, false); assert.equal(e.costs["×1"].shiftP, null);
  for (const n of ["liquidités", "toujours acheteur", "acheteur aux mêmes heures", "signal inversé", "tendance 4 h acheteur ou liquidités", "ablation : sans zone neutre", "ablation : sans vente"]) assert.ok(n in e.costs["×1"].netUsd, n);
  assert.equal(e.costs["×1"].netUsd["liquidités"], 0); assert.ok(e.costs["×2"].netUsd.H1 < e.costs["×1"].netUsd.H1);
});
test("évaluation : tendance plantée reconnue, marche sans signal jamais « à répliquer »", () => {
  const spec = { ...SPEC, windowDays: 20, minWindows: 3 }, rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const path = (seed, edge) => { const u = rng(seed), P = [Math.log(1e5)]; let dir = 1; for (let i = 1; i < 75 * 24; i++) { if (u() < 1 / 72) dir = -dir; P.push(P[i - 1] + 0.004 * (Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) + edge * dir)); } return (t) => Math.exp(P[Math.max(0, Math.min(P.length - 1, Math.floor((t - T0) / H) + 205))]); };
  assert.equal(evaluate(world(path(1, 0.4), { days: 62 }), spec).verdict, "à répliquer sur ETH");
  for (let s = 1; s <= 6; s++) assert.notEqual(evaluate(world(path(s, 0), { days: 62 }), spec).verdict, "à répliquer sur ETH");
});
test("post social : trois heures distinctes, futur refusé ; comptes illisibles jamais comptés sans position", () => {
  const p = { id: 1, publishedAt: 5, engagement: { likes: 3, observedAt: 9 } }; assert.deepEqual(socialItem(p, 10), { id: "1", publishedAt: 5, firstSeen: 10, engagement: p.engagement }); assert.equal(socialItem(p, 20, { 1: 10 }).firstSeen, 10);
  assert.equal(socialItem({ ...p, publishedAt: 11 }, 10), null); assert.equal(socialItem({ ...p, engagement: { likes: 3, observedAt: 12 } }, 10).engagement, null); assert.equal(socialItem({ id: 2 }, 10).publishedAt, null);
  const e = (usd) => ({ complete: true, risks: usd ? { BTC: { usd } } : {} }); assert.deepEqual(cohortNet([e(100), e(-40), e(0), null, { complete: false, risks: {} }], ["BTC"]), { accounts: 5, known: 3, unknown: 2, net: { BTC: { usd: 60, long: 1, short: 1, flat: 1 } } });
});
test("pré-enregistrement : paramètres figés, aucun appel de modèle", () => { assert.equal(SPEC.modelCallsPerDay, 0); assert.equal(SPEC.alpha, 0.05 / (SPEC.rank * (SPEC.rank + 1))); assert.equal(canon({ b: 1, a: 2 }), '{"a":2,"b":1}'); });
