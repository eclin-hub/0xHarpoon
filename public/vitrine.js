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
      scene.afterDraw=()=>GATES.forEach((g,i)=>{const a=scene.project(g,8,-7);labs[i].hidden=!a.on;labs[i].style.transform=`translate(${a.x}px,${a.y}px)`;});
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
choose(0);
$$("[data-shot]").forEach(b=>b.addEventListener("click",()=>choose(Number(b.dataset.shot))));
toggle.disabled=!f||quiet.matches;toggle.addEventListener("click",enable);quiet.addEventListener("change",()=>{if(quiet.matches)stop();toggle.disabled=!f||quiet.matches||!alive;});
