// Vitrine : le champ de fils. Un fil = une stratégie du registre. Trois choses viennent des données : la hauteur au premier filtre
// (facteur de profit au laboratoire), la profondeur (ordre d'arrivée) et l'endroit où le fil s'arrête. L'ondulation est illustrative.
// Un seul canvas, deux appels de dessin pour les fils, aucun calcul par fil sur le processeur hors survol.
import { WebGLRenderer, Scene, PerspectiveCamera, Mesh, Points, LineSegments, BufferGeometry, BufferAttribute, ShaderMaterial, Color, Vector2, Vector3, Vector4 } from "./vendor/three.min.js";

export const GATES = [0, 12, 24, 36];
const START = -30, H = 4.2, D = 7;
const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;

// même fonction que dans le shader : sert au survol et aux étiquettes
export function at(t, x, T, out) {
  const s = sm(-24, -1.2, x), A = mix(1, 0.045, s), P = t.ph;
  const ny = Math.sin(x * 0.31 + P[0] + T * 0.32) * 1.7 + Math.sin(x * 0.83 + P[1] - T * 0.45) * 0.7, nz = Math.sin(x * 0.27 + P[2] + T * 0.27) * 2.3 + Math.sin(x * 0.61 + P[0] * 1.7) * 0.8;
  const b = t.bend * sm(GATES[2], GATES[2] + 6, x);
  return out.set(x, mix(t.y0, t.y, s) + A * ny - b * b * 5, mix(t.z0, t.z, s) + A * nz);
}
const PATH = /* glsl */`
  uniform float uTime; attribute vec3 aPh; attribute vec4 aLane; attribute float aBend;
  vec3 path(float x){ float s=smoothstep(-24.,-1.2,x), A=mix(1.,.045,s);
    float ny=sin(x*.31+aPh.x+uTime*.32)*1.7+sin(x*.83+aPh.y-uTime*.45)*.7, nz=sin(x*.27+aPh.z+uTime*.27)*2.3+sin(x*.61+aPh.x*1.7)*.8, b=aBend*smoothstep(24.,30.,x);
    return vec3(x, mix(aLane.x,aLane.y,s)+A*ny-b*b*5., mix(aLane.z,aLane.w,s)+A*nz); }`;
// zones de lecture : rectangles en pixels d'écran, bords fondus, où les fils s'effacent
const MASK = /* glsl */`
  uniform vec4 uRead[6]; float calm(){ float k=1.; for(int i=0;i<6;i++){ vec2 d=max(abs(gl_FragCoord.xy-uRead[i].xy)-uRead[i].zw,0.); k=min(k,mix(.05,1.,smoothstep(0.,1.,length(d)/(70.*uDpr)))); } return k; }`;
const DROOP = /* glsl */`
  float droop(float x,float end,float cut,float head,float r){ float k=max(0.,1.-(end-x)/(2.2+r*2.)); return cut*smoothstep(0.,3.,head-end)*k*k*(.5+r*1.5); }`;

