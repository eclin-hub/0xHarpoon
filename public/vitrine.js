import {mountSurvey} from "./survey.js";
// Atlas V3. Les nombres sont lus du registre. La scène est facultative.
const $ = q => document.querySelector(q), $$ = q => [...document.querySelectorAll(q)];
const quiet = matchMedia("(prefers-reduced-motion: reduce)"), small = matchMedia("(max-width: 760px)");
const fr = n => new Intl.NumberFormat("fr-FR").format(n);
async function ledger(){
  for (const u of ["paper/strategy_ledger.json", "/api/paper/strategy_ledger.json"]) try {
    const r=await fetch(u,{cache:"no-cache"}); if(r.ok){const L=await r.json(); if(Crible.threads(L).length) return L;}
  } catch {}
  return null;
}
const stages = [
 {cx:-8,cy:16,cz:56,lx:3,ly:-.5,lz:0},
 {cx:6,cy:11,cz:29,lx:10,ly:0,lz:0},
 {cx:22,cy:10,cz:27,lx:24,ly:0,lz:0},
 {cx:50,cy:12,cz:26,lx:29,ly:0,lz:0}
];
const L=await ledger(), f=Crible.funnel(L), toggle=$("#enable3d"), canvas=$("#sea"), atlas=$("#atlasGrid"), fallback=$("#atlas2d");
let scene=null, active=0, seen=false, alive=true, loading=false, io, ro, tween, sonarLens=null;
const draw2d=()=>{
  const cohort=Crible.stageLedger(L,active), n=Crible.threads(cohort).length;
  $("#keyAlive").textContent=canvas.hidden?"Ouvert":"Fil";$("#keyCut").textContent=canvas.hidden?"Rejeté":"Arrêt / rejet";$("#chartScope").textContent=canvas.hidden?`Distribution PF laboratoire · ${f?fr(n):"ND"} stratégies affichées`:"Parcours en perspective · une ligne par stratégie";
  if(!f||!n){fallback.replaceChildren();let p=document.createElement("p");p.className="chart-empty";p.textContent=f?"Aucune stratégie à cette étape.":"Registre indisponible : aucun chiffre imputé.";fallback.append(p);return;}
  fallback.replaceChildren(Crible.bar(cohort,{width:Math.max(300,atlas.clientWidth-24),height: Math.min(174,Math.max(112,atlas.clientWidth*.19))}));
};
// Sounder: one actual strategy per ray. Radius encodes the furthest recorded stage, never profitability.
function drawSonar() {
  const box = $("#sonarChart");
  if(!f){box.textContent="Registre indisponible";return;}
  const T=Crible.threads(L),
    NS="http://www.w3.org/2000/svg",
    svg=document.createElementNS(NS,"svg");
  const add=(name,attrs,parent=svg)=>{const n=document.createElementNS(NS,name); for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);parent.append(n);return n;};
  svg.setAttribute("viewBox","0 0 360 360");svg.setAttribute("role","slider");svg.setAttribute("tabindex","0");svg.setAttribute("aria-valuemin","1");svg.setAttribute("aria-valuemax",T.length);svg.setAttribute("aria-valuenow","1");
  svg.setAttribute("aria-label","Sonde : "+f.total+" stratégies étudiées, "+f.simEver+" en simulation au moins une fois, "+f.selEver+" en sélection au moins une fois, "+f.held+" en place.");
  const cx=180,cy=180,gates=[62,98,133,164],r0=25;
  gates.forEach((r,i)=>{
    add("circle",{cx,cy,r,class:"sonar-ring"+(i===3?" sonar-ring-last":"")});
    const label=add("text",{x:cx+4,y:cy-r+10,class:"gate-id"});label.textContent=["01","02","03","04"][i];
  });
  const point=(a,r)=>[cx+r*Math.cos(a),cy+r*Math.sin(a)];
  for(let i=0;i<48;i++){const a=i/48*Math.PI*2-Math.PI/2,r=i%4===0?169:173,[x1,y1]=point(a,r),[x2,y2]=point(a,178);add("line",{x1,y1,x2,y2,class:i%4===0?"sonar-axis":"sonar-tick"});}
  const rays=Crible.sounder(L), group=add("g",{class:"sonar-rays"}), lines=[], tips=[];
  // Rejected rays first, followed by open rays so the latter remain legible.
  const ordered=[...rays].sort((a,b)=>Number(Crible.isOut(b.t.stop))-Number(Crible.isOut(a.t.stop)));
  for(const {t,i,stage} of ordered){
    const a=2*Math.PI*i/T.length-Math.PI/2,[x1,y1]=point(a,r0),[x2,y2]=point(a,gates[stage]);
    const c=Crible.isOut(t.stop)?"ray-reject":t.stop==="held"?"ray-held":"ray-watch";
    lines[i]=add("line",{x1,y1,x2,y2,class:c,"data-stage":stage,"data-index":i},group);
    if(stage>0||!Crible.isOut(t.stop))tips[i]=add("circle",{cx:x2,cy:y2,r:stage===3?2.3:1.55,class:c+" ray-terminal"},group);
  }
  const pinLayer=add("g",{class:"sonar-pins","aria-hidden":"true"});
  // An optical sweep reveals no future information: purely a timed scan of the fixed ledger.
  const sweep=add("g",{class:"sonar-sweep",opacity:"0","aria-hidden":"true"});
  add("path",{d:"M180 180 L134 22 A164 164 0 0 1 180 16 Z",class:"sweep-wedge"},sweep);
  add("line",{x1:180,y1:155,x2:180,y2:16,class:"sweep-line"},sweep);
  add("circle",{cx,cy,r:r0-3,class:"sonar-center"});
  add("path",{d:"M169 191 189 171M175 185l-3-1 5-5h5m0 0-1-6 5-5 1 4 5-3-3 5 4 1-5 5z",class:"sonar-harpoon"});
  box.replaceChildren(svg);
  const read=$("#sonarRead"), link=$("#sonarLink"), filter=$("#sonarFilter"), visibleCount=$("#sonarVisible"), sweepButton=$("#sonarSweep"),
    compareButton=$("#sonarCompare"), comparePanel=$("#comparison"), pairA=$("#pairA"), pairB=$("#pairB"), hint=$("#pairHint"), pairResult=$("#pairResult");
  let activeRay=-1, visible=rays, indices=new Set(rays.map(r=>r.i)), sweepTween=null;
  function show(i){
    if(i===activeRay&&i>=0)return;
    lines[activeRay]?.classList.remove("ray-focus");
    activeRay=i;
    if(i<0){read.textContent=visible.length?"Sélectionnez un fil pour l’inspecter.":"Aucun essai dans cette lentille.";link.hidden=true;return;}
    const t=T[i];lines[i].classList.add("ray-focus");
    read.textContent=t.name+" · "+Crible.LABEL[t.stop]+(Number.isFinite(t.pf)?" · PF labo "+t.pf.toLocaleString("fr-FR",{maximumFractionDigits:2}):"");
    svg.setAttribute("aria-valuenow",i+1);svg.setAttribute("aria-valuetext",read.textContent);link.href="ledger.html?strategie="+encodeURIComponent(t.id);link.hidden=false;
  }
  function stopSweep(){
    sweepTween?.kill();sweepTween=null;sweep.setAttribute("opacity","0");sweepButton.setAttribute("aria-pressed","false");sweepButton.textContent="Balayer";
    if(typeof gsap!=="undefined")gsap.set(sweep,{opacity:0});
  }
  function startSweep(){
    if(quiet.matches||document.hidden||typeof gsap==="undefined")return;
    if(sweepTween){stopSweep();return;}
    sweepButton.setAttribute("aria-pressed","true");sweepButton.textContent="Stop";
    gsap.set(sweep,{rotation:0,svgOrigin:"180 180",opacity:.9});
    sweepTween=gsap.to(sweep,{rotation:360,duration:1.45,ease:"power1.inOut",overwrite:true,onComplete:stopSweep});
  }
  sweepButton.disabled=quiet.matches||typeof gsap==="undefined";
  sweepButton.addEventListener("click",startSweep);
  const resetSweep=()=>{if(quiet.matches)stopSweep();sweepButton.disabled=quiet.matches||typeof gsap==="undefined";};
  quiet.addEventListener("change",resetSweep);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stopSweep();});
  if(!sweepButton.disabled)startSweep();
  if(typeof IntersectionObserver!=="undefined"){const observer=new IntersectionObserver(es=>{if(!es[0].isIntersecting&&sweepTween)stopSweep();});observer.observe(box);}

  function pairOptions(){
    for(const sel of [pairA,pairB]){
      const old=sel.value, first=document.createElement("option");first.value="";first.textContent="Choisir un essai…";sel.replaceChildren(first);
      const groups=[["Lentille actuelle",rays.filter(r=>indices.has(r.i))],["Autres essais",rays.filter(r=>!indices.has(r.i))]];
      for(const [name,items] of groups){if(!items.length)continue;const g=document.createElement("optgroup");g.label=name;
        [...items].sort((a,b)=>a.t.name.localeCompare(b.t.name,"fr")).forEach(({t})=>{const o=document.createElement("option");o.value=t.id;o.textContent=t.name;g.append(o);});sel.append(g);}
      sel.value=old;
    }
  }
  function applyLens(v){
    filter.value=v;visible=Crible.sounderFilter(rays,v);indices=new Set(visible.map(r=>r.i));
    lines.forEach((line,i)=>{line.classList.toggle("ray-muted",!indices.has(i));tips[i]?.classList.toggle("ray-muted",!indices.has(i));});
    visibleCount.textContent=fr(visible.length)+" / "+fr(rays.length);
    svg.setAttribute("aria-disabled",String(!visible.length));svg.setAttribute("tabindex",visible.length?"0":"-1");
    if(!indices.has(activeRay))show(-1);
    pairOptions();if(!comparePanel.hidden)renderComparison();
  }
  filter.disabled=false; compareButton.disabled=false;
  filter.addEventListener("change",()=>{const v=filter.value;if(v.startsWith("stage:"))choose(Number(v.slice(-1)));else applyLens(v);});
  function renderComparison(){
    const a=pairA.value,b=pairB.value, pair=Crible.sounderPair(rays,a,b);
    lines.forEach((line,i)=>{line.classList.toggle("ray-pin-a",T[i].id===a);line.classList.toggle("ray-pin-b",T[i].id===b);});
    pinLayer.replaceChildren();
    for(const [id,slot] of [[a,"A"],[b,"B"]]){
      const i=T.findIndex(t=>t.id===id);if(i<0||!indices.has(i))continue;
      const line=lines[i], xx=Number(line.getAttribute("x2")),yy=Number(line.getAttribute("y2"));
      const cx2=Math.max(11,Math.min(349,xx+(slot==="A"?8:-8))),cy2=Math.max(11,Math.min(349,yy+(slot==="A"?-8:8)));
      const g=add("g",{class:"pin-tag pin-"+slot.toLowerCase(),transform:"translate("+cx2+" "+cy2+")"},pinLayer);
      add("circle",{cx:0,cy:0,r:8},g);const txt=add("text",{x:0,y:3,"text-anchor":"middle"},g);txt.textContent=slot;
    }
    pairResult.replaceChildren();
    if(!pair){hint.textContent=a&&a===b?"Choisissez deux stratégies différentes.":"Choisissez deux essais distincts, dans la sonde ou les listes.";return;}
    hint.textContent="Deux dossiers comparés sans recalcul des résultats.";
    const table=document.createElement("table"), head=document.createElement("thead"), row=document.createElement("tr"), body=document.createElement("tbody");
    const cell=(tag,txt,tr)=>{const e=document.createElement(tag);e.textContent=txt;tr.append(e);return e;};
    cell("th","Mesure",row).scope="col";
    pair.forEach((r,i)=>{const th=cell("th",i===0?"A":"B",row);th.scope="col";const a=document.createElement("a");a.href="ledger.html?strategie="+encodeURIComponent(r.id);a.textContent=r.name+" ↗";th.append(a);th.dataset.slot=i===0?"a":"b";});head.append(row);
    const n=v=>v===null?"ND":fr(v), dec=v=>v===null?"ND":v.toLocaleString("fr-FR",{maximumFractionDigits:2});
    const rows=[["Statut",r=>r.status],["Étape atteinte",r=>["Laboratoire","Simulation","Sélection","En place"][r.stage]],["PF laboratoire",r=>dec(r.pf)],["Opérations labo",r=>n(r.trades)],["PF prix observés",r=>dec(r.livePf)],["Opérations observées",r=>n(r.liveTrades)]];
    rows.forEach(([lbl,fn])=>{const tr=document.createElement("tr");cell("th",lbl,tr).scope="row";pair.forEach(r=>cell("td",fn(r),tr));body.append(tr);});
    table.append(head,body);pairResult.append(table);
  }
  for(const sel of [pairA,pairB])sel.addEventListener("change",renderComparison);
  function openCompare(open){
    comparePanel.hidden=!open;compareButton.setAttribute("aria-expanded",String(open));compareButton.textContent=open?"Fermer ↔":"Comparer ↔";
    if(open){if(activeRay>=0&&!pairA.value)pairA.value=T[activeRay].id;renderComparison();pairA.focus({preventScroll:true});comparePanel.scrollIntoView({block:"nearest",behavior:quiet.matches?"instant":"smooth"});}
    else {lines.forEach(line=>line.classList.remove("ray-pin-a","ray-pin-b"));pinLayer.replaceChildren();compareButton.focus({preventScroll:true});}
  }
  compareButton.addEventListener("click",()=>openCompare(comparePanel.hidden));$("#compareClose").addEventListener("click",()=>openCompare(false));
  function pin(i){
    if(comparePanel.hidden||i<0)return;
    const id=T[i].id;if(!pairA.value)pairA.value=id;else if(id!==pairA.value)pairB.value=id;renderComparison();
  }
  function probe(e,commit=false){
    if(!visible.length)return;
    const r=svg.getBoundingClientRect(), dx=(e.clientX-r.left)/r.width*360-cx,dy=(e.clientY-r.top)/r.height*360-cy;
    if(Math.hypot(dx,dy)<r0||Math.hypot(dx,dy)>180)return;
    const a=(Math.atan2(dy,dx)+Math.PI/2+2*Math.PI)%(2*Math.PI), target=a/(2*Math.PI)*T.length, dist=i=>Math.min(Math.abs(i-target),T.length-Math.abs(i-target));
    const i=visible.reduce((best,r)=>dist(r.i)<dist(best.i)?r:best).i;show(i);if(commit)pin(i);
  }
  svg.addEventListener("pointermove",e=>{if(e.pointerType==="mouse")probe(e);});
  svg.addEventListener("pointerdown",e=>probe(e,true));
  svg.addEventListener("keydown",e=>{
    if(!visible.length)return;
    if(e.key==="Enter"&&!comparePanel.hidden){e.preventDefault();pin(activeRay);return;}
    const at=visible.findIndex(r=>r.i===activeRay),
      i={ArrowRight:at+1,ArrowDown:at+1,ArrowLeft:at<0?visible.length-1:at-1,ArrowUp:at<0?visible.length-1:at-1,Home:0,End:visible.length-1}[e.key];
    if(i===undefined)return; e.preventDefault();show(visible[Math.max(0,Math.min(visible.length-1,i))].i);
  });
  if(f.at)$("#sonarAsOf").textContent=new Date(f.at).toLocaleDateString("fr-FR",{timeZone:"UTC"})+" / UTC";
  sonarLens=applyLens;applyLens("stage:0");
}

