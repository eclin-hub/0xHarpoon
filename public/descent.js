const cover=document.getElementById("hadalHero"), art=document.getElementById("hadalPhoto"), button=document.getElementById("descentMotion"), reduce=matchMedia("(prefers-reduced-motion: reduce)");
if(cover&&art&&button&&globalThis.gsap){
 let timeline, observation;
 const stop=()=>{timeline?.kill();timeline=null;gsap.set(art,{clearProps:"transform"});button.textContent="▶ Animer";button.setAttribute("aria-pressed","false")};
 const sync=()=>{if(reduce.matches)stop();button.disabled=reduce.matches};
 function play(){
  if(reduce.matches||document.hidden)return;
  if(timeline){stop();return}
  button.textContent="■ Arrêter";button.setAttribute("aria-pressed","true");
  timeline=gsap.timeline({defaults:{ease:"power2.inOut"},onComplete:stop});
  timeline.fromTo(art,{scale:1,xPercent:0,yPercent:0},{scale:1.065,xPercent:-1,yPercent:1,duration:3.3,immediateRender:false}).to(art,{scale:1,xPercent:0,yPercent:0,duration:3.3});
 }
 button.addEventListener("click",play);reduce.addEventListener("change",sync);
 if(typeof IntersectionObserver!=="undefined"){observation=new IntersectionObserver(e=>{if(!e[0].isIntersecting&&timeline)stop()});observation.observe(cover)}
 document.addEventListener("visibilitychange",()=>{if(document.hidden)stop()});
 addEventListener("pagehide",()=>{stop();observation?.disconnect()},{once:true});sync();
}