export function createScene(canvas, threads, { low = false, onHover } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: !low, alpha: true, powerPreference: low ? "low-power" : "high-performance" });
  renderer.setClearColor(0, 0);
  const scene = new Scene(), camera = new PerspectiveCamera(34, 1, 0.1, 160), r = rnd(20261226), SEG = low ? 130 : 180, N = threads.length;
  const T = threads.map((t, i) => {
    const lv = Crible.level(t.pf), cut = Crible.isOut(t.stop) ? 1 : 0, j = r();
    const end = { lab: 0, wait: mix(3, 7.5, j), sim: mix(14, 21, j), live: mix(21.5, 23, j), down: 30, held: GATES[2] + 7 }[t.stop];
    return { ...t, cut, end, r: r(), ph: [r() * 6.28, r() * 6.28, r() * 6.28], y0: mix(-4, 4, r()), z0: mix(-9, 9, r()), y: lv === null ? -H + 0.25 + r() * 0.25 : lv * (H - 0.6), z: mix(-D + 0.6, D - 0.6, N > 1 ? i / (N - 1) : 0.5), bend: t.stop === "down" ? 1 : 0, start: START + r() * 9 };
  });

  const uni = { uTime: { value: 0 }, uHead: { value: 60 }, uRes: { value: new Vector2(1, 1) }, uDpr: { value: 1 }, uInk: { value: new Color() }, uHot: { value: new Color() }, uHover: { value: -1 }, uFar: { value: new Vector2(18, 60) }, uDim: { value: 1 }, uRead: { value: Array.from({ length: 6 }, () => new Vector4(-1e5, -1e5, 0, 0)) } };
  /* rubans : une bande par fil, épaisseur en pixels, plus épaisse de près */
  const V = N * (SEG + 1) * 2, aT = new Float32Array(V), aSide = new Float32Array(V), aPh = new Float32Array(V * 3), aLane = new Float32Array(V * 4), aBend = new Float32Array(V), aEnd = new Float32Array(V * 4), aId = new Float32Array(V), idx = new Uint32Array(N * SEG * 6);
  let v = 0, q = 0;
  T.forEach((t, i) => { for (let k = 0; k <= SEG; k++) { for (let s = -1; s < 2; s += 2) { aT[v] = k / SEG; aSide[v] = s; aPh.set(t.ph, v * 3); aLane.set([t.y0, t.y, t.z0, t.z], v * 4); aBend[v] = t.bend; aEnd.set([t.start, t.end, t.cut, t.r], v * 4); aId[v] = i; v++; } if (k < SEG) { const a = v - 2; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], q); q += 6; } } });
  const geo = new BufferGeometry(), put = (g, n, a, k) => g.setAttribute(n, new BufferAttribute(a, k));
  put(geo, "position", new Float32Array(V * 3), 3); put(geo, "aT", aT, 1); put(geo, "aSide", aSide, 1); put(geo, "aPh", aPh, 3); put(geo, "aLane", aLane, 4); put(geo, "aBend", aBend, 1); put(geo, "aEnd", aEnd, 4); put(geo, "aId", aId, 1); geo.setIndex(new BufferAttribute(idx, 1));
  const ribbon = new Mesh(geo, new ShaderMaterial({ uniforms: uni, side: 2, transparent: true, depthWrite: false, depthTest: false,
    vertexShader: `${PATH}${DROOP} attribute float aT,aSide,aId; attribute vec4 aEnd; uniform float uHead,uDpr,uHover; uniform vec2 uRes,uFar; varying float vS,vA,vW,vHot;
      vec3 pt(float x){ vec3 p=path(x); p.y-=droop(x,aEnd.y,aEnd.z,uHead,aEnd.w); return p; }
      void main(){ float end=min(aEnd.y,uHead), x=mix(aEnd.x,max(end,aEnd.x),aT); vec3 p=pt(x), q=pt(x+.06);
        vec4 c=projectionMatrix*modelViewMatrix*vec4(p,1.), d=projectionMatrix*modelViewMatrix*vec4(q,1.);
        vec2 dir=(d.xy/max(d.w,.01)-c.xy/max(c.w,.01))*uRes; dir=length(dir)>1e-4?normalize(dir):vec2(1.,0.);
        float on=1.-step(.5,abs(aId-uHover)), keep=1.-aEnd.z, w=clamp(mix(20.,34.,keep)/c.w,.85,mix(3.2,5.,keep))*uDpr; w=mix(w,max(w,3.*uDpr),on);
        c.xy+=vec2(-dir.y,dir.x)*aSide*(w*.5+uDpr)/uRes*2.*c.w; gl_Position=c; vS=aSide*(w*.5+uDpr); vW=w*.5; 
        float hot=aEnd.z*smoothstep(0.,1.5,uHead-aEnd.y)*(1.-smoothstep(0.,3.4,aEnd.y-x)); vHot=max(hot,on);
        vA=mix(mix(.46,.98,keep),1.,on)*(1.-.48*smoothstep(uFar.x,uFar.y,c.w))*smoothstep(0.,.12,aT)*step(aEnd.x,uHead)*smoothstep(1.,3.5,c.w); vA=max(vA,hot*.9*(1.-.7*smoothstep(uFar.x,uFar.y,c.w))); }`,
    fragmentShader: `uniform vec3 uInk,uHot; uniform float uDim,uDpr; varying float vS,vA,vW,vHot; ${MASK} void main(){ float e=1.-smoothstep(vW-.5*uDpr,vW+.5*uDpr,abs(vS)); gl_FragColor=vec4(mix(uInk,uHot,vHot),vA*e*uDim*calm());
#include <colorspace_fragment>
 }` }));
  ribbon.frustumCulled = false;
  /* bouts : un point plein là où le fil s'arrête */
  const pg = new BufferGeometry(), per = (n, f) => { const a = new Float32Array(N * n); T.forEach((t, i) => a.set(f(t), i * n)); return a; };
  put(pg, "position", new Float32Array(N * 3), 3); put(pg, "aPh", per(3, (t) => t.ph), 3); put(pg, "aLane", per(4, (t) => [t.y0, t.y, t.z0, t.z]), 4); put(pg, "aBend", per(1, (t) => [t.bend]), 1); put(pg, "aEnd", per(4, (t) => [t.start, t.end, t.cut, t.r]), 4); put(pg, "aId", per(1, (t) => [T.indexOf(t)]), 1);
  const tips = new Points(pg, new ShaderMaterial({ uniforms: uni, side: 2, transparent: true, depthWrite: false, depthTest: false,
    vertexShader: `${PATH}${DROOP} attribute vec4 aEnd; attribute float aId; uniform float uHead,uDpr,uHover; uniform vec2 uFar; varying float vC,vA; void main(){ vec3 p=path(aEnd.y); p.y-=droop(aEnd.y,aEnd.y,aEnd.z,uHead,aEnd.w); vec4 c=projectionMatrix*modelViewMatrix*vec4(p,1.); gl_Position=c; float on=1.-step(.5,abs(aId-uHover)); vC=max(aEnd.z,on); vA=step(aEnd.y,uHead)*(1.-.8*smoothstep(uFar.x,uFar.y,c.w)); gl_PointSize=clamp(mix(95.,120.,1.-aEnd.z)/c.w,2.6,13.)*uDpr*(1.+on); }`,
    fragmentShader: `uniform vec3 uInk,uHot; uniform float uDim,uDpr; varying float vC,vA; ${MASK} void main(){ float d=length(gl_PointCoord-.5), w=fwidth(d); float a=1.-smoothstep(.5-w*1.5,.5,d); gl_FragColor=vec4(mix(uInk,uHot,vC),a*vA*uDim*calm());
#include <colorspace_fragment>
 }` }));
  tips.frustumCulled = false;
  /* filtres : quatre cadres. Dans le premier, deux traits : l'équilibre (gains = pertes) et le seuil d'admission (1,15). */
  const frame = new ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false, depthTest: false, vertexShader: "void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `uniform vec3 uInk; uniform float uDpr; ${MASK} void main(){ gl_FragColor=vec4(uInk,.82*calm());
