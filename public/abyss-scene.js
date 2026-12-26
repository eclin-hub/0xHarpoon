
/* HARPOON / ABYSS — original non-functional sculpture and ocean atmosphere.
   All coordinates are arbitrary visual scene units. No market data in this illustration. */
import * as T from "./vendor/three.min.js";
const TAU=Math.PI*2;
function rng(seed){let n=seed>>>0;return ()=>((n=(1664525*n+1013904223)>>>0)/4294967296);}
function mesh(g,m,p,scene){const o=new T.Mesh(g,m);if(p)o.position.set(...p);scene.add(o);return o;}
const rand=rng(6212026);
const terrainHeight=(x,z)=>-3.25+.28*Math.sin(x*.49+z*.2)+.18*Math.cos(z*.75-x*.25)+.17*Math.sin(x*1.6+z*.9)+1.55*Math.exp(-((x-8)**2/23+(z+7)**2/45))+.9*Math.exp(-((x+10)**2/30+(z+12)**2/80));

function underwaterBackdrop(scene){
 const uniforms={uTime:{value:0},uAspect:{value:2},uDepth:{value:0},uPlate:{value:null},uHasPlate:{value:0}};
 const mat=new T.ShaderMaterial({uniforms,depthWrite:false,depthTest:false,
 vertexShader:`varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.99999,1.);}`,
 fragmentShader:`
 varying vec2 vUv; uniform float uTime,uAspect,uDepth,uHasPlate; uniform sampler2D uPlate;
 float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),u.x),u.y);}
 float fb(vec2 p){return .53*n(p)+.28*n(p*2.03)+.14*n(p*4.09)+.05*n(p*8.15);}
 void main(){
  vec2 uv=vUv; float h=pow(max(uv.y,0.),1.8);
  vec3 bottom=vec3(.0018,.009,.019), top=vec3(.011,.096,.125);
  vec3 col=mix(bottom,top,h);
  vec2 q=vec2((uv.x-.67)*uAspect,uv.y-1.11);
  float a=atan(q.x,-q.y),dist=length(q);
  float cloud=fb(uv*vec2(8.,4.)+vec2(uTime*.025,-uTime*.012));
  float tremor=fb(vec2(a*7.+.12,uv.y*1.8+uTime*.05));
  float rays=pow(max(0.,.5+.5*sin(a*29.+tremor*2.+uTime*.12)),9.)
             +.42*pow(max(0.,.5+.5*sin(a*55.-uTime*.07)),18.);
  rays*=smoothstep(.0,.32,uv.y)*exp(-dist*1.85);
  float glow=exp(-length(vec2(q.x*.62,q.y*1.5))*2.7);
  col+=vec3(.02,.135,.17)*glow +vec3(.032,.15,.15)*rays*(.6+.5*cloud);
  col+=vec3(.003,.012,.018)*(cloud-.4);
  col*=1.-.38*pow(length((uv-vec2(.55,.53))*vec2(.85,1.)),1.6);
  col*=1.-uDepth*.19;
  // Original cinematic plate supplies the far reef; world-space snow and relic remain real 3D.
  vec2 tex=uv;float photoAspect=1672./941.;
  if(uAspect>photoAspect)tex.y=(uv.y-.5)*(photoAspect/uAspect)+.43;
  else {float ratio=uAspect/photoAspect;tex.x=(uv.x-.5)*ratio+mix(.68,.57,smoothstep(.55,1.3,uAspect));}
  tex.x+=uDepth*.012;tex.y-=uDepth*.014;
  vec3 plate=texture2D(uPlate,clamp(tex,0.,1.)).rgb;
  plate+=vec3(.006,.026,.031)*rays;plate*=1.-uDepth*.14;
  col=mix(col,plate,uHasPlate);
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
 }`});
 const plane=mesh(new T.PlaneGeometry(2,2),mat,null,scene);plane.frustumCulled=false;plane.renderOrder=-1000;return uniforms;
}

