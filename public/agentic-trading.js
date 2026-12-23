import { replay } from "./agentic-engine.js";
import { fusionExperiment } from "./agentic-fusion.js";
const $=id=>document.getElementById(id);
let loaded=null,result=null,bundled=false;
const money=x=>Number.isFinite(x)?x.toLocaleString("fr-FR",{maximumFractionDigits:2}):"Inconnu";
const pct=x=>Number.isFinite(x)?(100*x).toFixed(2)+" %":"Inconnu";
const node=(tag,text,klass)=>{const e=document.createElement(tag);e.textContent=text;if(klass)e.className=klass;return e};
function rows(target,values){const body=$(target);body.replaceChildren(...values.map(row=>{const tr=document.createElement("tr");for(const v of row){const cell=node("td","");if(v instanceof Node)cell.append(v);else cell.textContent=String(v??"Inconnu");tr.append(cell);}return tr}));}
function chart(r){
 const s=$("equity"),ns="http://www.w3.org/2000/svg", colors=["#77b7ff","#a9b5c3","#73d6a5","#e4b760"];
 s.replaceChildren();$("legend").replaceChildren();
 const all=r.runs.flatMap(x=>x.equity.map(y=>y.value)),min=Math.min(...all,r.cfg.capital),max=Math.max(...all,r.cfg.capital),dy=max-min||1;
 const add=(tag,attrs,text)=>{const el=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);if(text)el.textContent=text;s.append(el);return el};
 for(let i=0;i<5;i++){const y=20+200*i/4;add("line",{x1:80,y1:y,x2:740,y2:y,stroke:"#303b46"});add("text",{x:5,y:y+4,fill:"#a9b5c3","font-size":11},money(max-dy*i/4));}
 r.runs.forEach((v,i)=>{const data=v.equity.map((p,j)=>[80+j*660/(v.equity.length-1||1),20+200*(max-p.value)/dy].join(",")).join(" ");
 add("polyline",{points:data,fill:"none",stroke:colors[i],"stroke-width":i===0?3:2});const label=node("span",v.name);label.style.color=colors[i];$("legend").append(label);});
}
function proof(d){
 const det=node("details",""), sum=node("summary","Preuves & prompt");det.append(sum);
 det.append(node("p","SHA-256 du prompt : "+String(d?.model?.promptSha256??"absent")));
 for(const e of (Array.isArray(d?.evidence)?d.evidence:[])){
   det.append(node("p",String(e?.id??"preuve")+" · "+String(e?.digest??"")+" · SHA-256 "+String(e?.sha256??"absent")+" · "+String(e?.hashScope??"empreinte déclarée")));
   try{const u=new URL(e.url);if(u.protocol==="https:"){const a=node("a","Source déclarée");a.href=u.href;a.rel="noopener noreferrer";a.target="_blank";det.append(a);}}catch{}
 }
 if(typeof d?.prompt==="string")det.append(node("p",d.prompt));return det;
}
function perform(){
 $("error").textContent="";result=null;$("export").disabled=true;$("results").hidden=true;$("decisions").hidden=true;
 if(!loaded){$("error").textContent="Importez une trace.";return;}
 try{
 const r=replay(loaded.tape,loaded.decisions,{capital:Number($("capital").value),feeBps:Number($("fee").value),maxAgeMs:Number($("age").value)*3600000});
 result=r;$("trace").textContent=String(loaded.label||"Trace importée : origine et décisions non authentifiées")+" · "+r.first+" → "+r.last+" · funding : "+r.funding;
 const k=[["Couverture",pct(r.coverage)],["Rejetées",r.counts.rejected],["Sans décision planifiée",r.noDecisionBars],["Décisions exécutées",r.counts.executed]];
 $("kpis").replaceChildren(...k.map(([l,v])=>{const e=node("div","");e.append(node("small",l),node("b",String(v)));return e}));
 rows("metrics",r.runs.map(x=>[x.name+(x.bankrupt?" · INSOLVABLE":""),money(x.end),pct(x.netReturn),pct(x.maxDrawdown),x.turnover.toFixed(2)+"×",money(x.fees),money(x.funding)]));
 rows("log",r.records.map(x=>[String(x.id)+" · "+(x.decision?.model?.id??"inconnu")+" / "+(x.decision?.model?.version??"inconnu"),[x.decision?.observedAt,x.decision?.decisionAt,x.executionAt].filter(Boolean).join(" → "),String(x.decision?.target??"—")+" / "+String(x.decision?.confidence??"—"),x.status,x.reason+" · "+String(x.decision?.rationale??""),proof(x.decision)]));
 $("comparable").textContent=r.comparability;
 if(Array.isArray(loaded.provenanceNotes)&&bundled)$("provenance").replaceChildren(...loaded.provenanceNotes.map(x=>node("li",x)));else $("provenance").replaceChildren();$("limits").replaceChildren(...r.limits.map(x=>node("li",x)));
 chart(r);$("results").hidden=false;$("decisions").hidden=false;$("export").disabled=false;
 }catch(e){$("error").textContent=e.message;}
}
$("run").addEventListener("click",perform);
$("import").addEventListener("change",async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>20e6)throw Error("Fichier trop volumineux");loaded=JSON.parse(await f.text());bundled=false;loaded.label="Trace importée : origine et décisions non authentifiées";perform();}catch(e){$("error").textContent=e.message;}});
async function demo(file="./agentic-demo.json"){try{const r=await fetch(file);if(!r.ok)throw Error("Démonstration indisponible");loaded=await r.json();bundled=true;$("fee").value=loaded.feeBps??7;$("age").value=loaded.maxAgeHours??48;perform();}catch(e){$("error").textContent=e.message;}}
$("demo").addEventListener("click",()=>demo());
$("claudeDemo").addEventListener("click",()=>demo("./agentic-claude-demo.json"));
$("modelComparison").addEventListener("click",async()=>{
 try {
  const traces=await Promise.all(["./agentic-demo.json","./agentic-claude-demo.json"].map(async f=>{const r=await fetch(f);if(!r.ok)throw Error("Trace indisponible");return r.json()}));
  const options={capital:Number($("capital").value),feeBps:Number($("fee").value),maxAgeMs:48*3600000};
  const [dot,claude]=traces.map(t=>replay(t.tape,t.decisions,options));
  rows("comparisonRows",[["OpenAI Dot",dot.runs[0]],["Claude Opus 5.6 Medium (T3)",claude.runs[0]],...dot.runs.slice(1).map(x=>[x.name,x])].map(([label,x])=>[label,money(x.end),pct(x.netReturn),pct(x.maxDrawdown),money(x.fees),x.trades]));
  $("compareModels").hidden=false;
 }catch(e){$("error").textContent=e.message;}
});
$("export").addEventListener("click",()=>{if(!result)return;const u=URL.createObjectURL(new Blob([JSON.stringify({input:loaded,result},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="agentic-replay.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);});
demo();

async function fusion(){
 $("fusionStatus").textContent="Calcul hors ligne…";
 try {
  const [a,b]=await Promise.all([fetch("./agentic-demo.json"),fetch("./agentic-fusion-demo.json")]);
  if(!a.ok||!b.ok)throw Error("Fixture indisponible");
  const demo=await a.json(), f=await b.json();
  const r=fusionExperiment(demo.tape,f.snapshots,{policyHash:f.policyHash,options:{capital:Number($("capital").value),feeBps:Number($("fee").value),maxAgeMs:48*3600000}});
  rows("fusionSteps",r.variants[0].steps.map(x=>[x.at,x.score===null?"Inconnu":x.score.toFixed(2),pct(x.coverage),pct(x.disagreement),x.target.toFixed(2),x.action+" · "+x.reason+" · "+(x.missing.join(", ")||"aucune source manquante")]));
  rows("fusionAblations",r.variants.map(x=>{const a=x.result.runs[0];return [x.omitted||"Toutes les sources",a.trades,pct(a.netReturn),pct(a.maxDrawdown),money(a.fees)]}));
  $("fusionStatus").textContent=r.note;
 } catch(e){$("fusionStatus").textContent=e.message;}
}
$("fusionRun").addEventListener("click",fusion);
