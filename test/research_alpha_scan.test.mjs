// scripts/research_alpha_scan.mjs : exécution de bout en bout sur un state synthétique (graine fixe), reproductibilité,
// détection des familles de barrières, estimation AR(1) du funding, verdicts dans le vocabulaire attendu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { oneTouch } from "../lib/barrier_edge.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const H = 3600e3, YEAR = 365 * 86400e3;
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296; }; };

function fixture(dir) {
  const u = rng(42), g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  const t0 = Date.UTC(2026, 10, 1), N = 41 * 24, series = {};
  const PHI = 0.8;
  for (const [k, S0, vol] of [["BTC", 90000, 0.5], ["ETH", 3000, 0.6], ["xyz:SP500", 6800, 0.15], ["NVDA", 180, 0.4], ["xyz:GOLD", 4000, 0.15], ["xyz:CL", 60, 0.35]]) {
    const s = { t: [], c: [], h: [], l: [], funding: [] }; let p = S0, f = 1e-5;
    for (let i = 0; i < N; i++) {
      const r = (vol / Math.sqrt(8760)) * g(), q = p * Math.exp(r);
      f = 1e-5 * (1 - PHI) + PHI * f + 4e-6 * g();                       // AR(1) de coefficient 0,8
      s.t.push(t0 + i * H); s.c.push(q); s.h.push(Math.max(p, q) * 1.001); s.l.push(Math.min(p, q) * 0.999); s.funding.push(f); p = q;
    }
    series[k] = s;
  }
  // une famille hebdomadaire de barrières hautes sur BTC par semaine, cotée au modèle ± bruit, spread observé 1 point
  const pm = {}, markets = {}, B = series.BTC, idx = (T) => Math.floor((T - t0) / H);
  for (const [k, endDate, label] of [[0, "2026-11-23", "November 16-22"], [1, "2026-11-30", "November 23-29"], [2, "2026-12-07", "November 30-December 6"]]) {
    const end = Date.parse(endDate + "T05:00:00Z"), start = end - 7 * 86400e3;
    for (const m of [1.03, 1.06, 1.1]) {
      const lvl = Math.round(B.c[idx(start)] * m / 500) * 500, cid = `0x${k}${String(m).replace(".", "")}`.padEnd(66, "0");
      const pts = [], spr = [];
      for (let T = start; T < end + 2 * H; T += H) {
        const i = idx(T) - 1; if (i < 1) continue;
        const hit = B.h.slice(idx(start), i + 1).some((x) => x >= lvl);
        const p = hit ? 0.995 : Math.min(0.99, Math.max(0.01, oneTouch({ S: B.c[i], B: lvl, sigma: 0.5, T: Math.max(0, end - T) / YEAR }) + 0.03 * g()));
        pts.push([T + 600e3, +p.toFixed(4)]); spr.push([T + 300e3, 0.01]);
      }
      pm[`${cid}|Yes`] = { cid, outcome: "Yes", title: `Will Bitcoin reach $${lvl.toLocaleString("en-US")} ${label}?`, token: "1", coin: "BTC", view: 1, pts, spr };
      markets[cid] = { title: pm[`${cid}|Yes`].title, endDate };
    }
  }
  mkdirSync(path.join(dir, "paper"), { recursive: true });
  writeFileSync(path.join(dir, "paper", "pm_history.json"), JSON.stringify({ version: 1, updatedAt: new Date(t0 + N * H).toISOString(), pm }));
  writeFileSync(path.join(dir, "paper", "pm_markets.json"), JSON.stringify(markets));
  writeFileSync(path.join(dir, "paper", "league_market.json"), JSON.stringify({ series }));
  return PHI;
}

test("banc de recherche : exécution reproductible sur un state synthétique, familles détectées, φ du funding retrouvé", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "alpha-")), PHI = fixture(dir);
  try {
    const run = (out) => execFileSync(process.execPath, [path.join(ROOT, "scripts", "research_alpha_scan.mjs"), `--data=${dir}`, `--out=${out}`], { encoding: "utf8" });
    const o1 = path.join(dir, "r1.json"), o2 = path.join(dir, "r2.json");
    const stdout = run(o1); run(o2);
    assert.match(stdout, /^H1 .*→ (PROMOUVOIR EN D1|EN OBSERVATION|REJETER)/m);
    const strip = (f) => { const r = JSON.parse(readFileSync(f, "utf8")); delete r.generatedAt; delete r.ms; delete r.source; return r; };
    const a = strip(o1), b = strip(o2);
    assert.deepEqual(a, b);                                                                          // mêmes données → même rapport
    for (const k of ["H1", "H2", "H3"]) assert.ok(["PROMOUVOIR EN D1", "EN OBSERVATION", "REJETER"].includes(a[k].verdict), k);
    assert.equal(a.H1.families.multiLevel, 3); assert.equal(a.H1.families.barrierContracts, 9);   // 3 semaines × 3 seuils
    assert.ok(a.H1.monotonicity.familyHours > 100);
    assert.equal(a.costs.pmMaxSpread, 0.04); assert.equal(a.costs.perpRoundTrip, 0.0013);
    const btc = a.H3.funding.assets.find((x) => x.asset === "BTC");
    assert.ok(Math.abs(btc.phi1 - PHI) < 0.08, `φ estimé ${btc.phi1}`);                            // AR(1) retrouvé sur 60 % de 984 h
    close(btc.halfLifeH, -Math.log(2) / Math.log(btc.phi1));
    assert.ok(a.H2.sample.resolvedContracts >= 6);                                                   // semaines échues étiquetées
    assert.ok(a.H3.gap.sessions > 20);
    // découpage chronologique : les trades hors échantillon sont tous postérieurs à la coupure
    const cut = Date.parse(a.H1.period.cut + "Z");
    for (const t of a.H1.modelGap.oosTrades) assert.ok(Date.parse(t.t + "Z") >= cut);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-3, `${x} ≠ ${y}`);