function reflection(renderer){
 const s=new T.Scene();s.background=new T.Color("#031723");
 const add=(color,intensity,pos,w,h)=>{
   const m=new T.MeshBasicMaterial({color:new T.Color(color).multiplyScalar(intensity),side:T.DoubleSide});
   const o=mesh(new T.PlaneGeometry(w,h),m,pos,s);o.lookAt(0,0,0);
 };
 add("#b1faff",3.9,[2,5,4],7,4);add("#2c9baf",1.3,[-5,1,1],4,6);add("#91cdcb",2.0,[4,-1,-3],3,7);
 add("#f0ba72",1.9,[0,0,6],1.2,4);add("#103943",.8,[0,-5,0],8,8);
 const gen=new T.PMREMGenerator(renderer);const target=gen.fromScene(s,.03,.1,30);
 s.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});gen.dispose();
 return target;
}

// Sculptural, elongated marine emblem: exaggerated curves and ornamental metal inlay, not a practical design.
function artifact(scene){
 const g=new T.Group();scene.add(g);
 const texCanvas=document.createElement("canvas");texCanvas.width=256;texCanvas.height=256;
 const cx=texCanvas.getContext("2d");cx.fillStyle="#a6a6a6";cx.fillRect(0,0,256,256);
 for(let i=0;i<850;i++){const a=rand(),row=rand()*256;cx.strokeStyle=a>.5?"rgba(255,255,255,.07)":"rgba(0,0,0,.06)";cx.lineWidth=.25+rand()*.65;cx.beginPath();cx.moveTo(rand()*60,row);cx.lineTo(130+rand()*150,row+(rand()-.5)*.8);cx.stroke();}
 const grain=new T.CanvasTexture(texCanvas);grain.wrapS=grain.wrapT=T.RepeatWrapping;grain.repeat.set(1.7,1.3);
 const dark=new T.MeshStandardMaterial({color:"#113641",metalness:.82,roughness:.26,roughnessMap:grain,envMapIntensity:1.7});
 const silver=new T.MeshStandardMaterial({color:"#d5eaea",metalness:.89,roughness:.27,roughnessMap:grain,bumpMap:grain,bumpScale:.012,envMapIntensity:1.9});
 const brass=new T.MeshStandardMaterial({color:"#ba9459",metalness:.86,roughness:.24,roughnessMap:grain,envMapIntensity:1.45});
 const inlay=new T.MeshStandardMaterial({color:"#32cbc4",metalness:.36,roughness:.24,emissive:"#0e6765",emissiveIntensity:.75});
 const obsidian=new T.MeshStandardMaterial({color:"#082d34",metalness:.58,roughness:.38});
 const bevel=(shape,mat,depth=.12)=>{const geo=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelSegments:4,steps:1,bevelSize:.045,bevelThickness:.045,curveSegments:18});geo.translate(0,0,-depth/2);return mesh(geo,mat,null,g);};
 // One stylized barb with a swept silhouette, curved from a narrow stem to a gleaming asymmetric head.
 const head=new T.Shape();
 head.moveTo(-.10,1.3);head.lineTo(-.15,1.96);head.quadraticCurveTo(-.3,1.78,-.57,1.50);
 head.quadraticCurveTo(-.54,2.09,-.26,2.43);
 head.quadraticCurveTo(-.10,2.78,.035,3.25);
 head.quadraticCurveTo(.17,2.75,.19,2.28);
 head.quadraticCurveTo(.20,1.83,.11,1.3);head.closePath();bevel(head,silver,.145);
 const ridge=new T.Shape();ridge.moveTo(-.04,1.44);ridge.quadraticCurveTo(-.09,2.13,.035,3.03);ridge.quadraticCurveTo(.085,2.30,.065,1.62);ridge.closePath();
 const r1=bevel(ridge,brass,.045);r1.position.z=.125;
 const r2=mesh(r1.geometry.clone(),brass,[0,0,-.125],g);r2.rotation.y=Math.PI;
 const stemPoints=[[-2.65,.045],[-2.59,.13],[-2.42,.155],[-2.23,.135],[-1.85,.108],[-1.24,.105],[-.6,.105],[.2,.115],[.85,.115],[1.22,.16],[1.38,.13]].map(([y,r])=>new T.Vector2(r,y));
 mesh(new T.LatheGeometry(stemPoints,32),dark,null,g);
 // Fine alternating decorative collars catch the reflected light.
 for(const [y,r,w,m] of [[-2.46,.163,.07,brass],[-2.34,.14,.035,silver],[-1.9,.132,.065,brass],[-1.76,.12,.028,inlay],[-1.56,.12,.037,brass],[-.48,.13,.052,brass],[-.32,.132,.035,silver],[.69,.13,.055,brass],[.81,.135,.026,inlay],[1.18,.164,.085,brass],[1.31,.155,.040,silver]]){
   mesh(new T.CylinderGeometry(r,r,w,32),m,[0,y,0],g);
 }
 for(let i=0;i<15;i++)mesh(new T.TorusGeometry(.117,.012,8,24),i%4===0?brass:obsidian,[0,-1.49+i*.058,0],g).rotation.x=Math.PI/2;
 // Luminous enamel strips are artistic accent bands, not functional mechanisms.
 for(const x of [-.092,.092]){const rod=mesh(new T.CylinderGeometry(.018,.021,.84,8),inlay,[x,.28,.067],g);rod.rotation.z=.013;}
 const jewel=mesh(new T.OctahedronGeometry(.10,0),inlay,[0,1.83,.175],g);jewel.scale.set(.74,1.5,.45);
 const tail=mesh(new T.TorusGeometry(.14,.041,12,32),brass,[0,-2.61,0],g);tail.rotation.x=.2;
 // An ornamental current of fine light trailing from the relic.
 const trail=new T.CatmullRomCurve3([new T.Vector3(0,-2.72,0),new T.Vector3(.26,-2.94,-.12),new T.Vector3(.76,-3.04,-.35),new T.Vector3(1.13,-2.86,-.67)]);
 mesh(new T.TubeGeometry(trail,32,.013,6,false),inlay,null,g);
 g.rotation.set(.13,-.42,-.66);g.userData.grain=grain;
 return g;
}

