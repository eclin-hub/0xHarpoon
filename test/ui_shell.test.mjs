// Coquille commune : chaque page l'utilise, le site publié embarque ses fichiers, les animations respectent le système.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { common, tally } from "../public/agentic-core.js";

const rd = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const PAGES = ["agentic-trading.html", "agentic-essais.html", "ledger.html", "studio.html", "prop-lab.html"];

test("pages autonomes : même navigation, mêmes jetons, fichiers publiés", () => {
  for (const f of PAGES) { const s = rd("public/" + f); assert.ok(s.includes(`data-shell="${f}"`), f); assert.match(s, /href="ui\.css"/, f); assert.match(s, /src="nav\.js"/, f); assert.doesNotMatch(s, /class="(topbar|subnav)"/, f); }
  const snap = rd("scripts/snapshot.mjs");
  for (const f of ["ui.css", "nav.js", "motion.js", "agentic-core.js", "vendor/gsap.min.js", "fonts/archivo.woff2", "fonts/OFL.txt"]) { assert.ok(existsSync(new URL("../public/" + f, import.meta.url)), f); assert.ok(snap.includes(f), f); }
});

test("animations : coupées si le système le demande ou si GSAP manque", () => {
  const m = rd("public/motion.js"); assert.match(m, /prefers-reduced-motion/); assert.match(m, /typeof gsap/);
  assert.match(rd("public/ui.css"), /prefers-reduced-motion/);
});

test("preuves : une règle non prouvée n'est jamais comptée exploitable ; relevés communs = intersection des décisions", () => {
  assert.deepEqual(tally(["insuffisant", "non prouvée", "abandonnée"].map((formal) => ({ formal }))).ok, 0);
  const h = (id, ...at) => ({ id, decisions: at.map((t) => ({ slot: t, target: 0 })), decisionsCount: at.length, holds: 0 });
  assert.equal(common([h("a", 1, 2, 3), h("b", 2, 3, 4)]).decided, 2);
});
