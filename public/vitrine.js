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
 {cx:-18,cy:22,cz:72,lx:1,ly:0,lz:0},
 {cx:8,cy:12,cz:39,lx:8,ly:0,lz:0},
 {cx:24,cy:9,cz:28,lx:22,ly:0,lz:0},
 {cx:50,cy:12,cz:26,lx:29,ly:0,lz:0}
];
const L=await ledger(), f=Crible.funnel(L), toggle=$("#enable3d"), canvas=$("#sea"), atlas=$("#atlasGrid"), fallback=$("#atlas2d");
let scene=null, active=0, seen=false, alive=true, loading=false, io, ro, tween;
const draw2d=()=> {
  if(!f){fallback.replaceChildren();let p=document.createElement("p");p.textContent="Registre indisponible : aucun chiffre imputé.";fallback.append(p);return;}
  fallback.replaceChildren(Crible.bar(L,{width:Math.max(300,atlas.clientWidth-24),height: Math.min(140,Math.max(94,atlas.clientWidth*.19))}));
};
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
  $("#stageRead").textContent=description();
  if(!scene)return;
  tween?.kill(); const cam=stages[i];
  if(typeof gsap!=="undefined"&&!quiet.matches) tween=gsap.to(scene.S,{...cam,duration:.65,ease:"power2.inOut",overwrite:true,onUpdate:()=>{scene.dirty=true;if(!seen||document.hidden)scene.draw();}});
  else {Object.assign(scene.S,cam);scene.draw();}
}
function updateLoop(){scene?.play(alive&&seen&&!document.hidden&&!canvas.hidden&&!quiet.matches);}
function stop(){
  tween?.kill();canvas.hidden=true;fallback.hidden=false;toggle.textContent="Explorer en 3D";$("#atlasLabels").hidden=true;$("#who").hidden=true;scene?.point(null);updateLoop();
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
      const labs=["D1","D2","D3","PREUVE"].map(n=>{const e=document.createElement("span");e.textContent=n;$("#atlasLabels").append(e);return e;});
      scene.afterDraw=()=>GATES.forEach((g,i)=>{const a=scene.project(g,5,-7);labs[i].hidden=!a.on;labs[i].style.transform=`translate(${a.x}px,${a.y}px)`;});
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
draw2d();choose(0);
$$("[data-shot]").forEach(b=>b.addEventListener("click",()=>choose(Number(b.dataset.shot))));
toggle.disabled=!f||quiet.matches;toggle.addEventListener("click",enable);quiet.addEventListener("change",()=>{if(quiet.matches)stop();toggle.disabled=!f||quiet.matches||!alive;});
