// Vitrine : chiffres lus dans le registre, défilement (GSAP ScrollTrigger), scène Three.js chargée seulement si l'appareil la supporte.
// La page est complète sans ce fichier ; il ne fait qu'ajouter le mouvement et rafraîchir les comptes.
const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)], root = document.documentElement;
const quiet = matchMedia("(prefers-reduced-motion: reduce)"), small = matchMedia("(max-width: 900px)"), fr = (n) => new Intl.NumberFormat("fr-FR").format(n);

async function ledger() {
  for (const u of ["paper/strategy_ledger.json", "/api/paper/strategy_ledger.json"]) try { const r = await fetch(u); if (r.ok) { const j = await r.json(); if (Crible.threads(j).length) return j; } } catch {}
  return null;
}
function fill(L) {
  const f = Crible.funnel(L); if (!f) return;
  for (const e of $$("[data-n]")) e.textContent = fr(f[e.dataset.n]);
  if (f.at) { const t = $("#asof"); t.dateTime = new Date(f.at).toISOString(); t.textContent = new Date(f.at).toLocaleDateString("fr-FR", { timeZone: "UTC" }); }
  $("#held").firstElementChild.textContent = f.held ? fr(f.held) : "Zéro"; $("#held").lastElementChild.textContent = f.held > 1 ? "retenues." : "retenue.";
  $("#s4t").textContent = f.held > 1 ? "tiennent la sélection." : "tient la sélection."; $("#s4d").textContent = f.held ? `${fr(f.held)} y ${f.held > 1 ? "sont" : "est"} encore.` : "Aucune n'y est restée.";
  $("#origins").textContent = f.origins.filter(([k]) => k !== "autres").slice(0, 4).map(([k, n]) => `${k} (${fr(n)})`).join(", ");
  const F = Crible.fallen(Crible.threads(L)), pf = (x) => x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); $("#fallen").hidden = !F.length;
  $("#fallen").replaceChildren(...F.map((t) => { const li = document.createElement("li"), n = document.createElement("span"), a = document.createElement("b"), b = document.createElement("b"), s = document.createElement("small"); n.textContent = t.name; a.textContent = pf(t.pf); b.textContent = pf(t.livePf); s.textContent = `gains / pertes au laboratoire, puis sur prix observés après ${fr(t.liveTrades)} opérations`; li.append(n, a, " ", b, s); return li; }));
  for (const e of $$("[data-trail]")) { const s = Crible.trail(L, e.dataset.trail); if (s) { e.dataset.s = s; e.textContent = s === "live" ? "En cours" : "Rejeté"; } }
  const box = $("#names"), kids = []; for (const t of Crible.threads(L)) { const e = document.createElement(Crible.isOut(t.stop) ? "s" : "strong"); e.textContent = t.name; kids.push(e, "  "); } box.prepend(...kids);
}
function doors() { if (!globalThis.Shell) return; $("#doors").replaceChildren(...Shell.FAMILIES.map((f) => { const li = document.createElement("li"), a = document.createElement("a"), n = document.createElement("small"); a.href = (f.pages[0].u[0] === "#" ? "index.html" : "") + f.pages[0].u; a.textContent = f.t; n.textContent = `touche ${f.k}`; li.append(a, small.matches ? "" : n); return li; }));
  addEventListener("keydown", (e) => { if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const f = Shell.FAMILIES.find((x) => x.k === e.key); if (f) location.href = (f.pages[0].u[0] === "#" ? "index.html" : "") + f.pages[0].u; }); }

/* ---------- films : lus seulement à l'écran, un seul à la fois ---------- */
function films() {
  const V = $$("video"), hold = $("#hold"); let now = "signal", seen = false, paused = quiet.matches;
  const sync = () => { for (const v of V) { const on = v.dataset.film === now; v.classList.toggle("on", on); v.classList.toggle("off", !on); if (on && seen && !paused && !document.hidden) { if (!v.src) v.src = src(now) + ".mp4"; v.play().catch(() => {}); } else v.pause(); } hold.textContent = paused ? "Lire le film" : "Mettre en pause"; hold.setAttribute("aria-pressed", String(paused)); };
  hold.onclick = () => { paused = !paused; sync(); }; const src = (n) => `media/${small.matches ? "m-" : ""}${n}`; if (small.matches) for (const v of V) v.poster = src(v.dataset.film) + ".webp";
  new IntersectionObserver((E) => { seen = E.at(-1).isIntersecting; sync(); }, { threshold: 0.15 }).observe($("#screen")); document.addEventListener("visibilitychange", sync);
  const io = new IntersectionObserver((E) => { for (const e of E) if (e.isIntersecting) { now = e.target.dataset.scene; sync(); } }, { rootMargin: small.matches ? "-74% 0px -25% 0px" : "-50% 0px -49% 0px" }); $$("[data-scene]").forEach((a) => io.observe(a)); sync();
}

