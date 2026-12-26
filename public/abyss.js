/* A finite artistic scene, never required to access the actual terminal. */
const hero=document.querySelector("#abyssHero"),media=document.querySelector("#abyssMedia"),canvas=document.querySelector("#abyssCanvas"),play=document.querySelector("#abyssPlay"),status=document.querySelector("#abyssStatus");
if(hero&&media&&canvas&&play&&status){
 const quiet=matchMedia("(prefers-reduced-motion: reduce)"),small=matchMedia("(max-width:760px), (pointer:coarse)");
 let art=null,timeline=null,trigger=null,loading=false,dead=false,visible=false,wanted=!small.matches,raf=0,generation=0;
 const state={time:3,depth:0};
 function setStatus(s){status.textContent=s;}
 function poster(reason){hero.dataset.mode="poster";canvas.hidden=true;hero.dataset.running="false";play.setAttribute("aria-pressed","false");play.textContent="Animer la scène";if(reason)setStatus(reason);}
 function schedule(){if(!art||raf||dead||quiet.matches||document.hidden||!visible||!wanted)return;raf=requestAnimationFrame(()=>{raf=0;if(!art||!wanted||quiet.matches||document.hidden||!visible)return;art.render(state.time,state.depth);hero.dataset.frames=String(art.frames);hero.dataset.drawCalls=String(art.info.drawCalls);});}
 function stop(){timeline?.pause();if(raf)cancelAnimationFrame(raf);raf=0;hero.dataset.running="false";play.setAttribute("aria-pressed","false");play.textContent=timeline?.progress()===1?"Rejouer la scène":"Animer la scène";}
 function teardown(reason){generation++;wanted=false;stop();timeline?.kill();trigger?.kill();timeline=null;trigger=null;art?.dispose();art=null;poster(reason);}
 function sync(){if(dead||quiet.matches||!visible||document.hidden||!wanted){stop();return;}if(!art){start();return;}if(timeline?.progress()===1){wanted=false;stop();return;}timeline?.resume();hero.dataset.running="true";play.setAttribute("aria-pressed","true");play.textContent="Pause";schedule();}
 async function start(){
  if(loading||art||dead||quiet.matches||!wanted||!visible||document.hidden)return;
  loading=true;const ticket=++generation;play.disabled=true;play.textContent="Immersion…";
  try{
   if(!globalThis.gsap)throw Error("Motion unavailable");
   const mod=await import("./abyss-scene.js");
   if(dead||ticket!==generation||quiet.matches)return;
   const candidate=mod.createAbyss(canvas,{low:small.matches,portrait:small.matches});
   art=candidate;const ok=await candidate.ready;
   if(dead||ticket!==generation||quiet.matches){candidate.dispose();return;}
   if(!ok)throw Error("Image unavailable");
   candidate.resize(media.clientWidth,media.clientHeight);candidate.render(3,0);
   hero.dataset.mode="live";canvas.hidden=false;hero.dataset.frames=String(candidate.frames);
   state.time=3;state.depth=0;
   timeline=gsap.timeline({paused:true,onUpdate:schedule,onComplete:()=>{wanted=false;stop();setStatus("Scène 3D · rejouer à volonté");}});
   timeline.to(state,{time:15,duration:12,ease:"none"});
   if(globalThis.ScrollTrigger&&!small.matches){gsap.registerPlugin(ScrollTrigger);trigger=ScrollTrigger.create({trigger:hero,start:"top top",end:"bottom top",onUpdate:self=>{state.depth=self.progress;schedule();}});}
   setStatus("Scène 3D · aucun indicateur de marché");sync();
  }catch{teardown("Illustration fixe · animation indisponible");}
  finally{loading=false;play.disabled=quiet.matches;if(!art&&!quiet.matches)play.textContent="Animer la scène";}
 }
 function preference(){if(quiet.matches){teardown("Illustration fixe · mouvement réduit");play.disabled=true;}else{play.disabled=false;wanted=false;poster("Illustration 3D · aucun indicateur de marché");}}
 play.addEventListener("click",()=>{if(quiet.matches)return;wanted=!wanted;if(wanted&&timeline?.progress()===1)timeline.progress(0).pause();sync();});
 new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();},{threshold:.08}).observe(media);
 new ResizeObserver(()=>{if(art&&!quiet.matches){art.resize(media.clientWidth,media.clientHeight);if(wanted)schedule();}}).observe(media);
 document.addEventListener("visibilitychange",sync);quiet.addEventListener("change",preference);
 canvas.addEventListener("webglcontextlost",event=>{event.preventDefault();teardown("Illustration fixe · environnement graphique indisponible");});
 addEventListener("pagehide",()=>{dead=true;teardown();},{once:true});
 if(quiet.matches)preference();else if(small.matches||navigator.connection?.saveData||(navigator.deviceMemory&&navigator.deviceMemory<=2)){wanted=false;poster("Illustration 3D · animation à la demande");}
}
