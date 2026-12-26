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
let scene=null, active=0, seen=false, alive=true, loading=false, io, ro, tween;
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
  const group=add("g",{class:"sonar-rays"}), lines=[];
  const ordered=Crible.sounder(L);
  // Rejected rays first, followed by open rays so the latter remain legible.
  ordered.sort((a,b)=>Number(Crible.isOut(b.t.stop))-Number(Crible.isOut(a.t.stop)));
  for(const {t,i,stage} of ordered){
    const a=2*Math.PI*i/T.length-Math.PI/2,[x1,y1]=point(a,r0),[x2,y2]=point(a,gates[stage]);
    const c=Crible.isOut(t.stop)?"ray-reject":t.stop==="held"?"ray-held":"ray-watch";
    lines[i]=add("line",{x1,y1,x2,y2,class:c,"data-stage":stage},group);
    if(stage>0||!Crible.isOut(t.stop))add("circle",{cx:x2,cy:y2,r:stage===3?2.3:1.55,class:c+" ray-terminal"},group);
  }
  add("circle",{cx,cy,r:r0-3,class:"sonar-center"});
  add("path",{d:"M169 191 189 171M175 185l-3-1 5-5h5m0 0-1-6 5-5 1 4 5-3-3 5 4 1-5 5z",class:"sonar-harpoon"});
  box.replaceChildren(svg);
  const read=$("#sonarRead"), link=$("#sonarLink"); let activeRay=-1;
  function show(i){
    lines[activeRay]?.classList.remove("ray-focus");
    activeRay=i;
    if(i<0){read.textContent="01 Labo · 02 Simulation · 03 Sélection · 04 En place";link.hidden=true;return;}
    const t=T[i];lines[i].classList.add("ray-focus");
    read.textContent=t.name+" · "+Crible.LABEL[t.stop]+(Number.isFinite(t.pf)?" · PF labo "+t.pf.toLocaleString("fr-FR",{maximumFractionDigits:2}):"");
    svg.setAttribute("aria-valuenow",i+1);svg.setAttribute("aria-valuetext",read.textContent);link.href="ledger.html?strategie="+encodeURIComponent(t.id);link.hidden=false;
  }
  function probe(e){
    const r=svg.getBoundingClientRect(), dx=(e.clientX-r.left)/r.width*360-cx,dy=(e.clientY-r.top)/r.height*360-cy;
    if(Math.hypot(dx,dy)<r0||Math.hypot(dx,dy)>180)return;
    const a=(Math.atan2(dy,dx)+Math.PI/2+2*Math.PI)%(2*Math.PI);
    show(Math.round(a/(2*Math.PI)*T.length)%T.length);
  }
  svg.addEventListener("pointermove",e=>{if(e.pointerType==="mouse")probe(e);});
  svg.addEventListener("pointerdown",probe);
  svg.addEventListener("keydown",e=>{
    const i={ArrowRight:activeRay+1,ArrowDown:activeRay+1,ArrowLeft:activeRay<0?T.length-1:activeRay-1,ArrowUp:activeRay<0?T.length-1:activeRay-1,Home:0,End:T.length-1}[e.key];
    if(i===undefined)return; e.preventDefault();show(Math.max(0,Math.min(T.length-1,i)));
  });
  if(f.at)$("#sonarAsOf").textContent=new Date(f.at).toLocaleDateString("fr-FR",{timeZone:"UTC"})+" / UTC";
  // Single short reveal; no continuous sweep, no animated fabricated returns.
  if(typeof gsap!=="undefined"&&!quiet.matches)gsap.fromTo(group,{opacity:.1},{opacity:1,duration:.72,ease:"power2.out",clearProps:"opacity"});
}
function stageDetail(){
  const labels=["Laboratoire","Simulation","Sélection","En place"], rows=f?[
    [["Rejetées",f.lab,"loss"],["En attente",f.wait,"wait"],["Ont atteint simulation",f.simEver,"next"]],
    [["Rejetées",f.sim,"loss"],["Encore suivies",f.running,"wait"],["Ont atteint sélection",f.selEver,"next"]],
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
    `${fr(f.simEver)} ont atteint la simulation · ${fr(f.sim)} sorties, ${fr(f.running)} encore suivies.`,
    `${fr(f.selEver)} ont atteint la sélection · ${fr(f.selEver-f.held)} en sont sorties.`,
    `${fr(f.held)} en place. Ce statut ne prouve pas à lui seul un avantage économique.`
  ][active];
}
function choose(i){
  active=i;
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
  if(f.at)$("#asof").textContent=new Date(f.at).toLocaleDateString("fr-FR",{timeZone:"UTC"});
  for(const e of $$("[data-trail]")){const s=Crible.trail(L,e.dataset.trail);e.dataset.s=s||"open";e.textContent=s==="live"?"En cours":s==="out"?"Rejeté":"Non confirmé";}
  const F=Crible.fallen(Crible.threads(L));$("#failures").hidden=!F.length;
  for(const t of F){const li=document.createElement("li"),name=document.createElement("b"),stat=document.createElement("span");name.textContent=t.name;stat.textContent=t.pf.toFixed(2)+" → "+t.livePf.toFixed(2);li.append(name,stat);$("#fallen").append(li);}
} else for(const e of $$("[data-trail]")) {e.dataset.s="open";e.textContent="ND";}
drawSonar();
choose(0);
$$("[data-shot]").forEach(b=>b.addEventListener("click",()=>choose(Number(b.dataset.shot))));
toggle.disabled=!f||quiet.matches;toggle.addEventListener("click",enable);quiet.addEventListener("change",()=>{if(quiet.matches)stop();toggle.disabled=!f||quiet.matches||!alive;});