#include <colorspace_fragment>
 }` });
  const G = GATES.map((x, i) => { const y = H + 0.6, z = D + 0.5, c = [[-y, -z], [-y, z], [y, z], [y, -z]], p = []; for (let k = 0; k < 4; k++) p.push(x, ...c[k], x, ...c[(k + 1) % 4]); if (i === 0) for (const v of [0, Crible.level(1.15) * (H - 0.6)]) p.push(x, v, -z, x, v, z); const g = new BufferGeometry(); put(g, "position", new Float32Array(p), 3); const l = new LineSegments(g, frame); l.renderOrder = -1; return l; });
  scene.add(...G, ribbon, tips);

  /* état piloté par le défilement */
  const S = { cx: 0, cy: 0, cz: 0, lx: 0, ly: 0, lz: 0, sx: 0, sy: 0, tx: 0, head: 60, tone: 0, dim: 1 }, light = [new Color("#181818"), new Color("#D8321A")], dark = [new Color("#D0D0D0"), new Color("#FF9B90")], tmp = new Vector3(), look = new Vector3();
  let w = 1, h = 1, dpr = 1, maxDpr = low ? 1.5 : 2, run = false, raf = 0, last = 0, time = 0, mouse = null, hover = -1, still = false, slow = 0, frames = 0, mx = 0, my = 0; const ms = [];
  function size() { w = canvas.clientWidth || 1; h = canvas.clientHeight || 1; dpr = Math.min(devicePixelRatio || 1, maxDpr); renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); uni.uRes.value.set(w * dpr, h * dpr); uni.uDpr.value = dpr; draw(); }
  function pose() {
    const tall = w / h < 0.8, k = tall ? 1.5 : w / h < 1.3 ? 1.2 : 1; look.set(S.lx, S.ly, S.lz);
    camera.position.set(S.lx + (S.cx - S.lx) * k + mx * 0.5, S.ly + (S.cy - S.ly) * k - my * 0.35, S.lz + (S.cz - S.lz) * k); camera.lookAt(look); camera.aspect = w / h;
    const sx = tall ? S.tx : S.sx, sy = tall ? 0.2 : S.sy; camera.setViewOffset(w, h, -sx * w, sy * h, w, h); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }
  function draw() {
    api.beforeDraw?.(); pose(); uni.uTime.value = time; uni.uHead.value = S.head; uni.uDim.value = S.dim; uni.uInk.value.lerpColors(light[0], dark[0], S.tone); uni.uHot.value.lerpColors(light[1], dark[1], S.tone);    renderer.render(scene, camera); frames++; api.afterDraw?.();
  }
  const project = (x, y, z) => { tmp.set(x, y, z); const d = tmp.distanceTo(camera.position); tmp.project(camera); return { x: (tmp.x + 1) / 2 * w, y: (1 - tmp.y) / 2 * h, on: tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05, d }; };
  function pick() {
    let best = -1, bd = 14 * 14; const p = new Vector3();
    if (mouse) T.forEach((t, i) => { for (let k = 0; k <= 48; k++) { const x = mix(t.start + 3, t.end, k / 48); at(t, x, time, p); p.project(camera); if (p.z > 1) continue; const dx = (p.x + 1) / 2 * w - mouse.x, dy = (1 - p.y) / 2 * h - mouse.y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } } });
    if (best !== hover) { hover = best; uni.uHover.value = best; } onHover?.(hover < 0 ? null : T[hover], mouse);
  }
  function tick(now) {
    raf = requestAnimationFrame(tick); const dt = now - last; if (low && dt < 31) return; last = now;
    if (dt < 200) { ms.push(dt); if (ms.length > 90) ms.shift(); }
    // appareil lent : on réduit la définition, puis on fige l'ondulation (le défilement continue de déplacer la caméra)
    if (ms.length === 90 && !document.hidden) { const m = [...ms].sort((a, b) => a - b)[45]; if (m > (low ? 48 : 26)) { ms.length = 0; if (++slow < 3) { maxDpr = Math.max(1, maxDpr - 0.5); size(); } else still = true; } }
    if (!still) time += Math.min(dt, 50) / 1000; if (mouse) { mx += (mouse.nx - mx) * 0.05; my += (mouse.ny - my) * 0.05; }
    if (still && !api.dirty) return; api.dirty = false; if (mouse && !low && frames % 3 === 0) pick(); draw();
  }
  const api = { S, T, size, draw, project, y: (pf) => Crible.level(pf) * (H - 0.6), dirty: true, beforeDraw: null, afterDraw: null,
    read(i, x, y, rw, rh) { uni.uRead.value[i].set((x + rw / 2) * dpr, (h - y - rh / 2) * dpr, rw / 2 * dpr, rh / 2 * dpr); },
    play(on) { if (on === run) return; run = on; if (on) { last = performance.now(); raf = requestAnimationFrame(tick); } else cancelAnimationFrame(raf); },
    point(m) { mouse = m; if (!m) { hover = -1; uni.uHover.value = -1; onHover?.(null); } },
    stats: () => ({ running: run, frames, dpr, still, median: ms.length ? [...ms].sort((a, b) => a - b)[ms.length >> 1] : null, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
    dispose() { api.play(false); for (const o of scene.children) { o.geometry.dispose(); o.material.dispose(); } renderer.dispose(); } };
  return api;
}
