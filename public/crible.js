"use strict";
/* La barre du crible : un trait par stratégie, dans l'ordre d'arrivée. Hauteur : facteur de profit au laboratoire, au-dessus ou
   au-dessous de l'équilibre. Rouge : rejetée. Trait plein : encore suivie. Souris, doigt ou flèches du clavier pour lire un nom. */
Crible.steps = (ledger) => {
  const f = Crible.funnel(ledger); if (!f) return null; const ol = document.createElement("ol"); ol.className = "path slab"; ol.setAttribute("aria-label", "Parcours des stratégies");
  for (const [t, n, note] of Crible.path(f)) { const li = document.createElement("li"), a = document.createElement("span"), b = document.createElement("b"), c = document.createElement("small"); a.textContent = t; b.textContent = n; c.textContent = note; li.append(a, b, c); ol.append(li); } return ol;
};
Crible.bar = (ledger, { width = 900, height = 96 } = {}) => {
  const T = Crible.threads(ledger), f = Crible.funnel(ledger); if (!f) return null;
  const NS = "http://www.w3.org/2000/svg", mk = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const W = Math.max(280, Math.round(width)), H = height, mid = H * 0.5, amp = mid - 5, step = W / T.length, day = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
  const root = document.createElement("div"), read = document.createElement("p"), svg = mk("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: H, class: "crible-svg", tabindex: 0, role: "slider", "aria-label": `Crible : ${f.total} stratégies, ${f.out} rejetées, ${f.open} encore suivies`, "aria-valuemin": 1, "aria-valuemax": T.length, "aria-valuenow": T.length, preserveAspectRatio: "none" });
  root.className = "crible"; read.className = "crible-read"; svg.append(mk("line", { x1: 0, x2: W, y1: mid, y2: mid, class: "cr-mid" }));
  const L = T.map((t, i) => { const x = (i + 0.5) * step, v = Crible.level(t.pf), y = v === null ? H - 2 : mid - v * amp, out = Crible.isOut(t.stop), e = mk("line", { x1: x, x2: x, y1: v === null ? H - 7 : mid, y2: Math.abs(y - mid) < 1.5 ? mid - 1.5 : y, class: out ? "cr-out" : "cr-open", "stroke-width": out ? Math.min(1.6, step * 0.5) : Math.min(3.2, step * 0.72) }); svg.append(e); return e; });
  const rest = () => { const a = document.createElement("span"), b = document.createElement("span"); a.textContent = `${day(T[0].at)} au ${day(T.at(-1).at)}, dans l'ordre d'arrivée.`; b.textContent = "Au-dessus du trait, les gains dépassaient les pertes au laboratoire."; read.replaceChildren(a, " ", b); };
  let cur = -1; const show = (i) => { L[cur]?.classList.remove("on"); cur = i; const t = T[i]; if (!t) return rest(); L[i].classList.add("on"); const b = document.createElement("b"), s = document.createElement("span"); b.textContent = t.name; s.textContent = ` ${Crible.LABEL[t.stop]}. ` + (t.pf === null ? "Aucune opération au laboratoire." : `Gains / pertes ${t.pf.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} au laboratoire.`); read.replaceChildren(b, s); svg.setAttribute("aria-valuenow", i + 1); svg.setAttribute("aria-valuetext", b.textContent + "," + s.textContent); };
  const at = (e) => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(T.length - 1, Math.floor(((e.clientX - r.left) / r.width) * T.length))); };
  svg.onpointermove = svg.onpointerdown = (e) => show(at(e)); svg.onpointerleave = (e) => { if (e.pointerType === "mouse") show(-1); }; svg.onblur = () => show(-1);
  svg.onkeydown = (e) => { const n = { ArrowRight: cur + 1, ArrowUp: cur + 1, ArrowLeft: cur < 0 ? T.length - 1 : cur - 1, ArrowDown: cur - 1, Home: 0, End: T.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); show(Math.max(0, Math.min(T.length - 1, n))); };
  rest(); root.append(svg, read); return root;
};