function stageDetail(){
  const labels=["Laboratoire","Simulation","Sélection","En place"], rows=f?[
    [["Rejetées",f.lab,"loss"],["En attente",f.wait,"wait"],["Ont atteint simulation",f.simEver,"next"]],
    [["Rejetées",f.sim,"loss"],["En simulation",f.live,"wait"],["Reléguées, suivies",f.down,"wait"],["Ont atteint sélection",f.selEver,"next"]],
    [["Sorties de sélection",f.selEver-f.held,"loss"],["En place",f.held,"next"]],
    [["En place",f.held,"next"]]
  ][active]:[["Données",null,"wait"]];
  $("#stageHeading").textContent=labels[active];const d=$("#stageFacts");d.replaceChildren();
  rows.forEach(([label,n,kind])=>{let box=document.createElement("div"),dt=document.createElement("dt"),dd=document.createElement("dd");box.dataset.kind=kind;dt.textContent=label;dd.textContent=n===null?"ND":fr(n);box.append(dt,dd);d.append(box);});
}
function description(){
  if(!f) return "Registre indisponible.";
  return [
    `${fr(f.total)} stratégies recensées · ${fr(f.lab)} rejetées au laboratoire, ${fr(f.wait)} en attente.`,
    `${fr(f.simEver)} ont atteint la simulation · ${fr(f.sim)} sorties, ${fr(f.live)} en simulation, ${fr(f.down)} reléguées et encore suivies.`,
    `${fr(f.selEver)} ont atteint la sélection · ${fr(f.selEver-f.held)} en sont sorties.`,
    `${fr(f.held)} en place. Ce statut ne prouve pas à lui seul un avantage économique.`
  ][active];
}
function choose(i){
  active=i;
  if(sonarLens)sonarLens("stage:"+i);
  $$("[data-shot]").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.shot)===i)));
  $("#stageRead").textContent=description();stageDetail();draw2d();
  if(!scene)return;
  tween?.kill(); const cam=stages[i];
  if(typeof gsap!=="undefined"&&!quiet.matches) tween=gsap.to(scene.S,{...cam,duration:.65,ease:"power2.inOut",overwrite:true,onUpdate:()=>{scene.dirty=true;if(!seen||document.hidden)scene.draw();}});
  else {Object.assign(scene.S,cam);scene.draw();}
}
function updateLoop(){scene?.play(alive&&seen&&!document.hidden&&!canvas.hidden&&!quiet.matches);}
function stop(){
  tween?.kill();canvas.hidden=true;fallback.hidden=false;toggle.textContent="Explorer en 3D";$("#atlasLabels").hidden=true;$("#who").hidden=true;scene?.point(null);draw2d();updateLoop();
}
async function enable(){
  if(!f||quiet.matches||loading||!alive)return;
  if(scene&&!canvas.hidden){stop();return;}
  loading=true;toggle.disabled=true;
  try{
    if(!scene){
      const {createScene,GATES}=await import("./vitrine-scene.js");
      scene=createScene(canvas,Crible.threads(L),{low:small.matches,onHover: (t,m)=>{
        const who=$("#who");who.hidden=!t||!m;if(!t||!m)return;who.textContent=t.name+" · "+Crible.LABEL[t.stop];who.style.left=Math.max(8,Math.min(m.x+10,atlas.clientWidth-200))+"px";who.style.top=Math.max(8,Math.min(m.y+10,atlas.clientHeight-58))+"px";
      }});
      Object.assign(scene.S,{...stages[active],tone:1,head:60,sx:0,sy:0,tx:0});scene.dirty=true;
      const labs=[["D1",f.total],["D2",f.simEver],["D3",f.selEver],["EN PLACE",f.held]].map(([label,n])=>{const e=document.createElement("span");const b=document.createElement("b"),sm=document.createElement("small");b.textContent=fr(n);sm.textContent=label;e.append(b,sm);$("#atlasLabels").append(e);return e;});
      scene.afterDraw=()=>GATES.forEach((g,i)=>{const a=scene.project(g,8,-7);labs[i].hidden=!a.on;const label=labs[i],x=Math.max(2,Math.min(a.x,atlas.clientWidth-label.offsetWidth-2)),y=Math.max(2,Math.min(a.y,atlas.clientHeight-label.offsetHeight-2));label.style.transform=`translate(${x}px,${y}px)`;});
      io=new IntersectionObserver((e)=>{seen=e.at(-1).isIntersecting;updateLoop();});io.observe(canvas);
      ro=new ResizeObserver(()=>{if(!canvas.hidden)scene.size();});ro.observe(atlas);
      canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();alive=false;stop();scene.dispose();io.disconnect();ro.disconnect();toggle.disabled=true;toggle.textContent="Vue 2D disponible";});
      canvas.addEventListener("pointermove",e=>{if(small.matches)return;const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;scene.point({x,y,nx:2*x/r.width-1,ny:2*y/r.height-1});});canvas.addEventListener("pointerleave",()=>scene.point(null));
      document.addEventListener("visibilitychange",updateLoop);
    }
    fallback.hidden=true;canvas.hidden=false;$("#atlasLabels").hidden=false;toggle.textContent="Revenir à la vue 2D";scene.size();choose(active);updateLoop();
  } catch {alive=false;stop();toggle.textContent="Vue 2D disponible";}
  finally {loading=false;toggle.disabled=!alive||quiet.matches;}
}
if(f){
  for(const e of $$("[data-n]"))e.textContent=fr(f[e.dataset.n]);
  $$("[data-shot]").forEach(b=>b.style.setProperty("--pass",100*f[b.querySelector("[data-n]").dataset.n]/f.total+"%"));
  if(f.at)$("#asof").textContent=new Date(f.at).toLocaleDateString("fr-FR",{timeZone:"UTC"});
  for(const e of $$("[data-trail]")){const s=Crible.trail(L,e.dataset.trail);e.dataset.s=s||"open";e.textContent=s==="live"?"En cours":s==="out"?"Rejeté":"Non confirmé";}
  const F=Crible.fallen(Crible.threads(L));$("#failures").hidden=!F.length;
  const pfDomain=Math.max(1,...F.flatMap(t=>[t.pf,t.livePf]).filter(v=>Number.isFinite(v)&&v>=0));
  $("#pfScale").textContent="Échelle commune : 0–"+pfDomain.toLocaleString("fr-FR",{maximumFractionDigits:2});
  for(const t of F){
    const li=document.createElement("li"),name=document.createElement("b"),stat=document.createElement("span"),tape=document.createElement("div");
    name.textContent=t.name;stat.className="pf-numbers";stat.textContent=t.pf.toFixed(2)+" → "+t.livePf.toFixed(2);
    tape.className="pf-tape";tape.setAttribute("aria-hidden","true");
    if(t.pf>=0&&t.livePf>=0){for(const [cls,val] of [["pf-eq",1],["pf-start",t.pf],["pf-end",t.livePf]]){const m=document.createElement("i");m.className=cls;m.style.left=(100*Math.max(0,val)/pfDomain)+"%";tape.append(m);}
    const segment=document.createElement("i");segment.className="pf-segment";segment.style.left=100*Math.min(t.pf,t.livePf)/pfDomain+"%";segment.style.width=100*Math.abs(t.pf-t.livePf)/pfDomain+"%";tape.append(segment);}
    li.append(name,tape,stat);$("#fallen").append(li);
  }
} else for(const e of $$("[data-trail]")) {e.dataset.s="open";e.textContent="ND";}
mountSurvey(L,f,Crible);
drawSonar();
choose(0);
$$("[data-shot]").forEach(b=>b.addEventListener("click",()=>choose(Number(b.dataset.shot))));
toggle.disabled=!f||quiet.matches;toggle.addEventListener("click",enable);quiet.addEventListener("change",()=>{if(quiet.matches)stop();toggle.disabled=!f||quiet.matches||!alive;});