/* ---------- caméra : cinq plans, un par étape du texte ---------- */
const SHOTS = [
  { cx: -14, cy: 3, cz: 27, lx: -7.5, ly: 0, lz: 0, sx: 0, sy: 0.2, tx: -0.25, tone: 0 },
  { cx: -25, cy: 1.2, cz: 8.5, lx: -9, ly: 0.4, lz: -2, sx: 0.12, sy: 0.05, tx: 0, tone: 0 },
  { cx: -11, cy: 4, cz: 17, lx: 1, ly: -0.2, lz: 0, sx: -0.2, sy: 0.02, tx: 0, tone: 0 },
  { cx: 6, cy: 3.6, cz: 18, lx: 18, ly: -0.4, lz: 0, sx: 0.1, sy: 0.12, tx: 0.05, tone: 0 },
  { cx: 55, cy: 2.4, cz: 7.5, lx: 27, ly: -0.6, lz: -0.5, sx: 0.17, sy: 0, tx: 0.14, tone: 1 },
];
const ease = "power1.inOut", flat = () => { const i = $("img[data-src]"); if (i) { i.src = i.dataset.src; i.removeAttribute("data-src"); } root.classList.add("flat"); };
async function dive(L) {
  const gl = (() => { try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; } })(), T = L ? Crible.threads(L) : [];
  if (quiet.matches || !gl || !T.length || typeof ScrollTrigger === "undefined") return flat();
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); // la page s'affiche d'abord, la 3D se prépare ensuite
  const { createScene, GATES } = await import("./vitrine-scene.js"), low = small.matches || (navigator.hardwareConcurrency || 8) <= 4, who = $("#who"), tags = $("#tags"), box = $(".dive"), sea = $(".sea");
  let sc; try { sc = createScene($("#sea"), T, { low, onHover }); } catch { return flat(); }
  // contexte graphique perdu (veille, pilote) : l'image fixe prend le relais, la scène est libérée
  let alive = true; $("#sea").addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (!alive) return; alive = false; ScrollTrigger.getById("dive")?.kill(); sc.dispose(); root.classList.remove("live"); flat(); ScrollTrigger.refresh(); });
  const NAMES = ["Laboratoire", "Simulation", "Sélection", "Preuve"], tag = NAMES.map((n) => { const s = document.createElement("span"); s.textContent = n; tags.append(s); return s; }), bar = tags.appendChild(document.createElement("span")); bar.textContent = "seuil 1,15"; bar.className = "bar";
  function onHover(t, m) { who.hidden = !t; if (!t) return; if (who.dataset.id !== t.id) { who.dataset.id = t.id; const b = document.createElement("b"), s = document.createElement("span"), i = document.createElement("small"); b.textContent = t.name; s.textContent = Crible.LABEL[t.stop]; i.textContent = t.pf === null ? "Aucune opération au laboratoire" : `Gains / pertes au laboratoire : ${t.pf.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}, ${fr(t.trades)} opérations`; who.replaceChildren(b, s, i); } const x = Math.min(m.x + 16, innerWidth - 320), y = m.y > innerHeight - 150 ? m.y - 100 : m.y + 16; who.style.transform = `translate(${x}px,${y}px)`; }
  const FOG = [221, 226, 225], DEEP = [13, 14, 16]; let tone = -1;
  // zones de lecture : les fils s'effacent derrière chaque texte ; mesurées une fois, puis déplacées avec le défilement
  const READ = [$(".hero-foot"), ...$$(".step > div")]; let zones = [];
  const measure = () => { const b = box.getBoundingClientRect(); zones = READ.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top - b.top, r.width, r.height]; }); };
  sc.beforeDraw = () => { const y = box.getBoundingClientRect().top - sea.getBoundingClientRect().top; zones.forEach(([x, t, w, h], i) => sc.read(i, x, t + y, w, h)); sc.read(5, 0, -40, innerWidth, gauge.classList.contains("on") ? 104 : 74); };
  const gauge = $("#gauge");
  sc.afterDraw = () => {
    GATES.forEach((x, i) => { const p = sc.project(x, 4.8, i === 3 ? 7.5 : -7.5), s = tag[i], near = p.on && p.d < 40 && p.y > 140; s.style.opacity = near ? 1 : 0; if (near) s.style.transform = `translate(${p.x.toFixed(1)}px,${(p.y - 24).toFixed(1)}px)`; });
    { const p = sc.project(0, sc.y(1.15), -7.5), on = p.on && p.d < 40 && p.y > 130 && p.x < innerWidth - 90; bar.style.opacity = on ? 1 : 0; if (on) bar.style.transform = `translate(${(p.x - 78).toFixed(1)}px,${(p.y - 10).toFixed(1)}px)`; }
    if (sc.S.tone !== tone) { tone = sc.S.tone; box.style.setProperty("--bg", `rgb(${FOG.map((a, i) => Math.round(a + (DEEP[i] - a) * tone)).join()})`); tags.style.color = tone > 0.5 ? "#EEECE7" : "#14181A"; }
  };
  Object.assign(sc.S, SHOTS[0]); measure(); sc.size(); new ResizeObserver(() => { measure(); if (alive) sc.size(); }).observe($("#sea")); document.fonts?.ready.then(measure);
  // jamais de boucle hors de l'écran ou dans un onglet caché
  let seen = false; const run = () => alive && sc.play(seen && !document.hidden); new IntersectionObserver((E) => { seen = E.at(-1).isIntersecting; run(); }).observe(sea); document.addEventListener("visibilitychange", run);
  if (matchMedia("(hover: hover)").matches) { box.addEventListener("pointermove", (e) => { const r = sea.getBoundingClientRect(); sc.point({ x: e.clientX - r.left, y: e.clientY - r.top, nx: e.clientX / innerWidth * 2 - 1, ny: e.clientY / innerHeight * 2 - 1 }); }); box.addEventListener("pointerleave", () => sc.point(null)); }
  // entrée : les fils avancent jusqu'à leur point d'arrêt. Une seule fois, et seulement si l'on est en haut de page.
  if (scrollY < innerHeight * 0.5) gsap.fromTo(sc.S, { head: -26 }, { head: 60, duration: 2.6, ease: "power2.in" });
  const tl = gsap.timeline({ defaults: { ease, duration: 1 }, scrollTrigger: { id: "dive", trigger: box, start: "top top", end: "bottom bottom", scrub: 0.7, onUpdate: () => (sc.dirty = true) } });
  // chaque plan est atteint quand le texte de son étape est lisible, puis tenu un instant
  const steps = $$(".step"), H = box.offsetHeight - innerHeight, pos = steps.map((s) => Math.min(1, (s.offsetTop + s.offsetHeight - innerHeight * 1.05) / H));
  let prev = 0; SHOTS.slice(1).forEach((k, i) => { const { tone: t, ...cam } = k, from = i ? prev + 0.035 : 0, d = Math.max(0.05, pos[i] - from); tl.to(sc.S, { ...cam, duration: d }, from); tl.to(sc.S, { tone: t, duration: d * 0.4 }, from + d * 0.3); prev = pos[i]; }); tl.to({}, { duration: 0.0001 }, 1);
  root.classList.add("live"); globalThis.__vitrine = sc.stats;
}

