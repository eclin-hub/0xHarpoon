import test from "node:test";
import assert from "node:assert/strict";
import "../public/studio-core.js";
import { createRequire } from "node:module";
const require=createRequire(import.meta.url);
const H=globalThis.Harpoon, now=Date.parse("2026-12-13T15:10:51Z");
const book={capital:10000,equity:10380.82,curve:[[now,10380.82]],trades:[{pnl:-115.68,exec:1,fees:0},{pnl:507.86}]};
const entry={division:"D2",id:"a",name:"A",d2:{book},verdict:{n:1,trades:2,netUsd:-115.68}};
const s={updatedAt:new Date(now).toISOString(),entries:[entry,{...entry,id:"b"},{...entry,division:"OUT"}]};
test("Parité Ligues, homonymes, verdict lu sans recalcul",()=>{
 const a=H.rows(s);assert.equal(a.length,2);assert.equal(a[0].perf.toFixed(1),"3.8");
 assert.equal(a[0].v,entry.verdict);assert.equal(a[0].logged,1);assert.equal(a[0].residual.toFixed(2),"-11.36");
 assert.throws(()=>H.rows({...s,entries:[entry,entry]}));
 assert.equal(H.rows({...s,entries:[{...entry,verdict:null}]})[0].warning,"Verdict absent");
});
test("Fenêtres sans double compte, clôture à cheval et coût unique",()=>{
 const t=now-72*3600000;
 const a=H.windows({...book,trades:[{tOpen:t-1,tClose:t,pnl:8,fees:0,exec:2},{tOpen:t-1,tClose:t+1,pnl:-11,fees:1,exec:1},{tClose:now,pnl:5}]},now,2);
 assert.deepEqual(a.map(x=>x.net),[null,6,-13]);assert.equal(a[2].cross,1);assert.equal(a[2].excluded,1);assert.equal(a[2].total,null);
});
const side={bookTs:now,minSize:5,asks:[[.45,5],[.5,50]]};
const m=(a=side,b=side)=>({latest:{at:s.updatedAt,yes:a,no:b}});
test("Paires à profondeur réelle et réserve, sans exécution partielle",()=>{
 const v=H.pair(m(),10,0,now);assert.equal(v.q,10.5);assert.equal(v.net,.5);
 assert.ok(H.pair(m(),10,1,now).net<v.net);
 assert.match(H.pair(m({...side,asks:[[.45,5]]}),10,0,now).why,/Profondeur/);
 assert.match(H.pair(m({...side,minSize:30}),10,0,now).why,/minimum/);
});
test("Troncature du journal à 10 niveaux distinguée d'un carnet trop mince",()=>{
 const cut={...side,asks:[[.45,5]],levels:{bid:0,ask:14}};
 assert.match(H.pair(m(cut),10,0,now).why,/tronquée/);
 assert.match(H.pair(m({...side,asks:[[.45,5]],levels:{bid:0,ask:1}}),10,0,now).why,/insuffisante/);
});
test("Studio : fraîcheur des carnets jugée sur l'horodatage des Ligues affichées",()=>{
 const src=require("node:fs").readFileSync("public/studio.js","utf8");
 assert.match(src,/const ref=Date\.parse\(snapshot\.updatedAt\)/);assert.match(src,/H\.pair\(m,budget,reserve,ref\)/);
 assert.ok(H.pair(m(),25,0,now+3600001).why);    // journal plus vieux d'une heure que les Ligues : écarté
});
test("Horloges manquantes, décalées, relevé périmé",()=>{
 for(const t of [null,now-1001])assert.ok(H.pair(m({...side,bookTs:t}),25,0,now).why);
 assert.ok(H.pair(m(),25,0,now+3600001).why);
});
test("Portage à l’équilibre et inversion",()=>{
 assert.equal(H.carry(100,10,2,15,5).net,0);
 assert.equal(H.carry(100,10,-2,15,5).net,-.4);
});