function seabed(scene,low){
 const geo=new T.PlaneGeometry(48,48,low?48:78,low?48:78);geo.rotateX(-Math.PI/2);const pos=geo.attributes.position;
 const colors=[],c=new T.Color();
 for(let i=0;i<pos.count;i++){
   const x=pos.getX(i),z=pos.getZ(i);pos.setY(i,terrainHeight(x,z));
   const a=.5+.5*Math.sin(x*2.3+z*.83)*Math.cos(z*1.8-x*.32);c.setRGB(.012+a*.022,.069+a*.044,.09+a*.046);colors.push(c.r,c.g,c.b);
 }
 pos.needsUpdate=true;geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
 const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.95,metalness:.05});
 mat.onBeforeCompile=shader=>{
   shader.vertexShader=shader.vertexShader.replace("#include <common>","#include <common>\nvarying vec3 vFloor;").replace("#include <begin_vertex>","#include <begin_vertex>\nvFloor=(modelMatrix*vec4(transformed,1.)).xyz;");
   shader.fragmentShader=shader.fragmentShader.replace("#include <common>","#include <common>\nvarying vec3 vFloor;").replace("#include <color_fragment>",`#include <color_fragment>
     float ridge=pow(1.-abs(sin(vFloor.x*2.6+sin(vFloor.z*1.9)*.95)),9.);
     float ripple=pow(1.-abs(sin(vFloor.z*4.1+sin(vFloor.x*1.8))),11.);
     diffuseColor.rgb+=vec3(.008,.045,.045)*(ridge+ripple)*.38;
   `);
 };
 mesh(geo,mat,null,scene);
 // Sculpted dark reef silhouettes. One instance mesh for the entire field.
 const stone=new T.IcosahedronGeometry(1,1),p=stone.attributes.position;for(let i=0;i<p.count;i++){
   const x=p.getX(i),y=p.getY(i),z=p.getZ(i),n=1+.18*Math.sin(x*8.7+y*6.9+z*4.3);p.setXYZ(i,x*n,y*n,z*n);
 }stone.computeVertexNormals();
 const rockMat=new T.MeshStandardMaterial({color:"#153c48",roughness:.88,metalness:.05}),count=low?38:74,rocks=new T.InstancedMesh(stone,rockMat,count),dummy=new T.Object3D();
 for(let i=0;i<count;i++){
   const x=(rand()-.5)*27,z=8-rand()*30;const r=.23+Math.pow(rand(),2)*1.6;
   dummy.position.set(x,terrainHeight(x,z)+r*.14,z);dummy.scale.set(r*(.8+rand()),r*(.45+rand()*.45),r*(.65+rand()));dummy.rotation.set(rand(),rand()*TAU,rand()*.4);dummy.updateMatrix();rocks.setMatrixAt(i,dummy.matrix);
   rocks.setColorAt(i,new T.Color().setRGB(.28+rand()*.15,.53+rand()*.15,.60+rand()*.2));
 }
 scene.add(rocks);
 // Sea grass and sparse branching fan-shaped reef forms, deliberately mostly silhouette.
 const reedMat=new T.MeshStandardMaterial({color:"#135753",roughness:.8,side:T.DoubleSide,metalness:.05,emissive:"#041c20",emissiveIntensity:.1});
 const branchMat=new T.MeshStandardMaterial({color:"#247678",roughness:.65,emissive:"#053237",emissiveIntensity:.12});
 for(let j=0;j<(low?13:24);j++){
   const x=(j%2?1:-1)*(2.8+rand()*9),z=3-rand()*22,y=terrainHeight(x,z);const patch=new T.Group();patch.position.set(x,y,z);scene.add(patch);
   for(let leaf=0;leaf<4;leaf++){
    const h=.55+rand()*1.7,w=.07+rand()*.115, bend=(rand()-.5)*.8, a=rand()*TAU, verts=[],idx=[];
    for(let k=0;k<=9;k++){const t=k/9,xx=Math.sin(t*1.7)*bend,ww=w*Math.sin(Math.PI*(.12+t*.86))*(1-t*.37);verts.push(xx-ww,t*h,Math.sin(t*2.1)*.11,xx+ww,t*h,Math.sin(t*2.1)*.11);if(k<9){const i=k*2;idx.push(i,i+1,i+2,i+1,i+3,i+2);}}
    const geo=new T.BufferGeometry();geo.setAttribute("position",new T.Float32BufferAttribute(verts,3));geo.setIndex(idx);geo.computeVertexNormals();const m=mesh(geo,reedMat,[rand()*.32,0,rand()*.32],patch);m.rotation.y=a;
   }
   if(j%3===0){const base=new T.Vector3(0,0,0),mid=new T.Vector3(.15,.55,0);
     for(let k=0;k<4;k++){const t=k-1.5,tip=new T.Vector3(t*.23,.95+rand()*.5,Math.sin(t)*.12);mesh(new T.TubeGeometry(new T.CatmullRomCurve3([base,mid,tip]),12,.027,6,false),branchMat,[0,0,0],patch);}
   }
 }
}

