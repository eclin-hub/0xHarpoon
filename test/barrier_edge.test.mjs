// lib/barrier_edge.mjs : noyau pur d'audit des carnets prédictifs à barrières (mission 2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseContract, parseLevel, assetOf, touchSide, familyKey, oneTouch, terminal, modelProb, realizedVol, yesSide, quote,
  auditFamily, modelGap, auditBook, touched, profitFactor, psr, maxDrawdown, normCdf, resolveEnd, nyTime } from "../lib/barrier_edge.mjs";

const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ""} ${a} ≠ ${b} (±${eps})`);
const YEAR = 365 * 86400e3, NOW = Date.UTC(2026, 11, 12);

test("lecture des titres : actif, sens, seuil, échéance ; fourchettes et « Up or Down » écartés", () => {
  const end = "2026-12-31";
  assert.deepEqual(parseContract("Will Bitcoin dip to $35,000 by December 31, 2026?", end), { asset: "BTC", kind: "touch_down", level: 35000, end: Date.parse("2026-12-31T05:00:00Z") });
  assert.equal(parseContract("Will Ethereum reach $3,500 by December 31, 2026?", end).kind, "touch_up");
  assert.deepEqual(parseContract("Will Gold (GC) hit (HIGH) $5,000 by end of December?", end).asset, "GOLD");
  assert.equal(parseContract("Will Gold (GC) hit (LOW) $3,000 by end of December?", end).kind, "touch_down");
  assert.equal(parseContract("Will WTI Crude Oil (WTI) hit (HIGH) $100 in November?", end).asset, "CL");
  assert.equal(parseContract("Will Bitcoin hit $150k by December 31, 2027?", end).level, 150000);
  assert.equal(parseContract("Will Bitcoin reach $68,000 November 23-29?", end).level, 68000);
  assert.equal(parseContract("Will the price of Bitcoin be above $86,000 on November 26?", end).kind, "above");
  assert.equal(parseContract("Will the price of Bitcoin be less than $80,000 on November 26?", end).kind, "below");
  assert.equal(parseContract("Will the price of Ethereum be between $1,500 and $1,600 on December 1?", end), null);
  assert.equal(parseContract("Bitcoin Up or Down - November 26, 3PM ET", end), null);
  assert.equal(parseContract("Will Arsenal win the Premier League?", end), null);
  assert.equal(parseContract("Will Bitcoin reach $70,000?", null).end, null);
  assert.equal(parseContract("x", "2026-12-01T05:00:00Z"), null);
  assert.deepEqual([parseLevel("$1.5k"), parseLevel("$2m"), parseLevel("no level"), assetOf("Ether"), assetOf("Solana")], [1500, 2e6, null, "ETH", "SOL"]);
  assert.deepEqual([touchSide("touch", 150000, 46000), touchSide("touch", 30000, 46000), touchSide("touch_up", 1, 2)], ["touch_up", "touch_down", "touch_up"]);
  assert.equal(familyKey({ asset: "BTC", kind: "touch_down", end: 5 }), "BTC|touch_down|5");
});

test("échéance effective : midi ET pour « above … on <jour> », minuit ET pour les barrières, heure d'été US, horodatage complet tel quel", () => {
  const iso = (t) => new Date(t).toISOString().slice(0, 16);
  assert.equal(iso(resolveEnd("2026-12-06", "above")), "2026-12-06T17:00");                        // heure d'hiver : UTC − 5
  assert.equal(iso(resolveEnd("2026-07-06", "below")), "2026-07-06T16:00");                        // heure d'été : UTC − 4
  assert.equal(iso(resolveEnd("2026-12-07", "touch_down")), "2026-12-07T05:00");                   // « November 30-December 6 »
  assert.equal(iso(resolveEnd("2026-11-30T05:00:00Z", "touch_up")), "2026-11-30T05:00");
  assert.deepEqual([resolveEnd(null, "above"), resolveEnd(123, "above"), resolveEnd("n/a", "above")], [null, 123, null]);
  assert.equal(iso(nyTime(Date.UTC(2026, 2, 8), 2)), "2026-03-08T06:00"); assert.equal(iso(nyTime(Date.UTC(2026, 2, 9), 2)), "2026-03-09T06:00");   // bascule le 8 mars : le jour même compte en été (minuit UTC ≥ dimanche)
  assert.equal(iso(nyTime(Date.UTC(2026, 10, 1), 12)), "2026-11-01T17:00");                         // retour à l'heure d'hiver le 1er novembre
  assert.equal(iso(parseContract("Will the price of Bitcoin be above $60,000 on December 6?", "2026-12-06").end), "2026-12-06T17:00");
});

test("premier passage GBM : principe de réflexion exact sans dérive du log (ν = 0), bornes, monotonie, symétrie", () => {
  const sigma = 0.6, T = 0.1, S = 100;
  for (const B of [105, 120, 150]) {
    const b = Math.log(B / S), exact = 2 * normCdf(-b / (sigma * Math.sqrt(T)));                  // P(max ≥ B) = 2 Φ(−b / σ√T)
    close(oneTouch({ S, B, sigma, T, mu: sigma * sigma / 2 }), exact, 1e-7, "up " + B);
    close(oneTouch({ S, B: S * S / B, sigma, T, mu: sigma * sigma / 2 }), exact, 1e-7, "down " + B);  // barrière basse symétrique en log
  }
  assert.equal(oneTouch({ S, B: 90, sigma, T: 0.1 }) > 0, true);
  assert.deepEqual([oneTouch({ S, B: 100, sigma, T }), oneTouch({ S, B: 99, sigma, T: 0 }), oneTouch({ S, B: 120, sigma, T: 0 }), oneTouch({ S, B: 120, sigma: 0, T })], [1, 0, 0, 0]);
  assert.equal(oneTouch({ S: -1, B: 1, sigma, T }), null);
  const ps = [105, 110, 130, 160].map((B) => oneTouch({ S, B, sigma, T }));
  ps.slice(1).forEach((p, i) => assert.ok(p < ps[i]));                                              // plus haut → moins probable
  assert.ok(oneTouch({ S, B: 130, sigma, T, tail: 1.5 }) > oneTouch({ S, B: 130, sigma, T }));      // queue épaisse : plus de franchissements
  assert.ok(oneTouch({ S, B: 130, sigma, T, mu: 1 }) > oneTouch({ S, B: 130, sigma, T, mu: -1 }));  // dérive positive : barrière haute plus probable
});

test("premier passage GBM : accord avec une simulation de Monte-Carlo à pas fin (graine fixe)", () => {
  // mulberry32 (un LCG en flottants perd sa précision au-delà de 2^53 et biaise la simulation)
  let a = 1; const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  const S = 100, B = 115, sigma = 0.8, T = 30 / 365, mu = 0.2, steps = 1500, N = 3000, dt = T / steps;
  let hit = 0;
  for (let k = 0; k < N; k++) { let x = 0; const b = Math.log(B / S);
    for (let i = 0; i < steps; i++) { x += (mu - sigma * sigma / 2) * dt + sigma * Math.sqrt(dt) * gauss(); if (x >= b) { hit++; break; } } }
  const p = oneTouch({ S, B, sigma, T, mu });
  close(hit / N, p, 0.035, "MC");                                                                     // surveillance discrète : légèrement en dessous
  assert.ok(hit / N <= p + 0.01);
});

test("probabilité européenne, probabilité du modèle selon le contrat, volatilité réalisée", () => {
  close(terminal({ S: 100, K: 100, sigma: 0.5, T: 0.25, mu: 0.125 }), 0.5, 1e-9);
  close(terminal({ S: 100, K: 110, sigma: 0.5, T: 0.25, above: false }) + terminal({ S: 100, K: 110, sigma: 0.5, T: 0.25 }), 1, 1e-12);
  assert.deepEqual([terminal({ S: 100, K: 90, sigma: 0.5, T: 0 }), terminal({ S: 100, K: 90, sigma: 0.5, T: 0, above: false })], [1, 0]);
  const c = { asset: "BTC", kind: "touch_down", level: 40000, end: NOW + 0.1 * YEAR };
  close(modelProb(c, { S: 46000, sigma: 0.5, now: NOW }), oneTouch({ S: 46000, B: 40000, sigma: 0.5, T: 0.1 }), 1e-12);
  assert.equal(modelProb({ ...c, level: 47000 }, { S: 46000, sigma: 0.5, now: NOW }), 1);           // déjà franchie
  assert.equal(modelProb({ ...c, kind: "touch", level: 60000 }, { S: 46000, sigma: 0.5, now: NOW }) < 0.5, true);
  assert.equal(modelProb(c, { S: 46000, sigma: 0.5, now: c.end + 1 }), null);                        // échu
  const closes = [100]; for (let i = 0; i < 200; i++) closes.push(closes.at(-1) * Math.exp(i % 2 ? 0.01 : -0.01));
  close(realizedVol(closes, 8760), 0.01 * Math.sqrt(200 / 199) * Math.sqrt(8760), 1e-9);
  assert.equal(realizedVol([1]), null);
});

test("cotes exécutables et audit de monotonie : violation brute, violation nette de spread (arbitrage statique), spread plafonné", () => {
  assert.deepEqual([yesSide(0.3, "No"), yesSide(0.3, "Yes"), yesSide(0.2, "Down")], [0.7, 0.3, 0.8]);
  assert.deepEqual(quote(0.5, 0.02), { mid: 0.5, bid: 0.49, ask: 0.51, spr: 0.02 });
  assert.deepEqual(quote(0.0005, 0.02), { mid: 0.0005, bid: 0.001, ask: 0.0105, spr: 0.02 });
  // barrière haute : P(reach 60k) doit être ≥ P(reach 70k)
  const fam = [{ id: "a", kind: "touch_up", level: 60000, mid: 0.20, spr: 0.01 }, { id: "b", kind: "touch_up", level: 70000, mid: 0.24, spr: 0.01 },
    { id: "c", kind: "touch_up", level: 80000, mid: 0.205, spr: 0.02 }];
  const A = auditFamily(fam);
  assert.equal(A.pairs, 3);
  assert.deepEqual(A.gross.map((g) => g.hard).sort(), ["b", "c"]);                                   // 70k et 80k plus chers que 60k
  assert.equal(A.net.length, 1);                                                                      // b : 0,235 > 0,205 ; c : 0,195 < 0,205
  close(A.net[0].edge, 0.235 - 0.205, 1e-12); close(A.net[0].cost, 0.205 + 1 - 0.235, 1e-12);
  assert.equal(auditFamily(fam, { maxSpread: 0.005 }).net.length, 0);                                 // spread au-delà du plafond : pas d'exécution
  // barrière basse : P(dip to 40k) doit être ≥ P(dip to 30k)
  const D = auditFamily([{ id: "x", kind: "touch_down", level: 40000, mid: 0.1, spr: 0.01 }, { id: "y", kind: "touch_down", level: 30000, mid: 0.2, spr: 0.01 }]);
  assert.deepEqual([D.gross.length, D.net[0].easy, D.net[0].hard], [1, "x", "y"]);
  assert.equal(auditFamily([{ id: "x", kind: "touch_down", level: 40000, mid: 0.3, spr: null }, { id: "y", kind: "touch_down", level: 30000, mid: 0.4, spr: null }]).net.length, 0);  // spread inconnu : pas d'arbitrage net
  const g = modelGap({ mid: 0.3, spr: 0.02 }, 0.4);
  close(g.buyYes, 0.09, 1e-12); close(g.buyNo, -0.11, 1e-12); assert.equal(g.side, "yes");
  assert.equal(modelGap({ mid: 0.3 }, null), null);
});

test("audit d'un carnet : familles, côté No ramené au Yes, écarts au modèle, contrats échus ignorés", () => {
  const end = "2026-12-31";
  const book = [
    { id: 1, title: "Will Bitcoin reach $60,000 by December 31, 2026?", end, outcome: "Yes", price: 0.10, spr: 0.01 },
    { id: 2, title: "Will Bitcoin reach $70,000 by December 31, 2026?", end, outcome: "No", price: 0.86, spr: 0.01 },   // Yes = 0,14 > 0,10
    { id: 3, title: "Will Bitcoin dip to $40,000 by December 31, 2026?", end, outcome: "Yes", price: 0.35, spr: 0.02 },
    { id: 4, title: "Will Bitcoin dip to $40,000 in November?", end: "2026-11-30", outcome: "Yes", price: 0.9, spr: 0.01 },  // échu
    { id: 5, title: "Will Arsenal win?", end, outcome: "Yes", price: 0.5, spr: 0.01 },
  ];
  const R = auditBook(book, { BTC: { S: 46000, sigma: 0.55 } }, { now: NOW });
  assert.equal(R.contracts, 3); assert.equal(R.families.length, 2);
  const up = R.families.find((f) => f.key.startsWith("BTC|touch_up"));
  assert.deepEqual(up.rows.map((r) => r.id), [1, 2]); close(up.rows[1].mid, 0.14, 1e-12);
  assert.equal(R.netViolations, 1); assert.equal(R.grossViolations, 1);
  const dn = R.families.find((f) => f.key.startsWith("BTC|touch_down")).rows[0];
  close(dn.model, oneTouch({ S: 46000, B: 40000, sigma: 0.55, T: (Date.parse("2026-12-31T05:00:00Z") - NOW) / YEAR }), 1e-12);
  assert.ok(Number.isFinite(dn.gap.best));
  assert.equal(auditBook(book, {}, { now: NOW }).families.every((f) => f.rows.every((r) => r.model === null)), true);   // sans cours : pas de modèle
});

test("résolution sur le chemin du sous-jacent et statistiques (PF, PSR, drawdown)", () => {
  const path = [{ t: 0, h: 101, l: 99 }, { t: 1, h: 104, l: 97 }, { t: 2, h: 110, l: 103 }];
  assert.deepEqual([touched(path, "touch_up", 105), touched(path, "touch_down", 97), touched(path, "touch_up", 120), touched(path, "touch_up", 105, 0, 2)], [2, 1, null, null]);
  assert.equal(profitFactor([2, -1, 1, -1]), 1.5); assert.equal(profitFactor([1]), Infinity); assert.equal(profitFactor([]), null);
  assert.deepEqual([maxDrawdown([1, -2, 1, -3, 5]), maxDrawdown([1, 2])], [4, 0]);
  assert.ok(psr([0.01, 0.02, -0.005, 0.015, 0.01, 0.012]) > 0.9); assert.ok(psr([-0.01, -0.02, 0.005, -0.015]) < 0.1); assert.equal(psr([1, 1]), null);
});
