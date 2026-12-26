/* Documentary sounding: each mark is one real record, not synthetic price data. */
export function surveyRecords(ledger,core){
 return core.sounder(ledger).map(({t,i,stage})=>({id:t.id,name:t.name,i,stage,status:t.stop,kind:core.isOut(t.stop)?"out":t.stop==="held"?"held":"followed",at:t.at}));
}
export function mountSurvey(ledger,f,core){
 const box=document.querySelector("#surveyChart"),date=document.querySelector("#surveyDate"),read=document.querySelector("#surveyRead"),link=document.querySelector("#surveyLink"),photo=document.querySelector("#hadalPhoto"),mobile=document.querySelector("#surveyMobile");
 if(!box||!date||!read||!link)return;
 if(!f){box.textContent="Registre indisponible";if(mobile)mobile.textContent="Registre indisponible";read.textContent="Aucune marque imputée.";return;}
 if(f.at){const d=new Date(f.at);date.dateTime=d.toISOString();date.textContent=d.toLocaleDateString("fr-FR",{timeZone:"UTC"});}
 const records=surveyRecords(ledger,core),N=records.length,NS="http://www.w3.org/2000/svg";
 const el=(name,attrs,parent)=>{const a=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,v);parent?.append(a);return a;};
 const svg=el("svg",{viewBox:"0 0 640 174",role:"slider",tabindex:"0","aria-label":`Coupe documentaire : ${N} stratégies, ${f.out} rejetées, ${f.followed} encore suivies, ${f.held} en place. Flèches pour inspecter les essais.`,"aria-valuemin":1,"aria-valuemax":N,"aria-valuenow":1});
 const left=104,right=630,levels=[26,65,104,143],stageNames=["Laboratoire","Simulation","Sélection","En place"],pos=i=>left+(right-left)*(N<=1?.5:i/(N-1)),rowY=r=>levels[r.stage]+((r.i%3)-1)*6;
 levels.forEach((y,i)=>{el("line",{x1:left,y1:y,x2:right,y2:y,class:"survey-axis"},svg);const label=el("text",{x:0,y:y+4,class:"survey-stage"},svg);label.textContent=stageNames[i]+" "+records.filter(r=>r.stage===i).length;});
 const group=el("g",{class:"survey-points"},svg),points=[];
 // First draw the rejected ones, then the open and held, so the latter remain legible.
 for(const rec of [...records].sort((a,b)=>Number(b.kind==="out")-Number(a.kind==="out"))){
   const x=pos(rec.i),y=rowY(rec),attrs={class:"survey-point "+rec.kind,"data-id":rec.id,"data-index":rec.i,"data-stage":rec.stage,"data-status":rec.status,"data-kind":rec.kind};
   if(rec.kind==="out")points[rec.i]=el("path",{...attrs,d:`M${x-1.6} ${y-3}l3.2 6m-3.2 0l3.2 -6`},group);
   else if(rec.kind==="held")points[rec.i]=el("path",{...attrs,d:`M${x} ${y-4}l4 4 -4 4 -4 -4z`},group);
   else points[rec.i]=el("circle",{...attrs,cx:x,cy:y,r:3.1},group);
 }
 const cursor=el("g",{class:"survey-cursor",visibility:"hidden","aria-hidden":"true"},svg),line=el("line",{x1:0,y1:8,x2:0,y2:157},cursor),pin=el("circle",{cx:0,cy:0,r:6},cursor);
 const bottom=el("text",{x:right,y:170,"text-anchor":"end",class:"survey-order"},svg);bottom.textContent="Ordre d’arrivée →";
 box.replaceChildren(svg);
 let active=-1;
 const layout=matchMedia("(max-width:760px)");const hint=()=>{const scale=document.querySelector("#surveyScale");if(scale)scale.textContent=layout.matches?"Étapes atteintes (cumul)":"Dernière étape documentée";if(active<0)read.textContent=layout.matches?"Comptes cumulés. Ouvrez une étape pour inspecter les essais.":"Une marque par stratégie. Rang chronologique; décalage vertical pour la lisibilité.";};hint();layout.addEventListener("change",hint);
 const pick=i=>{i=Math.max(0,Math.min(N-1,i));if(active===i)return;const r=records[i],x=pos(i),y=rowY(r);points[active]?.classList.remove("selected");points[i].classList.add("selected");active=i;cursor.setAttribute("visibility","visible");line.setAttribute("x1",x);line.setAttribute("x2",x);pin.setAttribute("cx",x);pin.setAttribute("cy",y);read.textContent=r.name+" · "+core.LABEL[r.status];svg.setAttribute("aria-valuenow",i+1);svg.setAttribute("aria-valuetext",read.textContent);link.href="ledger.html?strategie="+encodeURIComponent(r.id);link.hidden=false;};
 svg.addEventListener("pointerdown",e=>{const r=svg.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*640,y=(e.clientY-r.top)/r.height*174;if(x<left-10)return;let best=0,dist=Infinity;for(const rec of records){const d=(pos(rec.i)-x)**2+(rowY(rec)-y)**2;if(d<dist){dist=d;best=rec.i;}}pick(best);});
 svg.addEventListener("keydown",e=>{const next={ArrowRight:active+1,ArrowDown:active+1,ArrowLeft:active<0?N-1:active-1,ArrowUp:active<0?N-1:active-1,Home:0,End:N-1}[e.key];if(next===undefined)return;e.preventDefault();pick(next);});
 // The same registry is navigable on touch without asking a finger to select a 2px point.
 if(mobile){
   mobile.replaceChildren();
   [0,1,2,3].forEach(stage=>{
     const cohort=records.filter(r=>r.stage>=stage),detail=document.createElement("details"),summary=document.createElement("summary"),name=document.createElement("span"),count=document.createElement("b"),bar=document.createElement("span"),fill=document.createElement("i");
     detail.className="survey-mobile-stage";detail.dataset.stage=stage;name.textContent=stageNames[stage];count.textContent=String(cohort.length);bar.className="survey-mobile-bar";fill.style.width=100*cohort.length/N+"%";bar.append(fill);summary.append(name,bar,count);
     const desc=document.createElement("p");desc.textContent=cohort.length?"Ont atteint au moins cette étape.":"Aucun essai à cette étape.";
     detail.append(summary,desc);
     if(cohort.length){
       const label=document.createElement("label"),select=document.createElement("select"),empty=document.createElement("option");
       label.textContent="Inspecter un essai";select.setAttribute("aria-label","Inspecter : "+stageNames[stage]);empty.value="";empty.textContent="Sélectionner…";select.append(empty);
       for(const r of cohort){const option=document.createElement("option");option.value=String(r.i);option.textContent=r.name+" · "+core.LABEL[r.status];select.append(option);}
       select.addEventListener("change",()=>{if(select.value!=="")pick(Number(select.value));});label.append(select);detail.append(label);
     }
     detail.addEventListener("toggle",()=>{if(detail.open)for(const e of mobile.querySelectorAll("details"))if(e!==detail)e.open=false;});
     mobile.append(detail);
   });
 }
 // A brief, non-blocking photographic reveal. No loop, no meaningful data moves.
 const quiet=matchMedia("(prefers-reduced-motion: reduce)"),small=matchMedia("(max-width:760px), (pointer:coarse)");
 if(photo&&!quiet.matches&&!small.matches&&globalThis.gsap){
  const t=gsap.fromTo(photo,{scale:1.027},{scale:1,duration:1.8,ease:"power2.out",clearProps:"transform"});
  const stop=()=>{t.kill();gsap.set(photo,{clearProps:"transform"});};
  quiet.addEventListener("change",()=>{if(quiet.matches)stop();});
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});
  addEventListener("pagehide",stop,{once:true});
 }
}
