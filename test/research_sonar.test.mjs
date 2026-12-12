// SONAR v2 de bout en bout sur un state synthétique : échelles à l'instant T (synchronisme, spread manquant), publication
// horaire (sonarScan), banc hors échantillon (scripts/research_sonar.mjs) reproductible, paire dominée plantée retrouvée,
// fausse paire asynchrone écartée.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { oneTouch } from "../lib/barrier_edge.mjs";
import { sonarContext, laddersAt, sonarScan, SONAR_CFG } from "../lib/paper/sonar_scan.mjs";
import { prepareResearchData } from "../lib/research_data.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const H = 3600e3, YEAR = 365 * 86400e3, t0 = Date.UTC(2026, 10, 1), N = 41 * 24;
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296; }; };
// semaine 1 : aucun spread relevé ; semaine 2 : relevé asynchrone piégé ; semaine 3 : paire dominée plantée
const WEEKS = [["2026-11-23", "November 16-22"], ["2026-11-30", "November 23-29"], ["2026-12-07", "November 30-December 6"]];
const PLANT = Date.parse("2026-12-03T12:00:00Z"), ASYNC = Date.parse("2026-11-26T12:00:00Z");

function fixture() {
  const u = rng(42), g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()), series = {};
  for (const [k, S0, vol] of [["BTC", 90000, 0.5], ["ETH", 3000, 0.6]]) {
    const s = { t: [], c: [], h: [], l: [], funding: [] }; let p = S0;
    for (let i = 0; i < N; i++) { const q = p * Math.exp((vol / Math.sqrt(8760)) * g()); s.t.push(t0 + i * H); s.c.push(q); s.h.push(Math.max(p, q) * 1.001); s.l.push(Math.min(p, q) * 0.999); s.funding.push(1e-5); p = q; }
    series[k] = s;
  }
  const B = series.BTC, idx = (T) => Math.floor((T - t0) / H), pm = {}, markets = {}, levels = {};
  WEEKS.forEach(([endDate, label], w) => {
    const end = Date.parse(endDate + "T05:00:00Z"), start = end - 7 * 86400e3, S0 = B.c[idx(start)];
    levels[w] = [0.99, 0.97, 0.95, 0.93].map((m) => Math.round((S0 * m) / 100) * 100);
    levels[w].forEach((lvl, r) => {
      const cid = `0x${w}${r}`.padEnd(66, "a"), pts = [], spr = [];
      for (let T = start; T < end; T += H) {
        const i = idx(T) - 1; if (i < 1) continue;
        const hit = B.l.slice(idx(start), i + 1).some((x) => x <= lvl);
        let p = hit ? 0.995 : Math.min(0.99, Math.max(0.003, oneTouch({ S: B.c[i], B: lvl, sigma: 0.5, T: (end - T) / YEAR, mu: 0 }) + 0.002 * g()));
        let at = T + 10 * 60e3;
        if (w === 1 && r === 3 && T === ASYNC) at = T - 40 * 60e3;                                                       // relevé 50 min plus ancien
        pts.push([at, +p.toFixed(4)]);
        if (w > 0) spr.push([T + 5 * 60e3, 0.01]);
      }
      pm[`${cid}|Yes`] = { cid, outcome: "Yes", title: `Will Bitcoin dip to $${lvl.toLocaleString("en-US")} ${label}?`, token: "1", coin: "BTC", view: 1, pts, spr };
      markets[cid] = { title: pm[`${cid}|Yes`].title, endDate };
    });
  });
  // paire dominée plantée (semaine 3, 03/12 12:10) : barreau interne à 0,30, barreau suivant (plus loin) à 0,36
  const inner = pm[`0x20`.padEnd(66, "a") + "|Yes"], outer = pm[`0x21`.padEnd(66, "a") + "|Yes"];
  const k = inner.pts.findIndex((p) => p[0] === PLANT + 10 * 60e3);
  inner.pts[k][1] = 0.3; outer.pts[k][1] = 0.36;
  return { pmh: { version: 1, updatedAt: new Date(t0 + N * H).toISOString(), pm }, mkts: markets, lm: { series }, levels };
}
function writeState(dir, F) {
  mkdirSync(path.join(dir, "paper"), { recursive: true });
  writeFileSync(path.join(dir, "paper", "pm_history.json"), JSON.stringify(F.pmh));
  writeFileSync(path.join(dir, "paper", "pm_markets.json"), JSON.stringify(F.mkts));
  writeFileSync(path.join(dir, "paper", "league_market.json"), JSON.stringify(F.lm));
}

