import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAuditBundle, serializeAuditBundle, deployableChecks, AUDIT_BUNDLE_SCHEMA } from "../lib/audit_bundle.mjs";
import { computeFiellerCostShare } from "../lib/fieller_friction.mjs";
import { computeAnytimeNetSequence } from "../lib/sequential_gate.mjs";

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r, sd) => { const u = 1 - r(), v = r(); return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const mk = (seed, n, gMean, gSd, cost) => { const r = rng(seed); return Array.from({ length: n }, (_, i) => ({ gross: gMean + gauss(r, gSd), cost, tClose: 1000 + i, T: "BTC", entry: 100, exit: 101 })); };
const POCKETS = () => [
  { id: "z-ready", name: "Prête", capital: 10000, priorStdBp: 100, turnoverPerDay: 3, trades: mk(1, 80, 100, 15, 10), apiKey: "sk-ne-doit-pas-sortir", threshold: 0.7 },
  { id: "a-few", name: "Trop peu", capital: 10000, priorStdBp: 100, turnoverPerDay: 2, trades: mk(2, 20, 100, 15, 10) },
  { id: "m-noisy", name: "Bruit", capital: 10000, priorStdBp: 100, turnoverPerDay: 5, trades: mk(3, 120, 5, 60, 4) },
  { id: "b-empty", name: "Vide", trades: [] },
];

test("paquet d'audit : module pur, aucune dépendance réseau, interface ni public/", () => {
  const src = readFileSync(new URL("../lib/audit_bundle.mjs", import.meta.url), "utf8");
  for (const m of src.matchAll(/^import .* from "(.+)";$/gm)) assert.match(m[1], /^\.\/(fieller_friction|sequential_gate|cost_drag)\.mjs$/);
  assert.equal(/fetch\(|require\(|public\/|process\.env/.test(src.replace(/\/\/.*$/gm, "")), false);
});

test("paquet d'audit : sérialisation identique octet pour octet, indépendante de l'ordre des poches", () => {
  const a = serializeAuditBundle(buildAuditBundle({ generatedAt: "2026-12-12T22:00:00Z", pockets: POCKETS(), tapeStats: { cycles: 7, bytes: 17831, gzipBytes: 7946, newlines: 0 }, cgmSummary: { verdict: "REJETER", nEffDays: 19.76 } }));
  const b = serializeAuditBundle(buildAuditBundle({ generatedAt: "2026-12-12T22:00:00Z", pockets: POCKETS().reverse(), tapeStats: { gzipBytes: 7946, newlines: 0, bytes: 17831, cycles: 7 }, cgmSummary: { nEffDays: 19.76, verdict: "REJETER" } }));
  assert.equal(a, b);
  const B = JSON.parse(a);
  assert.equal(B.schemaVersion, AUDIT_BUNDLE_SCHEMA); assert.equal(B.schemaVersion, "1.0.0");
  assert.deepEqual(B.pockets.map((p) => p.id), ["a-few", "b-empty", "m-noisy", "z-ready"]);
  // trades mélangés : même résultat (tri par date de clôture)
  const P = POCKETS(); P[0].trades = [...P[0].trades].reverse();
  assert.equal(serializeAuditBundle(buildAuditBundle({ generatedAt: "2026-12-12T22:00:00Z", pockets: P, tapeStats: { cycles: 7, bytes: 17831, gzipBytes: 7946, newlines: 0 }, cgmSummary: { verdict: "REJETER", nEffDays: 19.76 } })), a);
  assert.notEqual(serializeAuditBundle(buildAuditBundle({ generatedAt: "2026-12-13T00:00:00Z", pockets: POCKETS() })), a);
});

test("paquet d'audit : ni trade, ni symbole, ni seuil, ni clé dans la sortie", () => {
  const s = serializeAuditBundle(buildAuditBundle({ generatedAt: "x", pockets: POCKETS(), tapeStats: { cycles: 7, apiKey: "sk-1", secretToken: "t", entryThreshold: 0.3, nested: { a: 1 } }, cgmSummary: { verdict: "REJETER", signalParams: [1] } }));
  assert.equal(/sk-|"apiKey"|"threshold"|"secret|"token"|"entry|"exit|"T"|BTC|"trades"|"nested"|"signalParams"/i.test(s), false, s.slice(0, 300));
  const keys = []; const walk = (v) => { if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { keys.push(k); walk(x); } }; walk(JSON.parse(s));
  assert.equal(keys.some((k) => /key|secret|token|password|threshold|param|signal|entry|exit|symbol/i.test(k)), false);
  assert.equal(/Infinity|NaN/.test(s), false);
});

test("paquet d'audit : sorties alignées sur les noyaux et deployableReady exige les trois conditions", () => {
  const B = buildAuditBundle({ generatedAt: "x", pockets: POCKETS() }), by = Object.fromEntries(B.pockets.map((p) => [p.id, p]));
  const tr = mk(1, 80, 100, 15, 10), f = computeFiellerCostShare(tr), s = computeAnytimeNetSequence(tr.map((t) => ((t.gross - t.cost) / 10000) * 1e4), { priorStd: 100 });
  assert.equal(by["z-ready"].fieller.ciHigh, f.ciHigh); assert.equal(by["z-ready"].sequential.csLowBp, s.csLow); assert.equal(by["z-ready"].n, 80);
  assert.equal(by["z-ready"].deployableReady, true); assert.deepEqual(by["z-ready"].deployableChecks, { minTrades: true, costShareBelowGross: true, netCertifiedPositive: true });
  assert.equal(by["a-few"].deployableReady, false); assert.equal(by["a-few"].deployableChecks.minTrades, false);
  assert.equal(by["a-few"].deployableChecks.netCertifiedPositive, true); assert.equal(by["a-few"].deployableChecks.costShareBelowGross, true); // seul n manque
  assert.equal(by["m-noisy"].deployableReady, false); assert.equal(by["m-noisy"].fieller.bounded, false);
  assert.equal(by["b-empty"].deployableReady, false); assert.equal(by["b-empty"].sequential.halfWidthInfinite, true); assert.equal(by["b-empty"].drag, null);
  assert.deepEqual(B.summary, { pockets: 4, deployableReady: 1, certifiedPositive: 2, certifiedNegative: 0 });
  // table de vérité complète des trois conditions
  const ok = { n: 30, fieller: { bounded: true, ciHigh: 0.99 }, sequential: { certifiedPositive: true } };
  assert.equal(deployableChecks(ok).ready, true);
  for (const bad of [{ n: 29 }, { fieller: { bounded: true, ciHigh: 1 } }, { fieller: { bounded: false, ciHigh: 0.5 } }, { fieller: { bounded: true, ciHigh: null } },
    { sequential: { certifiedPositive: false } }, { sequential: { certifiedPositive: "true" } }, { n: 29, sequential: { certifiedPositive: false } }, { n: 10, fieller: { bounded: false }, sequential: {} }])
    assert.equal(deployableChecks({ ...ok, ...bad }).ready, false, JSON.stringify(bad));
  assert.equal(deployableChecks().ready, false);
});
