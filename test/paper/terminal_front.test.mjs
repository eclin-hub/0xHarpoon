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
  assert.match(idx, /views6\.js[\s\S]*cockpit\.js[\s\S]*main\.js/); assert.match(snap, /"views6\.js", "cockpit\.js"/);
  assert.match(ck, /candleSnapshot/); assert.match(ck, /impact === "High"/);
  assert.match(main, /fold\("cockpit", "dash"/);
});
