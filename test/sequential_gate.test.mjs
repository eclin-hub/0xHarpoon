import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeAnytimeNetSequence, estimateAdditionalTradesToCertify, halfWidthAt } from "../lib/sequential_gate.mjs";

// générateur déterministe (mulberry32) et loi normale par Box-Muller
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r, sd) => { const u = 1 - r(), v = r(); return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

test("porte séquentielle : module pur, aucune dépendance réseau, interface ni public/", () => {
  const src = readFileSync(new URL("../lib/sequential_gate.mjs", import.meta.url), "utf8");
  assert.equal(/^\s*import\s/m.test(src), false);
  assert.equal(/fetch\(|require\(|public\//.test(src.replace(/\/\/.*$/gm, "")), false);
});

test("porte séquentielle : E_n(0) = 1/α exactement quand la moyenne nette égale la demi-largeur", () => {
  const r = rng(7), base = Array.from({ length: 60 }, () => gauss(r, 80));
  for (const alpha of [0.05, 0.01, 0.1]) {
    const h = computeAnytimeNetSequence(base, { alpha, priorStd: 50 }).halfWidth; // h ne dépend que de n et de SS : invariant par translation
    assert.ok(Number.isFinite(h) && h > 0);
    const m0 = base.reduce((a, b) => a + b, 0) / base.length, shifted = base.map((x) => x - m0 + h);
    const s = computeAnytimeNetSequence(shifted, { alpha, priorStd: 50 });
    assert.ok(Math.abs(s.meanNet - s.halfWidth) < 1e-9 * h);
    assert.ok(Math.abs(s.eValueZero * alpha - 1) < 1e-9, `α ${alpha} : E·α = ${s.eValueZero * alpha}`);
    assert.ok(Math.abs(s.halfWidth - h) < 1e-9 * h);
    assert.ok(Math.abs(s.csLow) < 1e-9 * h);
  }
});

test("porte séquentielle : statuts, intervalle symétrique et cas limites", () => {
  assert.equal(computeAnytimeNetSequence([1, 2, 3]).status, "ECHANTILLON_INSUFFISANT");
  assert.equal(computeAnytimeNetSequence([1, 2, 3], { alpha: 0 }).status, "PARAMETRES_INVALIDES");
  const e = computeAnytimeNetSequence([]); assert.equal(e.n, 0); assert.equal(e.meanNet, null); assert.equal(e.halfWidth, Infinity); assert.equal(e.eValueZero, 1);
  // valeurs non finies ignorées
  assert.equal(computeAnytimeNetSequence([1, NaN, 2, Infinity, null, 3]).n, 3);
  // trop peu de trades : aucun μ rejeté, même avec un brut net très positif
  const few = computeAnytimeNetSequence([40, 60, 50, 55, 45], { priorStd: 100 });
  assert.equal(few.halfWidth, Infinity); assert.equal(few.status, "INDETERMINE");
  const r = rng(11), pos = Array.from({ length: 200 }, () => 30 + gauss(r, 60)), neg = pos.map((x) => -x);
  const P = computeAnytimeNetSequence(pos, { priorStd: 50 }), N = computeAnytimeNetSequence(neg, { priorStd: 50 });
  assert.equal(P.status, "CERTIFIE_POSITIF"); assert.ok(P.csLow > 0 && P.eValueZero >= 20);
  assert.equal(N.status, "CERTIFIE_NEGATIF"); assert.ok(N.csHigh < 0);
  assert.ok(Math.abs(P.halfWidth - N.halfWidth) < 1e-9 && Math.abs(P.csLow + N.csHigh) < 1e-9);
  assert.ok(Math.abs(P.csHigh - P.meanNet - (P.meanNet - P.csLow)) < 1e-9);
  // n trades tous du même signe à t énorme : rejet de 0 exigé par E lui-même (garde-fou hors intervalle principal)
  const flat = computeAnytimeNetSequence([50, 50.001, 49.999, 50, 50.0005, 49.9995, 50], { priorStd: 1 });
  assert.equal(flat.certifiedPositive, flat.eValueZero >= 20 && flat.csLow > 0);
});

test("porte séquentielle : 1 000 trajectoires nulles suivies de t = 5 à 120, faux positifs ≤ α contre un |t| > 1,96 répété", () => {
  const run = (sd, priorStd, seed) => {
    const r = rng(seed); let seq = 0, naive = 0;
    for (let p = 0; p < 1000; p++) {
      const xs = []; let hitS = false, hitN = false, sum = 0, sum2 = 0;
      for (let t = 1; t <= 120; t++) {
        const x = gauss(r, sd); xs.push(x); sum += x; sum2 += x * x;
        if (t < 5) continue;
        if (!hitS) { const c = computeAnytimeNetSequence(xs, { priorStd }); hitS = c.certifiedPositive || c.certifiedNegative; }
        if (!hitN) { const m = sum / t, s = Math.sqrt((sum2 - t * m * m) / (t - 1)); hitN = Math.abs(m / (s / Math.sqrt(t))) > 1.96; }
      }
      seq += hitS; naive += hitN;
    }
    return { seq: seq / 1000, naive: naive / 1000 };
  };
  for (const [sd, prior] of [[50, 50], [200, 50]]) { // dispersion conforme puis quatre fois l'a priori
    const { seq, naive } = run(sd, prior, 12345);
    assert.ok(seq <= 0.05, `σ ${sd} : séquentiel ${seq}`);
    assert.ok(naive > 0.2 && seq < naive, `σ ${sd} : naïf ${naive}`);
  }
});

test("porte séquentielle : trades restants à certifier, bornes, monotonie et cohérence avec la demi-largeur", () => {
  const opt = { priorStd: 100 };
  let prev = Infinity;
  for (let n = 2; n <= 5000; n++) { const h = halfWidthAt(n, 100, opt); assert.ok(h <= prev, `h non décroissante en ${n}`); prev = h; }
  for (const [n0, m, s] of [[50, 10, 100], [0, 25, 80], [120, -15, 150], [10, 60, 40]]) {
    const k = estimateAdditionalTradesToCertify({ currentN: n0, meanNet: m, perTradeStd: s, ...opt });
    assert.equal(k.reachable, true); assert.equal(k.direction, m > 0 ? "POSITIF" : "NEGATIF");
    const hw = (n) => halfWidthAt(n, s, opt);
    assert.ok(hw(n0 + k.nRemaining) < Math.abs(m));
    if (k.nRemaining > 0) assert.ok(Math.abs(m) <= hw(n0 + k.nRemaining - 1));
  }
  // moyenne plus forte ou dispersion plus faible : moins de trades
  const K = (m, s) => estimateAdditionalTradesToCertify({ currentN: 30, meanNet: m, perTradeStd: s, ...opt }).nRemaining;
  assert.ok(K(20, 100) < K(10, 100)); assert.ok(K(10, 60) < K(10, 100));
  assert.equal(estimateAdditionalTradesToCertify({ currentN: 500, meanNet: 50, perTradeStd: 100, ...opt }).nRemaining, 0);
  assert.deepEqual(estimateAdditionalTradesToCertify({ currentN: 10, meanNet: 0.01, perTradeStd: 100, ...opt, maxTotalTrades: 20000 }),
    { nRemaining: null, totalTrades: null, reachable: false, direction: "POSITIF", reason: "AU_DELA_DU_PLAFOND" });
  assert.equal(estimateAdditionalTradesToCertify({ currentN: 10, meanNet: 0, perTradeStd: 100 }).reason, "MOYENNE_OU_DISPERSION_INVALIDE");
  assert.equal(estimateAdditionalTradesToCertify({ currentN: 10, meanNet: 5, perTradeStd: NaN }).reachable, false);
});

const vmLoad = async (files, expose) => {
  const vm = await import("node:vm"), ctx = vm.createContext({});
  vm.runInContext(files.map((f) => readFileSync(f, "utf8")).join("\n") + "\n" + expose, ctx);
  return ctx;
};

test("miroir navigateur public/sequential_core.js : mêmes fonctions, mêmes sorties que le module sur 30 jeux variés", async () => {
  const lib = readFileSync("lib/sequential_gate.mjs", "utf8").replace(/\r\n/g, "\n"), mir = readFileSync("public/sequential_core.js", "utf8").replace(/\r\n/g, "\n");
  assert.equal(/^\s*(import|export)\s/m.test(mir), false);
  const body = lib.slice(lib.indexOf("const finite")).replace(/^export /gm, "").trimEnd().split("\n").map((l) => (l ? "  " + l : l)).join("\n");
  assert.ok(mir.includes(body), "le miroir doit reprendre le module à l'identique");
  const ctx = await vmLoad(["public/sequential_core.js"], "globalThis.S = SequentialCore;");
  const r = rng(2026), sets = [
    [[], {}], [[1, 2, 3], {}], [[1, 2, 3], { alpha: 0 }], [[1, 2, 3], { priorStd: -1 }], [[5, 5, 5, 5, 5, 5], {}], [[40, 60, 50, 55, 45], { priorStd: 100 }],
    [[1, NaN, 2, Infinity, null, 3, 4, 5], {}], [[50, 50.001, 49.999, 50, 50.0005, 49.9995, 50], { priorStd: 1 }],
  ];
  const rr = rng(77), up = Array.from({ length: 200 }, () => 30 + gauss(rr, 60));
  sets.push([up, { priorStd: 50 }], [up.map((x) => -x), { priorStd: 50 }]);
  for (let k = 0; k < 22; k++) { const n = 3 + Math.floor(r() * 180), mu = (r() - 0.4) * 30, sd = 5 + r() * 120; sets.push([Array.from({ length: n }, () => mu + gauss(r, sd)), { priorStd: [50, 100, 250][k % 3], alpha: [0.05, 0.01, 0.1][k % 3] }]); }
  assert.ok(sets.length >= 25);
  const seen = new Set();
  for (const [xs, o] of sets) {
    const a = computeAnytimeNetSequence(xs, o), b = { ...ctx.S.computeAnytimeNetSequence(xs, o) };
    assert.deepEqual(b, a); seen.add(a.status);
    if (a.n >= 5 && Number.isFinite(a.sampleStd)) {
      const q = { currentN: a.n, meanNet: a.meanNet, perTradeStd: a.sampleStd, priorStd: o.priorStd ?? 50 };
      assert.deepEqual({ ...ctx.S.estimateAdditionalTradesToCertify(q) }, estimateAdditionalTradesToCertify(q));
    }
  }
  for (const st of ["ECHANTILLON_INSUFFISANT", "PARAMETRES_INVALIDES", "INDETERMINE", "CERTIFIE_POSITIF", "CERTIFIE_NEGATIF"]) assert.ok(seen.has(st), st);
  assert.ok(sets.some(([xs, o]) => computeAnytimeNetSequence(xs, o).halfWidth === Infinity));
});

test("AllocCore.sequential et colonne « Seq. net » : net en pb du capital, a priori par règle, rendu et fiche Ω", async () => {
  const ctx = await vmLoad(["public/fieller_core.js", "public/sequential_core.js", "public/kelly_core.js", "public/alloc_core.js"], "globalThis.A = AllocCore; globalThis.S = SequentialCore;");
  const r = rng(5), perp = Array.from({ length: 150 }, (_, i) => ({ T: "BTC", side: "long", entry: 100, exit: 101, pnl: 40 + gauss(r, 30), fees: 1, exec: 1, tOpen: i, tClose: 1000 - i }));
  const pm = Array.from({ length: 9 }, (_, i) => ({ T: "PM:x|Yes", side: "long", entry: 0.5, exit: 0.6, pnl: (i % 2 ? 1 : -1) * 20, fees: 0, exec: 0.5, tOpen: i, tClose: i }));
  pm.push({ T: "PM:y|Yes", side: "long", entry: 0.5, exit: 0.6, pnl: 500 });   // coûts non journalisés : écarté
  const P = [{ id: "a", name: "A", entry: { d2: { book: { capital: 10000, trades: perp, returns: [] } } } }, { id: "b", name: "B", entry: { d2: { book: { capital: 5000, trades: pm, returns: [] } } } }];
  const Q = ctx.A.sequential(P);
  const netA = [...perp].sort((x, y) => x.tClose - y.tClose).map((t) => (t.pnl / 10000) * 1e4);
  assert.deepEqual({ ...Q.rows[0].seq }, computeAnytimeNetSequence(netA, { alpha: 0.05, priorStd: 100, minTrades: 5 }));
  assert.equal(Q.rows[0].priorStd, 100); assert.equal(Q.rows[0].seq.status, "CERTIFIE_POSITIF"); assert.equal(Q.rows[0].proj.nRemaining, 0);
  assert.equal(Q.rows[1].priorStd, 250); assert.equal(Q.rows[1].seq.n, 9);
  assert.deepEqual({ ...Q.rows[1].seq }, computeAnytimeNetSequence(pm.slice(0, 9).map((t) => (t.pnl / 5000) * 1e4), { alpha: 0.05, priorStd: 250, minTrades: 5 }));
  assert.equal(ctx.A.sequential(P, null), null);

  // rendu réel de la vue (h minimal, aucun DOM) : en-tête, cellules, ligne « Ensemble », aucune écriture localStorage
  const writes = [], text = (n) => (n == null || n === false ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join("") : (n.k || []).map(text).join(""));
  const h = (t, a, ...k) => ({ t, a: a || {}, k: k.flat(Infinity), replaceChildren(...x) { this.k = x.flat(Infinity); }, append(...x) { this.k.push(...x.flat(Infinity)); } }), find = (n, f, out = []) => { if (n && typeof n === "object" && !Array.isArray(n)) { if (f(n)) out.push(n); (n.k || []).forEach((c) => find(c, f, out)); } return out; };
  const lg = { entries: P.map((p) => ({ id: p.id, name: p.name, division: "D3", d2: { ...p.entry.d2, metrics: { maxDrawdown: 0.1 } } })) };
  const vm = await import("node:vm"), view = vm.createContext({ AllocCore: ctx.A, h, Greek: { omega: (k) => h("omega", { k }) }, panel: (title, o, ...b) => h("panel", { title, ...o }, ...b), empty: (s) => h("empty", {}, s),
    App: { views: {}, PAGES: true }, localStorage: { getItem: () => null, setItem: (...x) => writes.push(x) }, Date, Number, JSON, Math, Object, Array, String, console,
    fetch: async () => ({ ok: true, json: async () => lg }) });
  vm.runInContext(readFileSync("public/alloc.js", "utf8") + "\nglobalThis.V = App.views.alloc;", view);
  const box = { kids: [], append(...x) { this.kids.push(...x); } };
  view.V.init(box); await new Promise((res) => setTimeout(res, 20));
  const root = box.kids[0], cost = find(root, (n) => n.t === "table" && find(n, (m) => m.t === "omega" && m.a.k === "sequential_gate").length)[0];
  assert.ok(cost, "tableau des coûts avec la colonne Seq. net");
  const heads = find(cost, (n) => n.t === "th").map(text);
  assert.equal(heads.at(-1).trim(), "Seq. net"); assert.equal(heads.length, 7); assert.ok(heads.includes("Coûts") && !heads.includes("Frais"));
  const rows = find(cost, (n) => n.t === "tr").slice(1);
  for (const tr of rows) assert.equal(find(tr, (n) => n.t === "td").length, 7);
  assert.equal(text(find(rows[0], (n) => n.t === "td").at(-1)), "certifié > 0");
  assert.match(find(rows[0], (n) => n.t === "td").at(-1).a.title, /IC à tout instant \[\+\d/);
  assert.match(text(find(rows[1], (n) => n.t === "td").at(-1)), /^(\+[\d  ]+ tr\.|en cours)$/);
  assert.match(find(rows[0], (n) => n.t === "td")[2].a.title, /^frais .* \+ spread \/ glissement /);
  assert.equal(writes.length, 0);

  // fiche Ω : trois volets, hypothèse de symétrie et limite de 5,7 %
  const g = await vmLoad(["public/greek_text.js"], "globalThis.G = GreekText;"), o = g.G.omega.sequential_gate;
  for (const part of ["mech", "read", "trap"]) assert.ok(o[part]?.length > 300, part);
  assert.match(o.mech, /Ville/); assert.match(o.read, /pb/); assert.match(o.trap, /symétriques/); assert.match(o.trap, /5,7 %/);
  const idx = readFileSync("public/index.html", "utf8"), snap = readFileSync("scripts/snapshot.mjs", "utf8");
  assert.ok(idx.indexOf("fieller_core.js") < idx.indexOf("sequential_core.js") && idx.indexOf("sequential_core.js") < idx.indexOf("alloc_core.js"));
  assert.match(snap, /"fieller_core\.js", "sequential_core\.js"/);
});

test("Allocation sans champion D3 : une ligne de verdict par candidate D2, triée par net, délai en jours", async () => {
  const ctx = await vmLoad(["public/fieller_core.js", "public/sequential_core.js", "public/kelly_core.js", "public/alloc_core.js"], "globalThis.A = AllocCore;");
  const r = rng(8), day = 864e5, mkT = (n, mu, sd, perDay) => Array.from({ length: n }, (_, i) => ({ T: "BTC", side: "long", entry: 1, exit: 1, pnl: mu + gauss(r, sd), fees: 1, exec: 1, tOpen: (i * day) / perDay, tClose: (i * day) / perDay + 1 }));
  const lg = { entries: [
    { id: "w", name: "Gagnante", division: "D2", d2: { book: { capital: 10000, trades: mkT(150, 40, 30, 10), returns: [] } } },
    { id: "u", name: "Floue", division: "D2", d2: { book: { capital: 10000, trades: mkT(40, 10, 40, 4), returns: [] } } },
    { id: "o", name: "Éliminée", division: "OUT", d2: { book: { capital: 10000, trades: mkT(40, 50, 5, 4), returns: [] } } } ] };
  const h = (t, a, ...k) => ({ t, a: a || {}, k: k.flat(Infinity), replaceChildren(...x) { this.k = x.flat(Infinity); } });
  const text = (n) => (n == null || n === false ? "" : typeof n === "string" ? n : (n.k || []).map(text).join(""));
  const find = (n, f, out = []) => { if (n && typeof n === "object") { if (f(n)) out.push(n); (n.k || []).forEach((c) => find(c, f, out)); } return out; };
  const vm = await import("node:vm"), view = vm.createContext({ AllocCore: ctx.A, h, Greek: { omega: () => null }, panel: (title, o, ...b) => h("panel", { title, ...o }, ...b), empty: (s) => h("empty", {}, s),
    App: { views: {}, PAGES: true }, localStorage: { getItem: () => null, setItem: () => { throw new Error("écriture interdite"); } }, Date, Number, JSON, Math, Object, Array, String, console, fetch: async () => ({ ok: true, json: async () => lg }) });
  vm.runInContext(readFileSync("public/alloc.js", "utf8") + "\nglobalThis.V = App.views.alloc;", view);
  const box = { kids: [], append(...x) { this.kids.push(...x); } }; view.V.init(box); await new Promise((res) => setTimeout(res, 20));
  const pnl = find(box.kids[0], (n) => n.t === "panel")[0];
  assert.match(pnl.a.title, /Candidates D2/);
  const rows = find(pnl, (n) => n.t === "tr").slice(1).map((tr) => find(tr, (n) => n.t === "td").map(text));
  assert.equal(rows.length, 2); assert.equal(rows[0][0], "Gagnante"); assert.equal(rows[0][2], "gagne après coûts (prouvé)");
  assert.match(rows[1][2], /^pas encore prouvé : ~[\d  ]+ trades \(≈ (\d+ j|plus d'un an)\) pour confirmer le gain$/);
});