test("échelles à l'instant T : synchronisme des relevés, barreaux sans spread écartés ou imputés, côté et tri", () => {
  const F = fixture(), DS = prepareResearchData(F), ctx = sonarContext({ contracts: DS.contracts, bars: DS.bars, tools: DS });
  assert.equal(ctx.contracts.length, 12);
  const at = (T, o) => laddersAt(ctx, T + 30 * 60e3, o).filter((l) => l.asset === "BTC" && l.side === "lower");
  const plant = at(PLANT).find((l) => l.end === Date.parse("2026-12-07T05:00:00Z"));
  assert.ok(plant && plant.rungs.length >= 3);
  assert.ok(plant.rungs.every((r, i, a) => i === 0 || r.x > a[i - 1].x));                     // tri par distance
  assert.ok(plant.rungs.every((r) => r.spr === 0.01 && !r.imputed));
  const asyncL = at(ASYNC).find((l) => l.end === Date.parse("2026-11-30T05:00:00Z"));
  assert.ok(!(asyncL?.rungs ?? []).some((r) => r.barrier === F.levels[1][3]), "barreau asynchrone écarté (ici l'échelle tombe sous 2 barreaux)");
  const loose = at(ASYNC, { cfg: { ...SONAR_CFG, syncWindow: Infinity } }).find((l) => l.end === Date.parse("2026-11-30T05:00:00Z"));
  assert.ok(loose.rungs.some((r) => r.barrier === F.levels[1][3]), "sans fenêtre de synchronisme, il reviendrait");
  const w1 = Date.parse("2026-11-19T12:00:00Z");
  assert.equal(at(w1).filter((l) => l.end === Date.parse("2026-11-23T05:00:00Z")).length, 0);   // semaine 1 : pas de spread relevé
  const imp = at(w1, { imputeSpr: 0.04 }).find((l) => l.end === Date.parse("2026-11-23T05:00:00Z"));
  assert.ok(imp.rungs.every((r) => r.imputed && r.spr === 0.04));
});

test("publication horaire sonarScan : échelles actives, enveloppe décroissante, paires, trajectoire β̂ compacte", () => {
  const F = fixture();
  const out = sonarScan({ pmHistory: F.pmh, pmMarkets: F.mkts, series: F.lm.series, now: PLANT + 30 * 60e3 });
  assert.equal(out.version, 1); assert.match(out.model, /Kou-Wang/);
  const L = out.ladders.find((l) => l.end === "2026-12-07T05:00:00.000Z");
  assert.ok(L.rungs.length >= 3 && L.envelope.length === 16 && L.kou);
  assert.ok(L.envelope.every((e, i, a) => e.lo <= e.mid + 1e-4 && e.mid <= e.hi + 1e-4 && (i === 0 || e.mid <= a[i - 1].mid + 1e-4)));
  assert.equal(L.pairs.length, 1); assert.equal(L.pairs[0].innerBarrier, F.levels[2][0]); assert.equal(L.pairs[0].outerBarrier, F.levels[2][1]);
  assert.ok(Array.isArray(out.beta.BTC.points) && out.beta.BTC.points.length > 20);
  assert.deepEqual(out.columns.points, ["t", "beta", "z", "gated", "shift", "roll"]);
  assert.ok(JSON.stringify(out).length < 200000);
});

test("banc SONAR : reproductible, paire plantée retrouvée (fausse paire asynchrone non comptée), verdicts dans le vocabulaire attendu", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sonar-")); writeState(dir, fixture());
  try {
    const run = (o) => execFileSync(process.execPath, [path.join(ROOT, "scripts", "research_sonar.mjs"), `--data=${dir}`, `--out=${o}`], { encoding: "utf8" });
    const o1 = path.join(dir, "a.json"), o2 = path.join(dir, "b.json"), stdout = run(o1); run(o2);
    assert.match(stdout, /^1 paires dominées .*→ (PROMOUVOIR EN D1|EN OBSERVATION|THERMOMÈTRE UNIQUEMENT)/m);
    const strip = (f) => { const r = JSON.parse(readFileSync(f, "utf8")); delete r.generatedAt; delete r.ms; delete r.source; return r; };
    const a = strip(o1); assert.deepEqual(a, strip(o2));
    for (const v of [a.pairs.verdict, a.kou.verdict, a.beta.verdict, a.sensitivityCapSpread.pairs.verdict]) assert.ok(["PROMOUVOIR EN D1", "EN OBSERVATION", "THERMOMÈTRE UNIQUEMENT"].includes(v), v);
    const p = a.pairs.feePerLeg["0"];
    assert.equal(p.distinctPairs, 1); assert.equal(p.examples[0].t, "2026-12-03T12:30");
    assert.equal(p.examples[0].floor, 0.05);                                                       // 0,36 − 0,30 − spread 0,01
    assert.equal(a.pairs.feePerLeg["0.002"].distinctPairs, 1);
    assert.equal(a.sprCoverage.contractsWithSpr, 8); assert.equal(a.costs.pmMaxSpread, 0.04);
    assert.ok(a.sensitivityCapSpread.pairs.familyHours > a.pairs.familyHours);                    // la semaine 1 entre avec le spread plafond
    assert.ok(a.kou.ladderHours > 50); assert.ok(a.beta.assets.BTC.points > 50);
    assert.ok(a.kou.pricingError.oos.maeKou < 0.05, "échelle de modèle : erreur de prix faible");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
