// Refonte « terminal » du site (05/12/2026) : 5 espaces, sous-onglets, anciennes adresses redirigées, tiroirs grecs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const rd = (f) => readFileSync(new URL("../../" + f, import.meta.url), "utf8");

test("navigation : 5 espaces, chaque sous-onglet rattaché à un espace, anciennes adresses redirigées vers une route existante", () => {
  const core = rd("public/core.js");
  const ctx = vm.createContext({});
  vm.runInContext(core.match(/const SPACES = \[[\s\S]*?\];/)[0] + core.match(/const ROUTES = \[[\s\S]*?\];/)[0] + core.match(/const ALIAS = \{[\s\S]*?\};/)[0]
    + "\nglobalThis.out = { SPACES, ROUTES, ALIAS };", ctx);
  const { SPACES, ROUTES, ALIAS } = ctx.out;
  assert.deepEqual([...SPACES.map((s) => s.id)], ["cockpit", "ligues", "baleines", "macro", "portefeuille"]);
  for (const r of ROUTES) assert.ok(SPACES.some((s) => s.id === r.sp), r.id);
  for (const s of SPACES) assert.ok(ROUTES.some((r) => r.sp === s.id && !r.arch), s.id);
  const ids = new Set(ROUTES.map((r) => r.id));
  for (const [k, v] of Object.entries(ALIAS)) { assert.ok(ids.has(v), `${k} → ${v}`); assert.ok(!ids.has(k), k); }
  for (const old of ["news", "calc", "funding", "histo", "social", "edge", "cot", "opts", "liq", "odds", "tape"]) assert.ok(ALIAS[old], old);
  assert.ok(!ROUTES.some((r) => r.id === "news" || r.id === "calc"));
});

test("tiroirs grecs : chargés avant les vues, Ω en deux paragraphes, aucune persistance", () => {
  const idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs"), greek = rd("public/greek.js");
  assert.match(idx, /core\.js[\s\S]*greek_text\.js[\s\S]*greek\.js[\s\S]*views1\.js/);
  assert.match(snap, /"core\.js", "greek_text\.js", "greek\.js"/);
  assert.doesNotMatch(greek, /localStorage/);
  const ctx = vm.createContext({});
  vm.runInContext(rd("public/greek_text.js") + "\nglobalThis.T = GreekText;", ctx);
  const om = Object.entries(ctx.T.omega);
  assert.ok(om.length >= 25, `${om.length} fiches Ω`);
  for (const [k, v] of om) { assert.ok(v.title, k); assert.equal(v.body.length, 2, k); }
  for (const [k, v] of Object.entries(ctx.T.alpha)) assert.ok(v.title && v.body.length >= 1, k);
});

test("Cockpit : première route, chargé entre les vues et main.js, bougies horaires lues dans le navigateur", () => {
  const core = rd("public/core.js"), idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs"), ck = rd("public/cockpit.js"), main = rd("public/main.js");
  assert.match(core, /const ROUTES = \[\s*\{ id: "cockpit"/); assert.match(core, /ALIAS = \{ dash: "cockpit"/);
  assert.match(idx, /views6\.js[\s\S]*cockpit\.js[\s\S]*main\.js/); assert.match(snap, /"views6\.js", "ligues\.js", "cockpit\.js"/);
  assert.match(ck, /candleSnapshot/); assert.match(ck, /impact === "High"/);
  assert.match(main, /fold\("cockpit", "dash"/);
});

test("fiches α / β : intention dédiée ou thèse, paramètres traduits du Blueprint (poids relatifs, portes, sortie, règles Polymarket)", () => {
  const ctx = vm.createContext({ h: (t, a, ...k) => ({ t, k: k.flat(Infinity) }), Greek: { omega: () => null, alpha: () => null, beta: () => null }, kpi: () => null });
  vm.runInContext(rd("public/greek_text.js") + rd("public/ligues.js") + "\nglobalThis.L = LeagueText;", ctx);
  const L = ctx.L;
  const e = { id: "x", name: "Test", family: "mean_reversion", blueprint: { thesis: "Thèse.", universe: ["ALL_PM"], side: "both", entry: { score_above: 0.39 },
    exit: { stop_atr: 1.3, take_profit_atr: 1.9, max_hold_hours: 6 }, blocks: [{ type: "polymarket_edge", weight: -0.55, params: { min_move: 0.099 } },
      { type: "rsi", weight: 0.45, params: { period: 14, low: 35, high: 70 } }, { type: "odds_band", weight: 0.1, params: { min: 0.15, max: 0.85 } }] } };
  assert.deepEqual([...L.alphaFor(e).body], ["Thèse.", ctx.GreekText?.alpha?.mean_reversion?.body[0] ?? L.alphaFor(e).body[1]]);
  assert.equal(L.alphaFor({ ...e, id: "vault-h3-pm-mean-reversion" }).body.length, 3);
  const b = L.beta(e).body(), txt = JSON.stringify(b);
  assert.match(b[0], /tous les marchés Polymarket du catalogue/); assert.match(b[0], /0,39/);
  assert.match(txt, /efface ce mouvement · pèse 55 %/); assert.match(txt, /RSI 14 : signal d'achat sous 35, de vente au-dessus de 70 \(retour à la moyenne\) · pèse 45 %/);
  assert.match(txt, /Porte de cote : Polymarket seulement entre 15 % et 85 %/);
  assert.match(b[2], /stop à 1,3 × l'ATR, objectif à 1,9 × l'ATR, au plus 6 h/); assert.match(b[2], /4 points de spread/);
  assert.match(L.block({ type: "linear_ml_score", weight: 0.48, params: { features: ["funding", "momentum"], coefs: [-1.3, 0.66] } }), /le funding pousse à la vente \(1,3\), l'élan sur 20 h pousse à l'achat \(0,66\)/);
});

test("lot 4 : Calculateur, Fil d'info et Réseaux retirés, alertes urgentes dans le Journal, liquidations filtrées, horodatage honnête", () => {
  const v2 = rd("public/views2.js"), v3 = rd("public/views3.js"), core = rd("public/core.js"), dr = rd("public/drawer.js"), main = rd("public/main.js");
  assert.doesNotMatch(v2, /App\.views\.calc\b/); assert.doesNotMatch(v3, /App\.views\.(news|social)\b/);
  assert.doesNotMatch(v2 + dr, /location\.hash = "calc"/);
  assert.match(v2, /Alertes urgentes/); assert.match(v2, /l\.list\.length >= 8/);
  assert.doesNotMatch(v2, /"Flux ", h\("em", \{\}, "en direct"\)/);
  assert.match(core, /vu par la collecte le/); assert.match(core, /stamp\(n\.t, "publié le"\)/);
  assert.match(main, /Données hebdomadaires/); assert.match(main, /\["GEX", "gex"\]/);
});