/* ---------- le reste du défilement ---------- */
function scrolls() {
  // jauge : visible pendant la plongée, l'étape en cours est marquée
  const gauge = $("#gauge"), G = [...gauge.children], S = $$(".step"), mark = () => { const b = $(".dive").getBoundingClientRect(), i = S.findLastIndex((s) => s.getBoundingClientRect().bottom < innerHeight * 1.75); gauge.classList.toggle("on", !root.classList.contains("flat") && b.top < -innerHeight * 0.55 && b.bottom > innerHeight * 0.6); G.forEach((e, k) => (k === i - 1 || (k === 3 && i === 3) ? e.setAttribute("aria-current", "step") : e.removeAttribute("aria-current"))); };
  addEventListener("scroll", mark, { passive: true }); mark();
  const top = $(".top"), dark = () => { const y = $(".top").offsetHeight, over = [".films", ".limits"].some((q) => { const r = $(q).getBoundingClientRect(); return r.top < y && r.bottom > y; }), d = $("#fin-crible").getBoundingClientRect(); top.classList.toggle("night", d.top < innerHeight * (root.classList.contains("flat") ? 0.05 : 0.45) && !over); top.classList.toggle("fog", over); };
  addEventListener("scroll", dark, { passive: true }); dark();
  if (quiet.matches || typeof ScrollTrigger === "undefined") return;
  // l'écran du terminal se redresse quand il arrive ; le trait de coupe traverse les noms au rythme du défilement
  gsap.matchMedia().add("(min-width: 901px)", () => { gsap.fromTo(".glass", { rotateY: 24, rotateX: 4, scale: 0.9 }, { rotateY: 0, rotateX: 0, scale: 1, ease: "none", scrollTrigger: { trigger: ".reel", start: "top 95%", end: "top 12%", scrub: 0.5 } }); });
  gsap.fromTo("#names", { "--cut": "0%" }, { "--cut": "100%", ease: "none", scrollTrigger: { trigger: "#names", start: "top 80%", end: "bottom 75%", scrub: true } });
}
if (typeof gsap !== "undefined" && typeof ScrollTrigger !== "undefined") gsap.registerPlugin(ScrollTrigger);
doors(); films();
const L = await ledger(); if (L) fill(L);
await dive(L).catch((e) => { console.warn("Scène indisponible :", e); flat(); });
scrolls(); document.fonts?.ready.then(() => globalThis.ScrollTrigger?.refresh());
