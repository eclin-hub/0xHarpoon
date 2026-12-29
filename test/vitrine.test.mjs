// Atlas : chiffres du registre, presentation facultative, 3D a la demande.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

const rd = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const ctx = vm.createContext({}); vm.runInContext(rd("public/crible-core.js"), ctx); const { Crible } = ctx;
const s = (id, status, pf, ...past) => ({ id, name: id, status, source: "GitHub", d1Stats: { profitFactor: pf, trades: 20 }, dates: { createdAt: "2026-12-01T00:00:00Z" }, history: past.map((x) => ({ status: x })) });
const L = { updatedAt: "2026-12-25T00:00:00Z", strategies: [s("a", "D1_OUT", 0.8), s("b", "D1_OUT", null), s("c", "D1_QUALIFIED", 1.4), s("d", "D2_OUT", 1.5, "D2_ACTIVE"), s("e", "D3_RELEGATED", 1.6, "D3_CHAMPION")] };

test("crible : chaque stratégie est comptée une fois ; reléguée n'est ni retenue ni rejetée", () => {
  const f = Crible.funnel(L);
  assert.equal(f.total, 5); assert.equal(f.out + f.open, f.total); assert.equal(f.lab, 2); assert.equal(f.sim, 1); assert.equal(f.held, 0); assert.equal(f.down, 1); assert.equal(f.simEver, 2); assert.equal(f.selEver, 1);
  assert.equal(Crible.funnel({ strategies: [] }), null); assert.equal(Crible.funnel(null), null);
});

test("crible : l'équilibre est à zéro, l'échelle est bornée, sans opération rien n'est placé", () => {
  assert.equal(Crible.level(1), 0); assert.ok(Crible.level(2) > 0 && Crible.level(0.5) < 0); assert.equal(Crible.level(1000), 1); assert.equal(Crible.level(null), null);
});