function seaSnow(scene,low){
 const num=low?260:630,positions=[],seed=[];
 for(let i=0;i<num;i++){positions.push((rand()-.5)*24,-2.9+rand()*11,7-rand()*26);seed.push(rand(),rand());}
 const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(positions,3));g.setAttribute("aSeed",new T.Float32BufferAttribute(seed,2));
 const m=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{uTime:{value:0},uDpr:{value:1}},
 vertexShader:`uniform float uTime,uDpr;attribute vec2 aSeed;varying float vGlow;void main(){vec3 p=position;p.x+=sin(uTime*.3+aSeed.x*30.)*.19;p.y+=sin(uTime*.22+aSeed.y*25.)*.28;vec4 mv=modelViewMatrix*vec4(p,1.);float d=max(1.,-mv.z);gl_Position=projectionMatrix*mv;gl_PointSize=clamp((1.+aSeed.x*2.3)*13./d,1.,5.5)*uDpr;vGlow=(.20+aSeed.y*.38)*exp(-d*.055);}`,
 fragmentShader:`varying float vGlow;void main(){float r=length(gl_PointCoord-.5)*2.;float a=exp(-r*r*5.)*smoothstep(1.,.55,r);gl_FragColor=vec4(.49,.85,.85,a*vGlow);}`});
 const o=new T.Points(g,m);o.frustumCulled=false;scene.add(o);return m.uniforms;
}

