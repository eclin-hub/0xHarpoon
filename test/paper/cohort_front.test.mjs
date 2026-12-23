import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../../public/views6.js", import.meta.url), "utf8");
const code = src.slice(src.indexOf("  function d2Match() {"), src.indexOf("  function infinity() {"));
const h = (tag, attrs, ...children) => ({tag, attrs, children});
const render = (arena, arenaLegacy) => {
  const ctx=vm.createContext({D:{arena, arenaLegacy}, h, empty: text=>text, panel:(title, attrs, ...children)=>h("panel",attrs,title,...children), drawer:(title, child)=>h("drawer",{},title,child), tbl:(head, rows)=>h("table",{},head,rows), pctv: x => (x*100).toFixed(2)+"%", when:x=>String(x ?? "-")});
  vm.runInContext(code+"\nglobalThis.out=d2Match();",ctx);
  return ctx.out;
};
const fixture = (version, name, frames=5) => ({version,status:"observing",since:1000,lastT:2000,capital:10000,accounts:["A","B"].flatMap(arm=>Array.from({length:6},(_,i)=>({arm,slot:arm+(i+1),name,source:"D1 registry",trades:3,totalReturn:.02,maxDrawdown:.01,marketFrames:frames,waitingFrames:2})))});
const t = x=>JSON.stringify(x);
test("cohort V2 and V1 render with distinct source and historical labels",()=>{
  const out=render(fixture(2,"NEW"),fixture(1,"OLD"));
  const current=t(out.children.slice(1,3)), history=t(out.children[3]);
  assert.match(current,/NEW/);assert.doesNotMatch(current,/OLD/);assert.match(current,/d2_challengers_v2.json/);assert.match(current,/2.00%/);
  assert.match(history,/OLD/);assert.doesNotMatch(history,/NEW/);assert.match(history,/Archive gelée/);assert.match(history,/Rendement historique figé/);
});
test("missing V2 never falls back to V1",()=>{
  const out=render(null,fixture(1,"OLD")), current=t(out.children.slice(1,3));
  assert.match(current,/Aucun résultat actuel disponible/);assert.doesNotMatch(current,/OLD|2.00%|0\/6/);assert.match(t(out.children[3]),/OLD/);
});
test("wrong version rejected and missing V1 stays unavailable",()=>{
  const out=t(render(fixture(1,"WRONG"),null));
  assert.match(out,/Aucun résultat actuel disponible/);assert.match(out,/Archive v1 indisponible/);assert.doesNotMatch(out,/WRONG/);
});
test("waiting roster unknown counts are not converted to zero, warmup has no score",()=>{
  const waiting=t(render({version:2,status:"waiting-roster",available:{a:3}},null));
  assert.match(waiting,/3\/6/);assert.match(waiting,/—\/6/);assert.doesNotMatch(waiting,/0\/6/);
  const warm=t(render(fixture(2,"WARM",0),null));
  assert.match(warm,/Couverture des prix encore insuffisante/);assert.doesNotMatch(warm,/2.00%/);
});
test("data contract uses distinct files and clears current source on load failure",()=>{
  assert.match(src,/get\("d2_challengers_v2.json"\)/);assert.match(src,/get\("d2_challengers.json"\)/);
  assert.match(src,/catch \(e\) \{ Object.assign\(D, \{ arena: null, arenaLegacy: null/);
});

test("match et météo retirés du parcours principal, mais accessibles sans effacer les expérimentations", () => {
  const rd = f => readFileSync(new URL("../../public/" + f, import.meta.url), "utf8");
  const core = rd("core.js"), brief = rd("brief.js");
  assert.match(core, /main = rs.filter\(\(r\) => !r.arch && !r.archiveOnly\)/);
  assert.match(core, /h\("details", \{ class: "archive-nav"[\s\S]*retired.map\(link\)/);
  assert.match(core, /archived && \$\("archive-nav"\)\) \$\("archive-nav"\).open = true/);
  assert.doesNotMatch(core, /jump\("ligues-match"/);
  assert.match(src, /App.views\["ligues-match"\] = makeXAlpha\("match"\)/);
  assert.match(src, /if \(mode === "match"\) return z.box.replaceChildren\(d2Match\(\)\)/);
  const ligues = src.slice(src.indexOf("  function leagues()"), src.lastIndexOf("  function render()"));
  assert.doesNotMatch(ligues, /d2Match\(/);
  const files = brief.match(/const FILES = \{[\s\S]*?\};/)[0];
  assert.doesNotMatch(files.match(/cockpit: \[.*?\]/)[0], /zephyr/);
  assert.doesNotMatch(brief.match(/cockpit: \(S\) => .*$/m)[0], /weather|zephyr/);
  assert.match(brief, /zephyr: \(\) => \[weather\(\)/);
});
test("champs v2 : amorçage sans rendement ni score, trades retenus / total, défauts connus près de l'archive ; v1 inchangée", () => {
  const f=(scored,ready)=>{const x=fixture(2,"V2");x.history=[{scope:"match D2 version 1",status:"non validé, gelé",defects:["cote répétée"]}];x.accounts.forEach(a=>Object.assign(a,{scoredTrades:scored,warmup:{bars:15,series:4,ready}}));return x;};
  const cold=render(f(0,1),fixture(1,"OLD")), current=t(cold.children.slice(1,3));
  assert.match(current,/amorçage/);assert.match(current,/0 \/ 3/);assert.match(current,/1\/4/);assert.match(current,/Amorçage en cours/);assert.doesNotMatch(current,/2\.00%/);
  const archive=t(cold.children[3]);assert.match(archive,/match D2 version 1 · non validé, gelé : cote répétée/);assert.match(archive,/2\.00%/);assert.doesNotMatch(archive,/Séries prêtes|0 \/ 3/);
  const warm=t(render(f(2,4),null));assert.match(warm,/2 \/ 3/);assert.match(warm,/2\.00%/);assert.match(warm,/comprend aussi les trades d'amorçage/);
  const mixed=f(2,4);mixed.accounts[0].scoredTrades=0;assert.match(t(render(mixed,null)),/Amorçage en cours/);
});