test("vitrine : tous les comptes affichés sont relus dans le registre", () => {
  const h = rd("public/vitrine.html"), f = Crible.funnel(L), keys = [...h.matchAll(/data-n="(\w+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 10); for (const k of keys) assert.ok(Number.isFinite(f[k]), k);
  assert.match(h, /ondulations sont illustratives/); assert.match(h, /Capital fictif, aucun ordre réel/);
});

test("vitrine : présentation facultative et accès direct au terminal", () => {
  const h = rd("public/vitrine.html"), index = rd("public/index.html"), nav = rd("public/nav.js");
  assert.ok((h.match(/href="index\.html"/g) || []).length >= 3);
  assert.doesNotMatch(index, /location\.replace\(["']vitrine\.html/);
  assert.match(nav, /href: "vitrine\.html"/);
});

test("vitrine : Three.js à la demande, repli 2D sans WebGL ou si le système limite les animations, boucle arrêtée hors écran", () => {
  const h = rd("public/vitrine.html"), j = rd("public/vitrine.js"), sc = rd("public/vitrine-scene.js");
  assert.doesNotMatch(h, /three/); assert.match(j, /await import\("\.\/vitrine-scene\.js"\)/); assert.match(j, /prefers-reduced-motion/); assert.match(j, /IntersectionObserver/); assert.match(j, /document\.hidden/); assert.match(sc, /cancelAnimationFrame/);
  assert.equal((h.match(/<canvas/g) || []).length, 1); assert.doesNotMatch(h + j + sc, /https?:\/\/(?!www\.w3\.org)/);
});

test("vitrine : fichiers présents et publiés avec le site", () => {
  const snap = rd("scripts/snapshot.mjs");
  for (const f of ["vitrine.html", "vitrine.css", "vitrine.js", "vitrine-scene.js", "crible-core.js", "crible.js", "vendor/three.min.js", "vendor/three.LICENSE.txt", "vendor/ScrollTrigger.min.js", "media/crible.webp"]) { assert.ok(existsSync(new URL("../public/" + f, import.meta.url)), f); assert.ok(snap.includes(f), f); }
  for (const f of ["signal", "decision", "validation", "m-signal", "m-decision", "m-validation"]) for (const e of ["mp4", "webp"]) assert.ok(readFileSync(new URL(`../public/media/${f}.${e}`, import.meta.url)).length > 1000, f + "." + e);
});

test("pistes explorées : 8 à 15 intitulés, statut nommé ; celles du registre suivent le registre", () => {
  const h = rd("public/vitrine.html").match(/<section class="trails"[\s\S]*?<\/section>/)[0], T = { out: "Rejeté", live: "En cours", open: "Non confirmé", done: "Testé" }, li = [...h.matchAll(/<li><b>(.+?)<\/b><span>(.+?)<\/span><i data-s="(\w+)"(?: data-trail="(\w+)")?>(.+?)<\/i><\/li>/g)];
  assert.equal(li.length, h.match(/<li>/g).length); assert.ok(li.length >= 8 && li.length <= 15); for (const m of li) { assert.equal(T[m[3]], m[5]); if (m[4]) assert.ok(Crible.TRAILS[m[4]], m[4]); } assert.match(h, /href="ledger\.html"/);
  const x = (status, name) => ({ ...s(name, status, 1), family: "trend_breakout" }), at = (...S) => Crible.trail({ strategies: S }, "tendance");
  assert.equal(at(x("D1_OUT", "a"), x("D2_OUT", "b")), "out"); assert.equal(at(x("D1_OUT", "a"), x("D1_QUALIFIED", "b")), "live"); assert.equal(at(), null); assert.equal(Crible.trail(null, "tendance"), null);
});

test("crible : en cours = en simulation + reléguées suivies ; les désillusions ont perdu sur prix observés ; le parcours se referme", () => {
  const f = Crible.funnel(L); assert.equal(f.running, 1); assert.equal(f.lab + f.wait + f.simEver, f.total); assert.equal(f.sim + f.running + f.held, f.simEver);
  const P = Crible.path(f); assert.equal(P.length, 4); assert.equal(P[0][1], f.total); assert.equal(P[3][1], f.held);
  const lose = { ...s("x", "D2_OUT", 2, "D2_ACTIVE"), d2Stats: { profitFactor: 0.6, trades: 9 } }, win = { ...s("y", "D2_OUT", 3, "D2_ACTIVE"), d2Stats: { profitFactor: 1.2, trades: 9 } };
  assert.equal(Crible.fallen(Crible.threads({ strategies: [lose, win, ...L.strategies] })).map((t) => t.id).join(), "x");
});

test("V3: comparaison nette et deux temoins visibles, justification a la demande", () => {
  const h=rd("public/agentic-trading.html"), css=rd("public/agentic-live.css");
  assert.match(h, /<details class="rationale">/);
  assert.match(h, /Net %<\/th><th scope="col">Vs cash<\/th><th scope="col">Vs achat<\/th>/);
  assert.match(css, /\.live tr:not\(\.det\)>:nth-child\(5\)\{display:block;\}/);
});
test("atlas: stage cohorts follow historical admission, and empty stage stays empty", () => {
  const f=Crible.funnel(L), counts=[f.total,f.simEver,f.selEver,f.held];
  assert.deepEqual([0,1,2,3].map(i=>Crible.threads(Crible.stageLedger(L,i)).length),counts);
  assert.equal(Crible.stageLedger(null,2),null);
  assert.ok(Crible.stageLedger(L,1).strategies.some(s=>s.id==="d"));
  assert.ok(Crible.stageLedger(L,2).strategies.some(s=>s.id==="e"));
  assert.equal(Crible.stageLedger(L,3).strategies.length,0);
});

test("sonde: one strategy per ray, gates preserve ledger membership without fabricated counts", () => {
  const rays=Crible.sounder(L); assert.equal(rays.length,Crible.funnel(L).total);
  assert.equal(new Set(rays.map(r=>r.t.id)).size,rays.length);
  assert.deepEqual(Array.from([0,1,2,3], i=>rays.filter(r=>r.stage>=i).length),[5,2,1,0]);
  assert.equal(Crible.sounder(null).length,0);
  assert.equal(rays.find(r=>r.t.id==="a").stage,0);
  assert.equal(rays.find(r=>r.t.id==="e").stage,2);
});

test("sonde: filters use observed stages and rejection status, preserving the original index", () => {
  const rays=Crible.sounder(L), idx=(v)=>Array.from(Crible.sounderFilter(rays,v), r=>r.t.id);
  assert.deepEqual(idx("stage:0"),["a","b","c","d","e"]);
  assert.deepEqual(idx("stage:1"),["d","e"]);
  assert.deepEqual(idx("stage:2"),["e"]);
  assert.deepEqual(idx("stage:3"),[]);
  assert.deepEqual(idx("out"),["a","b","d"]);
  assert.deepEqual(idx("open"),["c","e"]);
  assert.deepEqual(idx("unknown"),[]);
});
test("sonde: pair reports real PF and counts, keeps missing as null and zero as measured", () => {
  const a={...s("a","D1_OUT",0),d2Stats:{profitFactor:0,trades:0}}, b=s("b","D1_QUALIFIED",null);
  const rays=Crible.sounder({strategies:[a,b]});
  const result=Crible.sounderPair(rays,"a","b");
  assert.equal(result[0].pf,0); assert.equal(result[0].livePf,0);assert.equal(result[0].liveTrades,0);
  assert.equal(result[1].pf,null);assert.equal(result[1].livePf,null);assert.equal(result[1].liveTrades,null);
  assert.equal(Crible.sounderPair(rays,"a","a"),null);assert.equal(Crible.sounderPair(rays,"a","missing"),null);
});


test("hadal: documentary survey has a mark per actual ledger record and disjoint statuses",async()=>{
 const {surveyRecords}=await import("../public/survey.js"),r=surveyRecords(L,Crible),f=Crible.funnel(L);
 assert.equal(r.length,f.total);assert.equal(new Set(r.map(x=>x.id)).size,f.total);
 assert.equal(r.filter(x=>x.kind==="out").length,f.out);assert.equal(r.filter(x=>x.kind==="followed").length,f.followed);
 assert.equal(r.filter(x=>x.kind==="held").length,f.held);assert.equal(f.out+f.followed+f.held,f.total);
 assert.deepEqual(Array.from([0,1,2,3],i=>r.filter(x=>x.stage>=i).length),[f.total,f.simEver,f.selEver,f.held]);
 assert.equal(surveyRecords(null,Crible).length,0);
});
test("hadal: snapshots, accessible paper warning, lazy Three.js only in the actual data atlas",()=>{
 const h=rd("public/vitrine.html"), j=rd("public/survey.js"), motion=rd("public/descent.js"), index=rd("public/index.html"),snap=rd("scripts/snapshot.mjs");
 assert.match(h,/id="hadalHero"/);assert.match(h,/Capital fictif, aucun ordre réel/);assert.match(h,/id="surveyDate">ND/);
 assert.ok(h.indexOf("hadal-cta")<h.indexOf("hadal-survey"));
 assert.doesNotMatch(h,/abyss\.js|abyssCanvas/);assert.doesNotMatch(index,/survey\.js|hadal-wide/);
 assert.match(motion,/prefers-reduced-motion/);assert.match(motion,/document\.hidden/);assert.match(j,/ledger\.html\?strategie/);
 for(const f of ["survey.js","descent.css","descent.js","media/descent.jpg","media/hadal-wide.webp","media/hadal-mobile.webp"]){assert.ok(existsSync(new URL("../public/"+f,import.meta.url)));assert.ok(snap.includes(f));}
});

test("descent: cover motion is finite, opt-in and does not change the evidence data",()=>{
 const h=rd("public/vitrine.html"),j=rd("public/descent.js"), survey=rd("public/survey.js");
 assert.match(h,/id="descentMotion"[^>]*aria-pressed="false" disabled/);
 assert.match(j,/button.addEventListener\("click",play\)/);
 assert.match(j,/onComplete:stop/);assert.doesNotMatch(j,/repeat\s*:/);
 assert.match(j,/timeline\?\.kill\(\)/);assert.match(j,/visibilitychange/);
 assert.match(j,/IntersectionObserver/);assert.match(j,/clearProps:"transform"/);
 assert.doesNotMatch(j,/data-n|fetch\(/);assert.match(survey,/core.sounder\(ledger\)/);
});

test("preuves : page publiée, reliée à la vitrine, chiffres repris à l'identique, sources figées, aucune adresse", () => {
  const h = rd("public/vitrine.html"), p = rd("public/preuves.html");
  assert.match(h, /href="preuves\.html"/); assert.ok(rd("scripts/snapshot.mjs").includes('"preuves.html"'));
  const own = h.match(/<section class="proof-section" id="controles"[\s\S]*?<\/section>/)[0];
  for (const [, v] of own.matchAll(/<dd><b>(.+?)<\/b>/g)) assert.ok(p.includes(`<b>${v}</b>`), v);
  const src = [...p.matchAll(/href="(https:[^"]+)"/g)].map((m) => m[1]);
  assert.equal(src.length, 4); for (const u of src) assert.match(u, /\/blob\/[0-9a-f]{40}\/docs\/research\/\w+\.md$/);
  assert.doesNotMatch(h + p, /0x[0-9a-f]{40}/i); assert.match(p, /aucun ordre réel/); assert.match(p, /Aucun avantage de marché/);
});