function silhouettes(scene){
 const group=new T.Group();scene.add(group);const shape=new T.Shape();
 shape.moveTo(-.5,0);shape.quadraticCurveTo(-.1,.2,.26,0);shape.lineTo(.5,.17);shape.lineTo(.47,-.17);shape.lineTo(.26,0);shape.quadraticCurveTo(-.12,-.14,-.5,0);
 const geo=new T.ShapeGeometry(shape),mat=new T.MeshBasicMaterial({color:"#05293a",side:T.DoubleSide,transparent:true,opacity:.63});
 for(let i=0;i<15;i++){const o=mesh(geo,mat,[(rand()-.5)*4,1.3+rand()*1.5,-8-rand()*5],group);o.scale.setScalar(.16+rand()*.15);o.rotation.y=(rand()-.5)*.28;}
 return group;
}
export function createAbyss(canvas,{low=false,portrait=false}={}){
 const renderer=new T.WebGLRenderer({canvas,antialias:!low,alpha:false,powerPreference:low?"low-power":"high-performance"});
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.22;
 const scene=new T.Scene();scene.fog=new T.FogExp2(new T.Color("#073044"),.035);
 const camera=new T.PerspectiveCamera(42,1,.1,75),env=reflection(renderer);scene.environment=env.texture;scene.environmentIntensity=.78;
 const back=underwaterBackdrop(scene),floor=new T.Group();scene.add(floor);seabed(floor,low);
 const snow=seaSnow(scene,low),relic=artifact(scene),fish=silhouettes(scene);
 let plateTexture=null;
 const ready=new Promise(resolve=>{
   new T.TextureLoader().load(new URL("media/abyss-plate.webp",import.meta.url).href,tex=>{
     if(disposed){tex.dispose();resolve(false);return;}
     tex.colorSpace=T.SRGBColorSpace;plateTexture=tex;back.uPlate.value=tex;back.uHasPlate.value=1;floor.visible=false;render(time,depth);resolve(true);
   },undefined,()=>resolve(false));
 });
 scene.add(new T.HemisphereLight("#b2edf3","#083333",1.25));
 const key=new T.DirectionalLight("#b0f6ff",4.1);key.position.set(1,7,5);scene.add(key);
 const rim=new T.DirectionalLight("#35c7df",2.2);rim.position.set(5,1,-5);scene.add(rim);
 const warm=new T.PointLight("#d5a467",38,16,2);warm.position.set(2.4,.4,4);scene.add(warm);
 const fill=new T.DirectionalLight("#0a708c",1.3);fill.position.set(-5,-1,1);scene.add(fill);
 const portraitMode=portrait; let disposed=false,ratio=1,aspect=1,time=0,depth=0,width=0,height=0,frames=0;
 function resize(w,h){
   if(disposed||w<2||h<2)return;w=Math.round(w);h=Math.round(h);width=w;height=h;
   aspect=w/h;portrait=portraitMode||aspect<1.12;ratio=Math.min(low?1:1.5,window.devicePixelRatio||1);renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);camera.aspect=aspect;camera.updateProjectionMatrix();back.uAspect.value=aspect;snow.uDpr.value=ratio;render(time,depth);
 }
 function render(t=0,d=0){
   if(disposed||!width||!height)return;time=t;depth=d;
   const bob=Math.sin(t*.36)*.11;
   camera.position.set(0,1.04-d*.20,12.7-d*.6);camera.lookAt(0,.05-d*.12,-1);
   relic.position.set(portrait?.12:3.18,.40+bob,-.05);
   const scale=portrait?1.12:1.48;relic.scale.setScalar(scale);
   relic.rotation.set(.13+Math.sin(t*.26)*.075,-.48+Math.sin(t*.29)*.22,-.67+d*.11+Math.sin(t*.21)*.045);
   fish.position.set(-1.1+Math.sin(t*.15)*1.3,0,0);
   back.uTime.value=t;back.uDepth.value=d;snow.uTime.value=t;
   renderer.render(scene,camera);frames++;
 }
 function dispose(){if(disposed)return;disposed=true;const gs=new Set(),ms=new Set();scene.traverse(o=>{if(o.geometry)gs.add(o.geometry);if(o.material)ms.add(o.material);});gs.forEach(g=>g.dispose());ms.forEach(m=>m.dispose());plateTexture?.dispose();relic.userData.grain?.dispose();env.dispose();renderer.dispose();}
 return {ready,resize,render,dispose,get frames(){return frames;},get info(){return {drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,frames,width,height,dpr:ratio}}};
}
