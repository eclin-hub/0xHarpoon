// Verdict après coûts : règle unique de montée / descente D3, publiée dans leagues.json et lue telle quelle par la page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { pocketVerdict, tradeCost, VERDICT_CFG } from "../../lib/paper/verdict.mjs";
import { tradeMetrics, SIM } from "../../lib/paper/blueprint_eval.mjs";

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r, sd) => { const u = 1 - r(), v = r(); return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const H = 3600e3, T0 = Date.UTC(2026, 11, 1);
// trade perp à coûts journalisés ; pnl net (le simulateur déduit déjà frais et glissement)
const perp = (pnl, i, perDay = 24) => ({ T: "BTC", side: "long", entry: 100, exit: 101, pnl, ret: pnl / 10_000, fees: 1, exec: 0.5, tOpen: T0 + (i * 24 * H) / perDay, tClose: T0 + (i * 24 * H) / perDay + H });
const series = (seed, n, mu, sd, perDay) => { const r = rng(seed); return Array.from({ length: n }, (_, i) => perp(mu + gauss(r, sd), i, perDay)); };

test("coûts d'un trade : journalisés, perp reconstitué depuis le simulateur, Polymarket antérieur non couvert", () => {
  assert.deepEqual(tradeCost({ fees: 1, exec: 2, pnl: 5 }), { fees: 1, exec: 2, src: "journal" });
  const qty = 2, t = { T: "ETH", side: "long", entry: 100, exit: 110, qty, pnl: qty * 10 - SIM.fee * qty * 210 };
  const c = tradeCost(t); assert.equal(c.src, "estimé"); assert.ok(Math.abs(c.fees - SIM.fee * qty * 210) < 1e-12); assert.ok(c.exec > 0);
  assert.equal(tradeCost({ T: "PM:0xabc|Yes", side: "long", entry: 0.4, exit: 0.5, pnl: 10 }), null);
  assert.equal(tradeCost({ T: "BTC", pnl: 10 }), null);                       // sans prix : non couvert
});

test("verdict : textes, montée seulement à 30 trades avec gain certifié, descente sur perte certifiée", () => {
  const win = pocketVerdict(series(1, 80, 40, 30, 10));
  assert.equal(win.promotable, true); assert.equal(win.text, "gagne après coûts (prouvé)"); assert.equal(win.tone, "up"); assert.equal(win.n, 80);
  assert.ok(win.csLowBp > 0); assert.equal(win.priorStdBp, 100); assert.ok(Math.abs(win.feesUsd - 80) < 1e-9 && Math.abs(win.execUsd - 40) < 1e-9);
  const early = pocketVerdict(series(1, 20, 40, 5, 10));
  assert.equal(early.status, "CERTIFIE_POSITIF"); assert.equal(early.promotable, false); assert.equal(early.text, "gain prouvé, en attente de 30 trades (20 / 30)");
  const lose = pocketVerdict(series(2, 80, -40, 30, 10));
  assert.equal(lose.demote, true); assert.equal(lose.promotable, false); assert.equal(lose.text, "perd après coûts (prouvé)");
  const fuzzy = pocketVerdict(series(3, 40, 10, 40, 4));
  assert.match(fuzzy.text, /^pas encore prouvé : ~[\d  ]+ trades \(≈ (\d+ j|plus d'un an)\) pour confirmer le gain$/);
  assert.equal(fuzzy.daysToCertify, Math.ceil(fuzzy.tradesToCertify / fuzzy.perDay));
  assert.equal(pocketVerdict(series(4, 3, 10, 10, 4)).text, "trop tôt : 3 trades avec coûts");
  assert.equal(pocketVerdict([]).text, "trop tôt : 0 trade avec coûts");
  // ordre de clôture, pas d'arrivée ; trades non couverts écartés
  const s = series(5, 60, 20, 30, 10), mixed = [...s].reverse().concat([{ T: "PM:x|Yes", side: "long", entry: 0.5, exit: 0.9, pnl: 4000 }]);
  assert.deepEqual(pocketVerdict(mixed), { ...pocketVerdict(s), trades: 61, perDay: pocketVerdict(mixed).perDay });
  // ligue météo : trades réglés au prix payé, coût dans le prix (fees / exec inconnus), a priori Polymarket
  const z = pocketVerdict([{ token: "1", pnl: 12, closedAt: "2026-12-01T00:00:00Z" }, { token: "2", pnl: -3, closedAt: "2026-12-02T00:00:00Z" }], { covered: () => ({ fees: null, exec: null }) });
  assert.equal(z.n, 2); assert.equal(z.priorStdBp, 250); assert.equal(z.feesUsd, null);
});

test("règle D3 sur 500 stratégies sans avantage, réévaluée après chaque trade : fausses montées ≤ 5 % (ancienne règle : plus de 50 %)", () => {
  const r = rng(9); let oldRule = 0, newRule = 0; const N = 500;
  for (let p = 0; p < N; p++) {
    const tr = []; let o = false, nw = false;
    for (let i = 0; i < 100; i++) {
      const ret = gauss(r, 0.003); tr.push({ T: "BTC", side: "long", entry: 100, exit: 101, pnl: ret * 10_000, ret, fees: 1, exec: 0.5, tOpen: i * H, tClose: i * H + 1, bars: 1 });
      if (!o && tr.length >= 15) { const m = tradeMetrics(tr); o = m.psr >= 0.75 && m.profitFactor >= 1.3; }
      if (!nw) nw = pocketVerdict(tr).promotable;
    }
    oldRule += o; newRule += nw;
  }
  assert.ok(oldRule / N > 0.5, `ancienne règle ${oldRule / N}`);
  assert.ok(newRule / N <= 0.05, `nouvelle règle ${newRule / N}`);
  assert.equal(VERDICT_CFG.minTrades, 30);
});

// rendu de la page Allocation (h minimal, sans DOM) : la page lit entry.verdict, aucun calcul statistique
async function renderAlloc(lg) {
  const writes = [], h = (t, a, ...k) => ({ t, a: a || {}, k: k.flat(Infinity), replaceChildren(...x) { this.k = x.flat(Infinity); }, append(...x) { this.k.push(...x.flat(Infinity)); } });
  const ctx = vm.createContext({ h, Greek: { omega: (k) => h("omega", { k }) }, panel: (title, o, ...b) => h("panel", { title, ...o }, ...b), empty: (s) => h("empty", {}, s),
    App: { views: {}, PAGES: true }, localStorage: { getItem: () => null, setItem: (...x) => writes.push(x) }, Date, Number, JSON, Math, Object, Array, String, console,
    fetch: async () => ({ ok: true, json: async () => lg }) });
  vm.runInContext(readFileSync("public/alloc_core.js", "utf8") + "\n" + readFileSync("public/alloc.js", "utf8") + "\nglobalThis.V = App.views.alloc;", ctx);
  const box = { kids: [], append(...x) { this.kids.push(...x); } }; ctx.V.init(box); await new Promise((res) => setTimeout(res, 20));
  return { root: box.kids[0], writes };
}
const text = (n) => (n == null || n === false ? "" : typeof n === "string" ? n : (n.k || []).map(text).join(""));
const find = (n, f, out = []) => { if (n && typeof n === "object") { if (f(n)) out.push(n); (n.k || []).forEach((c) => find(c, f, out)); } return out; };
const entry = (id, division, trades, extra = {}) => ({ id, name: id, division, d2: { book: { capital: 10_000, trades, returns: [] }, metrics: { maxDrawdown: 0.05 } }, verdict: pocketVerdict(trades), ...extra });

test("page Allocation : verdict publié lu tel quel, 4 colonnes, vue D2 tant que D3 est vide", async () => {
  const { root, writes } = await renderAlloc({ entries: [entry("Floue", "D2", series(3, 40, 10, 40, 4)), entry("Gagnante", "D2", series(1, 80, 40, 30, 10)), entry("Sortie", "OUT", series(6, 40, 50, 5, 4))] });
  const pnl = find(root, (n) => n.t === "panel")[0];
  assert.match(text({ k: [pnl.a.title].flat() }), /Stratégies D2/);
  const heads = find(pnl, (n) => n.t === "th").map(text);
  assert.deepEqual(heads, ["Poche", "Gain net", "Coûts", "Verdict"]);
  const rows = find(pnl, (n) => n.t === "tr").slice(1).map((tr) => find(tr, (n) => n.t === "td"));
  assert.equal(rows.length, 2); assert.equal(text(rows[0][0]).startsWith("Gagnante"), true);
  assert.equal(text(rows[0][3]), "gagne après coûts (prouvé)"); assert.equal(text(rows[0][2]), "120 $"); assert.equal(rows[0][2].a.title, "frais 80 $ + spread / glissement 40 $");
  assert.match(rows[0][1].a.title, /IC à tout instant \[\+/);
  assert.equal(writes.length, 0);
  // avec des champions D3 : allocation, puis le même tableau pour les champions
  const d3 = await renderAlloc({ entries: [entry("Champion", "D3", series(1, 80, 40, 30, 10), { d2: { book: { capital: 10_000, trades: series(1, 80, 40, 30, 10), returns: [[T0, 0.001], [T0 + H, -0.001]] }, metrics: { maxDrawdown: 0.05 } } })] });
  const titles = find(d3.root, (n) => n.t === "panel").map((p) => text({ k: [p.a.title].flat() }));
  assert.ok(titles.some((t) => /Stratégies D3 · performance nette de coûts/.test(t)), titles.join(" | "));
});

test("aucune copie navigateur des noyaux statistiques : la page n'en charge plus", () => {
  const idx = readFileSync("public/index.html", "utf8"), snap = readFileSync("scripts/snapshot.mjs", "utf8"), core = readFileSync("public/alloc_core.js", "utf8"), view = readFileSync("public/alloc.js", "utf8");
  for (const f of ["fieller_core.js", "kelly_core.js", "sequential_core.js"]) { assert.equal(idx.includes(f), false, f); assert.equal(snap.includes(f), false, f); }
  assert.equal(/computeAnytime|costShare|KellyCore|SequentialCore|FiellerCore|tradeCost/.test(core + view), false);
  assert.match(view, /e\.verdict|entry\.verdict/);
});
