"use strict";
/* Le juge : talent ou chance ? Page « Le juge », page « Études du Fonds Alpha » et avis sur chaque stratégie des ligues.
   Calcul : judge_core.js (pur). Données figées : judge_data.js. Données vivantes : paper/leagues.json et strategy_ledger.json. */
const Paper = (() => {
  const C = {}, base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  // un fichier du paper trading, relu au plus une fois par minute ; null s'il manque
  return { get(f) {
    if (base() == null) return Promise.resolve(null);
    if (!C[f] || Date.now() - C[f].at > 60e3) C[f] = { at: Date.now(), p: fetch(base() + f + ".json?t=" + Date.now(), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) };
    return C[f].p;
  } };
})();

const LeagueJudge = (() => {
  const VERDICT = { tient: ["Tient", "up"], confirmer: ["Bon début", "cyan"], indecis: ["Pas prouvé", "warn"], ecarter: ["À écarter", "down"], tot: ["Trop tôt", "neutral"], arret: ["Arrêtée", "neutral"] };
  const YEAR = 365 * 86400e3, nb = (v, d = 1) => (v == null || !Number.isFinite(v) ? "?" : v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }).replace("-", "−"));
  const sgn = (v, d = 1) => (v > 0 ? "+" : "") + nb(v, d) + " %";
  const nameOfStrategy = (e) => (typeof LeagueText !== "undefined" && LeagueText.label ? LeagueText.label(e) : e.name);
  const chip = (v) => h("span", { class: "chip " + VERDICT[v][1] }, VERDICT[v][0]);
  // carnet réel → suite de gains : les opérations ouvertes au même instant ne comptent que pour un seul pari
  function subject(e) {
    const b = e?.d2?.book, T = b?.trades || []; if (!T.length || !(b.capital > 0)) return null;
    const M = new Map(); let cost = 0;
    for (const t of T) { M.set(t.tOpen, (M.get(t.tOpen) || 0) + t.pnl / b.capital); cost += ((t.fees || 0) + (t.exec || 0)) / b.capital; }
    const K = [...M.keys()].sort((a, c) => a - c), years = Math.max(1 / 365, (Math.max(...T.map((t) => t.tClose)) - K[0]) / YEAR);
    return { id: e.id, nom: nameOfStrategy(e), x: K.map((k) => M.get(k)), annees: years, ops: T.length, connus: cost / years, live: true };
  }
  const judge = (s, essais, frais = 0) => Juge.juger(s.x, { essais, frais, fraisConnus: s.connus || 0, an: s.annees ? s.x.length / s.annees : s.an || 12, ref: s.r, annees: s.annees ?? s.x.length / (s.an || 12) });
  // toutes les stratégies passées par les vrais prix : actives (jugées sur leurs opérations) puis arrêtées (résumé du carnet)
  function rows(lg, ledger) {
    const L = ledger?.strategies || [], essais = L.length || (lg?.entries || []).length || 1, seen = new Set(), out = [];
    for (const e of (lg?.entries || []).filter((x) => x.division === "D2" || x.division === "D3")) {
      const s = subject(e), r = s && judge(s, essais); seen.add(e.id);
      const v = r ? r.verdict : "tot", gain = s ? s.x.reduce((a, b) => a + b, 0) * 100 : 0;
      out.push({ id: e.id, nom: nameOfStrategy(e), fam: e.family, div: e.division, v, r, ops: s?.ops || 0, jours: s ? s.annees * 365 : 0, gain, bets: s?.x.length || 0, lab: (e.d1Stats || e.d1)?.profitFactor });
    }
    for (const s of L.filter((x) => x.d2Stats?.trades > 0 && !seen.has(x.id))) out.push({ id: s.id, nom: nameOfStrategy(s), fam: s.family, div: "—", v: "arret", ops: s.d2Stats.trades, gain: (s.d2Stats.totalReturn ?? 0) * 100, why: s.exitReason, lab: s.d1Stats?.profitFactor });
    return { essais, rows: out.sort((a, b) => (a.v === "arret") - (b.v === "arret") || (b.r?.force ?? -9) - (a.r?.force ?? -9) || b.gain - a.gain) };
  }
  // ce qui manque, en une phrase
  function missing(x) {
    if (x.v === "arret") return x.why ? "Sortie de la ligue : " + x.why.replace(/^D2 : /, "") : "Sortie de la ligue";
    if (!x.r) return `${x.bets} pari${x.bets > 1 ? "s" : ""} distinct${x.bets > 1 ? "s" : ""}, il en faut 8 pour calculer`;
    const r = x.r; if (x.v === "ecarter") return "La perte dépasse ce que la malchance explique d'ordinaire";
    return `Preuve ${nb(r.force)} pour ${nb(r.exige)} demandés, ${nb(x.jours, 0)} jours de recul sur 3 ans`;
  }
  const bar = (r) => { if (!r) return h("span", { class: "dim" }, "—"); const v = Math.max(-4, Math.min(4, r.force)); return h("span", { class: "jaxe", title: `force de la preuve : ${nb(r.force)}` }, h("i", { class: v < 0 ? "m" : "", style: `left:${v < 0 ? 50 + v * 12.5 : 50}%;width:${Math.abs(v) * 12.5}%` })); };

  // note au laboratoire contre résultat sur vrais prix (carnet permanent, 15 opérations au moins)
  function labReal(ledger) {
    const P = (ledger?.strategies || []).filter((s) => s.d2Stats?.trades >= 15 && s.d1Stats?.profitFactor > 0 && s.d2Stats.profitFactor > 0).map((s) => ({ n: nameOfStrategy(s), a: s.d1Stats.profitFactor, b: s.d2Stats.profitFactor, k: s.d2Stats.trades }));
    if (P.length < 5) return null;
    const med = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    return { P, lab: med(P.map((p) => p.a)), real: med(P.map((p) => p.b)), win: P.filter((p) => p.b > 1).length };
  }
  function scatter(L) {
    const w = 900, H = 300, x = (v) => 40 + (Math.log(Math.max(1, Math.min(6, v))) / Math.log(6)) * (w - 70), y = (v) => 12 + ((2.4 - Math.min(2.4, v)) / 2.4) * (H - 56), S = Ch.el, t = (a, s, c) => S("text", a, s);
    return h("div", { class: "scroll" }, S("svg", { viewBox: `0 0 ${w} ${H}`, class: "jsvg", role: "img", "aria-label": "Note au laboratoire et résultat sur vrais prix" },
      [0, 1, 2].map((v) => [S("line", { x1: 40, x2: w - 20, y1: y(v), y2: y(v), stroke: v === 1 ? "var(--fg)" : "var(--line-hi)" }), t({ x: 14, y: y(v) + 5 }, v)]),
      [1, 1.5, 2, 3, 5].map((v) => t({ x: x(v), y: H - 24, "text-anchor": "middle" }, nb(v, v % 1 ? 1 : 0))), t({ x: 40, y: H - 4 }, "note au laboratoire →"),
      t({ x: w - 20, y: y(1) - 8, "text-anchor": "end", class: "fort" }, "gagne sur vrais prix"), t({ x: w - 20, y: y(1) + 20, "text-anchor": "end", class: "fort" }, "perd"),
      L.P.map((p) => S("circle", { cx: x(p.a), cy: y(p.b), r: 3 + Math.sqrt(p.k) / 1.6, fill: p.b > 1 ? "var(--mint)" : "var(--rose)", opacity: 0.75 }, S("title", {}, `${p.n} : ${nb(p.a, 2)} au laboratoire, ${nb(p.b, 2)} en vrai, ${p.k} opérations`)))));
  }

  const F = { v: "", fam: "", q: "" }; let box = null, last = null, ledger = null;
  function draw() {
    if (!box) return;
    const R = rows(last, ledger), n = (v) => R.rows.filter((r) => r.v === v).length, live = R.rows.filter((r) => r.v !== "arret");
    const body = h("tbody", {}), count = h("span", { class: "muted", role: "status" });
    const fill = () => {
      const S = R.rows.filter((r) => (!F.v || r.v === F.v) && (!F.fam || r.fam === F.fam) && r.nom.toLowerCase().includes(F.q.toLowerCase()));
      count.textContent = `${S.length} sur ${R.rows.length}`;
      body.replaceChildren(...S.map((r) => h("tr", {}, h("td", { class: "wrap" }, r.r ? h("a", { href: "#juge", onclick: () => { LeagueJudge.want = r.id; } }, r.nom) : h("b", {}, r.nom), h("span", { class: "sub2" }, `${FAMILY_LBL[r.fam] || "Famille inconnue"}${r.div !== "—" ? " · " + r.div : ""}`)),
        h("td", {}, chip(r.v)), h("td", { class: "num" }, r.ops), h("td", { class: "num " + cls(r.gain) }, sgn(r.gain)), h("td", {}, bar(r.r)), h("td", { class: "wrap muted clamp", title: missing(r) }, h("span", {}, missing(r))))));
      if (!S.length) body.append(h("tr", {}, h("td", { colspan: 6, class: "muted" }, "Aucune stratégie avec ces filtres.")));
    };
    const sel = (k, l, o) => h("label", {}, l, h("select", { onchange: (e) => { F[k] = e.target.value; fill(); } }, o.map(([v, t]) => h("option", { value: v, selected: F[k] === v || null }, t))));
    const L = labReal(ledger), ready = live.filter((r) => r.v === "tient" || r.v === "confirmer").length;
    fill();
    const old = document.activeElement, typing = old && box.contains(old) && old.type === "search" ? old.selectionStart : null;
    box.replaceChildren(panel("L'avis du juge", { sub: "gain, chance, frais et recul, sur les vraies opérations de chaque stratégie",
      noteText: `Les opérations ouvertes au même instant comptent pour un seul pari. Les ${R.essais} stratégies du carnet comptent toutes comme des essais : plus on essaie, plus la meilleure a de chances de n'être qu'un coup de chance, et plus la barre monte. L'avis n'agit pas sur les ligues : il informe. Les stratégies arrêtées gardent leur résumé, leurs opérations ne sont plus publiées. La comparaison avec le marché n'est pas mesurée ici.` },
      h("p", { class: "lead" }, live.length ? `${live.length} stratégies en jeu : ${ready ? `${ready} donne${ready > 1 ? "nt" : ""} de bons signes` : "aucune n'a fait ses preuves"}${n("ecarter") ? `, ${n("ecarter")} à écarter` : ""}${n("tot") ? `, ${n("tot")} trop récente${n("tot") > 1 ? "s" : ""}` : ""}. Touchez un nom pour ouvrir son examen.` : "Aucune stratégie en jeu pour l'instant."),
      h("div", { class: "filters" }, sel("v", "Avis", [["", "Tous"], ...Object.entries(VERDICT).filter(([k]) => n(k)).map(([k, t]) => [k, `${t[0]} (${n(k)})`])]), sel("fam", "Famille", [["", "Toutes"], ...Object.entries(FAMILY_LBL)]),
        h("label", {}, "Nom", h("input", { type: "search", value: F.q, oninput: (e) => { F.q = e.target.value; fill(); } })), count),
      h("div", { class: "scroll nolimit" }, h("table", {}, h("thead", {}, h("tr", {}, ["Stratégie", "Avis", "Opérations", "Gain", "Preuve : perte ← → gain", "Ce qui manque"].map((t, i) => h("th", { scope: "col", class: i === 2 || i === 3 ? "num" : null }, t)))), body))),
      L ? panel("Le laboratoire prédit-il la réalité ?", { sub: `${L.P.length} stratégies avec au moins 15 opérations réelles` },
        h("p", { class: "lead" }, `Pas pour l'instant. Au laboratoire, la note médiane est de ${nb(L.lab, 2)} ; sur de vrais prix, elle tombe à ${nb(L.real, 2)}. ${L.win} stratégie${L.win > 1 ? "s" : ""} sur ${L.P.length} gagne${L.win > 1 ? "nt" : ""} de l'argent (note au-dessus de 1).`), scatter(L),
        h("p", { class: "muted" }, "Les prix du laboratoire sont fabriqués, et certains signaux y sont placés d'avance : une bonne note y est plus facile. La période réelle est courte, le constat peut changer.")) : "");
    if (typing != null) { const i = box.querySelector("input[type=search]"); i.focus(); i.setSelectionRange(typing, typing); }
  }
  function show(lg) { if (!lg) return ""; box ||= h("div", { class: "stack" }); last = lg; draw(); Paper.get("strategy_ledger").then((l) => { if (l && l !== ledger) { ledger = l; draw(); } }); return box; }
  return { panel: show, subject, judge, rows, labReal, missing, VERDICT, nb, sgn, chip, bar, want: null };
})();

/* ---------- démonstrations fabriquées et résumés des études ---------- */
const FundStudies = (() => {
  const D = JudgeData, C = D.calibration, idx = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
  const plus = (m, k) => { const n = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + k; return Math.floor(n / 12) + "-" + String((n % 12) + 1).padStart(2, "0"); };
  const demo = [
    { id: "hasard", nom: "Exemple : le faux miracle", x: C.exemples.chance, essais: 1, vrais: 200, connus: 0.01, demo: true },
    { id: "talent", nom: "Exemple : le vrai gain caché", x: C.exemples.vrai, essais: 1, connus: 0.01, demo: true }].map((s) => ({ ...s, r: D.bourse.slice(-s.x.length) }));
  return { list: D.fonds, demo, idx, plus, C };
})();

App.views.juge = (() => {
  const { nb, judge, chip, VERDICT } = LeagueJudge, { idx, plus, C } = FundStudies, z = {}, S = { list: [...FundStudies.demo], cur: null, exact: null, R: null };
  const an = (m) => m.slice(5, 7) + "/" + m.slice(0, 4), el = Ch.el;
  const trials = () => S.exact ?? Math.round(10 ** ((z.essais.value / 100) * 3)), cursor = (n) => Math.round((Math.log10(Math.max(1, n)) / 3) * 100);
  // lecture des chiffres collés : « date ; valeur » ou une valeur par ligne
  function read() {
    const L = z.texte.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), P = []; let bad = 0;
    for (const l of L) {
      let c = l.split(/[;\t]/); if (c.length < 2) { const m = l.match(/^(\d{4}-\d\d(?:-\d\d)?|\d\d\/\d\d\/\d{4})\s*[, ]\s*(.+)$/); c = m ? [m[1], m[2]] : [l]; }
      c = c.map((v) => v.trim()); let d = c.length > 1 ? c[0] : null; const v = c.length > 1 ? c[1] : c[0];
      if (d) { const f = d.match(/^(\d\d)\/(\d\d)\/(\d{4})$/); if (f) d = f[3] + "-" + f[2] + "-" + f[1]; if (/^\d{4}-\d\d$/.test(d)) d += "-28"; if (!/^\d{4}-\d\d-\d\d/.test(d)) { bad++; continue; } }
      let q = v.replace(/[%\s\u00a0€$]/g, "").replace("−", "-"); q = q.includes(",") && !q.includes(".") ? q.replace(",", ".") : q.replace(/,/g, "");
      if (q === "" || !isFinite(+q)) { bad++; continue; } P.push([d && d.slice(0, 10), +q]);
    }
    const dated = P.length && P.every((p) => p[0]); if (dated) P.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    let g = z.sorte.value === "cap" ? P.slice(1).map((p, i) => [p[0], P[i][1] > 0 ? p[1] / P[i][1] - 1 : NaN]) : P.map((p) => [p[0], p[1] / 100]);
    if (g.some((p) => !isFinite(p[1]) || p[1] < -1)) return { erreur: "Un gain est impossible (perte de plus de 100 %, ou capital nul). Vérifiez le type de chiffres choisi." };
    if (dated && z.depuis.value) g = g.filter((p) => p[0] >= z.depuis.value);
    const rf = (+z.sansrisque.value || 0) / 100, s = { nom: "Vos chiffres", essais: 1, connus: Math.max(0, +z.deja.value || 0) / 100, rates: bad };
    if (dated) {
      const M = new Map(); for (const [d, v] of g) { const k = d.slice(0, 7); M.set(k, (M.get(k) ?? 1) * (1 + v)); }
      const K = [...M.keys()]; if (K.length < 8) return { erreur: "Il faut au moins 8 mois de chiffres." };
      if (idx(K[0], K.at(-1)) + 1 !== K.length) return { erreur: `Il manque des mois entre ${an(K[0])} et ${an(K.at(-1))}. Ajoutez-les, avec 0 si rien n'a été gagné.` };
      s.x = K.map((k) => M.get(k) - 1 - rf / 12); s.d = K[0];
    } else { s.an = +z.pas.value; s.x = g.map((p) => p[1] - rf / s.an); if (s.x.length < 8) return { erreur: P.length ? "Il faut au moins 8 lignes." : "Collez vos chiffres, ou choisissez un fichier." }; }
    return Juge.ecart(s.x) < 1e-9 ? { erreur: "Tous les gains sont identiques : rien à juger." } : s;
  }
  function sentence(s, R) {
    const v = R.verdict, g = nb(Math.abs(R.gain * 100));
    if (s.live) { const t = s.x.reduce((a, b) => a + b, 0) * 100; return `${t < 0 ? "Elle perd" : "Elle gagne"} ${nb(Math.abs(t))} % du capital sur ses opérations closes, en ${nb(s.annees * 365, 0)} jours. ` + (v === "tot" ? "C'est trop court pour distinguer une règle d'un bon ou d'un mauvais moment." : v === "ecarter" ? "La perte dépasse déjà ce que la malchance explique d'ordinaire." : ""); }
    if (v === "tient" && R.recent?.eteinte) return `Elle passe les cinq contrôles, mais elle semble éteinte : sur les ${nb(R.recent.annees, 0)} dernières années, son gain (${nb(R.recent.gain * 100)} % par an) ne se distingue plus de zéro.`;
    if (v === "tient") return `Elle passe les cinq contrôles : ${g} % par an au-dessus d'un placement sans risque, plus que ce que la chance donnerait.`;
    if (v === "confirmer") return "Aucun contrôle raté, mais il en manque : regardez les lignes « non mesuré ».";
    if (v === "tot") return "Moins d'un an de recul : on ne distingue pas encore une bonne règle d'une bonne période.";
    if (v === "ecarter") return R.gain <= 0 ? `Après frais, elle rapporte moins qu'un placement sans risque (${nb(R.gain * 100)} % par an).` : `Elle gagne ${g} % par an, mais presque rien de plus que la Bourse à risque égal.`;
    return `Elle gagne ${g} % par an, sans que l'on puisse exclure la chance.` + (R.attendre > 1 && R.attendre < 200 ? ` Au même rythme, il faudrait encore environ ${nb(R.attendre, 0)} ans pour trancher.` : "");
  }
  function show() {
    const free = z.choix.value === "libre"; z.perso.hidden = !free; const n = trials(), f = +z.frais.value / 100;
    const s = (S.cur = free ? read() : S.list.find((q) => q.id === z.choix.value) || S.list[0]); z.oessais.textContent = nb(n, 0); z.ofrais.textContent = nb(f * 100, 2) + " pt";
    z.notessais.textContent = free ? "Comptez toutes les variantes essayées, même abandonnées." : s.id === "hasard" ? "Annoncé par son inventeur : 1." : s.id === "talent" ? "Une seule, pour de vrai." : s.live ? `Compte connu : ${s.essais} stratégies au carnet.` : "";
    z.alerte.hidden = !s.vrais; if (s.vrais) { const said = n >= s.vrais; z.alerte.firstChild.textContent = said ? "Une fois les 200 essais avoués, le verdict change. La courbe, elle, n'a pas bougé." : "Cette stratégie est un piège : c'est la meilleure de 200 suites de gains tirées au hasard. Mais personne ne l'a dit au juge."; z.alerte.lastChild.textContent = said ? "Revenir à 1 essai" : "Avouer les 200 essais"; }
    
    const R = (S.R = s.erreur ? null : judge(s, n, f)); z.detail.hidden = !R;
    if (!R) { z.mot.textContent = "En attente"; z.mot.className = "jmot"; z.phrase.textContent = s.erreur || `Trop peu de paris distincts (${s.x.length}) pour calculer.`; return; }
    z.mot.textContent = { tient: "Elle tient", confirmer: "Bon début", indecis: "Pas prouvé", ecarter: "À écarter", tot: "Trop tôt" }[R.verdict]; z.mot.className = "jmot " + VERDICT[R.verdict][1];
    z.phrase.textContent = sentence(s, R) + (s.rates ? ` ${s.rates} ligne(s) illisible(s) ignorée(s).` : "");
    const T = { gain: ["Gagne-t-elle vraiment ?", `Preuve ${nb(R.t)}, il faut 2.`], chance: ["Mieux que la chance ?", `${nb(Math.min(99.9, R.deflate * 100))} % de confiance après ${nb(n, 0)} essai${n > 1 ? "s" : ""}, il faut 95 %.`],
      marche: ["Mieux que la Bourse ?", R.alpha == null ? "Pas d'indice de comparaison ici." : `${nb(R.alpha * 100)} % par an à risque égal, preuve ${nb(R.tAlpha)}, il faut 2.`],
      frais: ["Résiste-t-elle à des frais doublés ?", s.connus || f ? `Gain par unité de risque : ${nb(R.sharpe, 2)} puis ${nb(R.sharpeStress, 2)}.` : "Indiquez des frais pour le savoir."], recul: ["Assez de recul ?", R.annees < 1 ? `${nb(R.annees * 365, 0)} jours, il faut 3 ans.` : `${nb(R.annees)} ans, il faut 3 ans.`] };
    z.portes.replaceChildren(...R.portes.map((p) => h("li", {}, h("b", { class: p.ok == null ? "muted" : p.ok ? "up" : "down" }, p.ok == null ? "Non mesuré" : p.ok ? "Oui" : "Non"), h("span", {}, T[p.id][0]), h("span", { class: "muted" }, T[p.id][1]))));
    draw();
  }
  function draw() {
    const R = S.R, s = S.cur; if (!R || !z.regle.clientWidth) return;
    { const w = z.regle.clientWidth, lo = Math.min(-3, R.force - 2.2), hi = Math.max(6, R.force + 2.2, R.exige + 0.6), X = (v) => ((v - lo) / (hi - lo)) * w, col = R.force >= R.exige ? "var(--mint)" : R.force < 0 ? "var(--rose)" : "var(--amber)", cx = X(R.force), ex = X(R.exige), anc = (x) => (x < 90 ? "start" : x > w - 90 ? "end" : "middle"), n = trials();
      z.regle.replaceChildren(el("svg", { width: w, height: 104, class: "jsvg", role: "img", "aria-label": "Force de la preuve comparée à la chance" }, el("rect", { x: 0, y: 40, width: ex, height: 26, fill: "var(--line)" }), el("line", { x1: ex, x2: ex, y1: 30, y2: 76, stroke: "var(--fg)", "stroke-width": 2 }),
        el("text", { x: ex, y: 94, "text-anchor": anc(ex), class: "fort" }, `barre à franchir, ${nb(n, 0)} essai${n > 1 ? "s" : ""}`), ex > 330 && X(R.force - 1.645) > 140 ? el("text", { x: 8, y: 58 }, "zone de la chance") : null,
        el("line", { x1: X(R.force - 1.645), x2: X(R.force + 1.645), y1: 53, y2: 53, stroke: col, "stroke-width": 5 }), el("circle", { cx, cy: 53, r: 10, fill: col }), el("text", { x: cx, y: 24, "text-anchor": anc(cx), class: "fort" }, "cette stratégie"))); }
    { const w = z.courbe.clientWidth, H = 190, cum = (a) => a.reduce((c, v) => (c.push(c.at(-1) * (1 + v)), c), [1]), f = +z.frais.value / 100 / (s.annees ? s.x.length / s.annees : s.an || 12), c = cum(s.x.map((v) => v - f)), m = s.r && cum(s.r), T = [...c, ...(m || [])], lo = Math.log(Math.max(0.01, Math.min(...T))), hi = Math.log(Math.max(...T)), et = hi - lo || 1;
      const Y = (v) => 12 + ((hi - Math.log(Math.max(0.01, v))) / et) * (H - 38), P = (a) => a.map((v, i) => (i ? "L" : "M") + ((i / (a.length - 1)) * (w - 58)).toFixed(1) + " " + Y(v).toFixed(1)).join("");
      let yc = Y(c.at(-1)) + 4, ym = m && Y(m.at(-1)) + 4; if (m && Math.abs(yc - ym) < 17) { const k = yc <= ym ? -1 : 1, mid = (yc + ym) / 2; yc = mid + k * 8.5; ym = mid - k * 8.5; }
      z.courbe.replaceChildren(el("svg", { width: w, height: H, class: "jsvg", role: "img", "aria-label": "Évolution de 1 euro" }, el("line", { x1: 0, x2: w - 58, y1: Y(1), y2: Y(1), stroke: "var(--line-hi)" }), m ? [el("path", { d: P(m), fill: "none", stroke: "var(--muted)", "stroke-width": 1.5, "stroke-dasharray": "5 4" }), el("text", { x: w - 52, y: ym }, nb(m.at(-1), 2))] : null,
        el("path", { d: P(c), fill: "none", stroke: "var(--fg)", "stroke-width": 2.2 }), el("text", { class: "fort", x: w - 52, y: yc }, nb(c.at(-1), 2)), s.d ? [el("text", { x: 0, y: H - 2 }, an(s.d)), el("text", { x: w - 58, y: H - 2, "text-anchor": "end" }, an(plus(s.d, s.x.length - 1)))] : null));
      z.legende.textContent = s.live ? `Capital de départ ramené à 1, frais comptés (${s.ops} opérations, ${s.x.length} paris distincts).` : "Ce que devient 1, au-dessus d'un placement sans risque." + (m ? " En pointillé : une Bourse fabriquée pour l'exemple." : ""); }
  }
  function choose(id) { z.choix.value = id; const s = S.list.find((q) => q.id === id); S.exact = s ? s.essais : 1; z.essais.value = cursor(S.exact); z.frais.value = 0; show(); }
  function options() {
    const G = [["Démonstration (fabriquée)", (s) => s.demo], ["Stratégies en jeu dans les ligues", (s) => s.live]], cur = z.choix.value;
    z.choix.replaceChildren(h("option", { value: "libre" }, "Mes propres chiffres…"), ...G.map(([g, f]) => { const l = S.list.filter(f); return l.length ? el("optgroup", { label: g }, l.map((s) => h("option", { value: s.id }, s.nom))) : null; }).filter(Boolean));
    if (cur) z.choix.value = cur;
  }
  // la piste réelle la plus solide de la recherche du 22 décembre 2026 : chiffres de synthèse seulement, aucune série de prix
  function realLead() {
    const P = [["Oui", "Gagne-t-elle vraiment ?", "+3,5 % par an au-dessus d'un placement sans risque, frais des fonds déduits. Preuve 4,2, il faut 2."],
      ["Non", "Mieux que la chance ?", "91,7 % de confiance après 199 essais, il faut 95 %."],
      ["Oui", "Mieux que la Bourse ?", "3,0 % par an à risque égal, preuve 3,3, il faut 2."],
      ["Oui", "Résiste-t-elle à des frais doublés ?", "Gain par unité de risque : 1,35 puis 0,76."],
      ["Oui", "Assez de recul ?", "Près de 15 ans, de janvier 2012 à octobre 2026."],
      ["Oui", "Encore vivante ?", "Depuis 2017 : +2,6 % par an, preuve 2,4. Mais rien gagné de 2017 à 2022."]];
    return panel("La meilleure piste réelle : les obligations catastrophe", { sub: "sept fonds européens, à parts égales, données du 22 décembre 2026", noteText: "Règle écrite avant de lire les rendements de ces fonds, calcul de l'indice refait par une seconde IA. Le résultat n'est pas à l'aveugle : on savait que ce marché avait bien rapporté. Les fonds disparus manquent. Ce n'est pas un conseil d'investissement." },
      h("p", { class: "lead" }, "Quatre contrôles sur cinq. Des assureurs paient pour se protéger des ouragans et des séismes. L'investisseur touche la prime, et perd une partie de sa mise si la catastrophe arrive."),
      h("ul", { class: "jportes" }, P.map(([a, b, c]) => h("li", {}, h("b", { class: a === "Oui" ? "up" : "down" }, a), h("span", {}, b), h("span", { class: "muted" }, c)))),
      h("p", { class: "jverif" }, "Le danger ne se voit pas dans la courbe : une catastrophe plus grave que celles de l'historique. Une perte unique de 30 points au pire moment ramènerait le gain à 1,4 % par an, sans preuve qu'il existe."),
      h("p", {}, "L'indice du marché, plus long (2002 à 2025), passe les cinq contrôles, mais il échoue de peu à deux vérifications ajoutées : la période récente et la correction des prix lissés. On ne peut pas l'acheter tel quel."),
      h("p", { class: "muted" }, "Écartés pendant la même recherche : l'arbitrage sur bitcoin et ether, qui passe les cinq contrôles mais ne gagne presque plus rien depuis 2022, et quatre primes d'actions mondiales, absorbées par les frais."));
  }
  const field = (l, ctl, note) => h("label", {}, h("span", {}, l), note ? h("small", {}, note) : null, ctl), pick = (o) => o.map(([v, t]) => h("option", { value: v }, t));
  async function live() {
    const [lg, ld] = await Promise.all([Paper.get("leagues"), Paper.get("strategy_ledger")]); if (!lg) return;
    const n = ld?.strategies?.length || 1, L = (lg.entries || []).filter((e) => e.division === "D2" || e.division === "D3").map(LeagueJudge.subject).filter(Boolean).map((s) => ({ ...s, essais: n }));
    S.list = [...FundStudies.demo, ...L]; options(); wanted();
  }
  function wanted() { const w = LeagueJudge.want; if (w && S.list.some((s) => s.id === w)) { LeagueJudge.want = null; choose(w); } }
  return {
    title: () => ["Le juge"], sub: "Mêmes formules que le moteur de recherche du Fonds Alpha : Sharpe déflaté de Bailey et López de Prado, statistique de Newey-West, régression sur l'indice. Rien ne quitte votre navigateur.",
    init(box) {
      const on = (e) => { e.addEventListener("input", show); return e; };
      z.choix = h("select", { onchange: (e) => { if (e.target.value === "libre") { S.exact = 1; z.essais.value = 0; show(); } else choose(e.target.value); } }); z.texte = on(h("textarea", { rows: 7, spellcheck: "false", placeholder: "2020-01-31 ; 1,8\n2020-02-29 ; -3,2" })); z.sorte = on(h("select", {}, pick([["pct", "des gains en %"], ["cap", "la valeur du capital"]])));
      z.pas = on(h("select", {}, pick([["12", "Mensuelle"], ["52", "Hebdomadaire"], ["252", "Quotidienne"]]))); z.sansrisque = on(h("input", { type: "number", step: "0.1", value: "2" })); z.deja = on(h("input", { type: "number", step: "0.1", min: "0", value: "1" })); z.depuis = on(h("input", { type: "date" }));
      const file = h("input", { type: "file", accept: ".csv,.txt", onchange: async (e) => { const f = e.target.files[0]; if (f) { z.texte.value = await f.text(); show(); } } });
      z.essais = h("input", { type: "range", min: 0, max: 100, value: 0, oninput: () => { S.exact = null; show(); } }); z.frais = on(h("input", { type: "range", min: 0, max: 8, step: 0.25, value: 0 }));
      z.oessais = h("output", {}); z.ofrais = h("output", {}); z.notessais = h("small", {});
      z.perso = h("div", { class: "stack", hidden: "" }, field("Vos chiffres", z.texte, "Une ligne par période : date ; valeur. La date peut manquer."), field("Ou un fichier CSV", file), field("Ces chiffres sont", z.sorte), field("Fréquence, si les dates manquent", z.pas), field("Placement sans risque, % par an", z.sansrisque, "À retirer des gains. Mettez 0 si c'est déjà fait."), field("Frais déjà comptés, % par an", z.deja), field("Juger à partir du", z.depuis, "Date où la règle a été fixée. Vide : tout."));
      z.alerte = h("div", { class: "jalerte", hidden: "" }, h("span", {}), h("button", { type: "button", class: "btn", onclick: () => { S.exact = trials() >= 200 ? 1 : 200; z.essais.value = cursor(S.exact); show(); } }));
      z.mot = h("div", { class: "jmot", role: "status" }); z.phrase = h("p", { class: "lead" }); z.regle = h("div", {}); z.courbe = h("div", {}); z.legende = h("p", { class: "muted" }); z.portes = h("ul", { class: "jportes" }); z.detail = h("div", {}, z.regle, z.courbe, z.legende, z.portes);
      const F = C.faux, B = (t, v, m) => h("div", {}, h("span", {}, t), h("i", { class: m ? "m" : "", style: `width:${v}%` }), h("b", {}, nb(v) + " %"));
      box.append(realLead(), h("section", { class: "panel" }, h("div", { class: "body juge" }, h("form", { class: "stack", onsubmit: (e) => e.preventDefault() }, field("Stratégie", z.choix), z.perso,
        h("label", {}, h("span", {}, "Idées essayées avant celle-ci", z.oessais), z.notessais, z.essais), h("label", {}, h("span", {}, "Frais oubliés à retirer", z.ofrais), h("small", {}, "En points par an, en plus de ceux déjà comptés."), z.frais)),
        h("div", {}, z.alerte, z.mot, z.phrase, z.detail))),
        panel("Peut-on faire confiance au juge ?", { sub: `${nb(C.tirages, 0)} stratégies fabriquées par situation, dont la vraie valeur est connue`, noteText: "Ces taux valent pour des gains mensuels indépendants, avec des chocs plus fréquents que la normale ; de vrais marchés peuvent faire pire. Le juge croit les chiffres qu'on lui donne : il ne détecte ni une donnée du futur, ni des sociétés disparues oubliées, ni un nombre d'essais minimisé." },
          h("p", { class: "lead" }, `Si on lui dit la vérité, il se trompe au plus ${nb(Math.max(...F.map((f) => f.juge)))} fois sur 100. Si on lui cache 100 essais, il se trompe ${nb(F[3].menti, 0)} fois sur 100.`),
          h("div", { class: "grid g2" }, h("div", { class: "jbars" }, h("h3", {}, "Sans aucun talent : déclarée bonne par erreur"), F.map((f) => [B(f.N === 1 ? "1 essai" : `${f.N} essais avoués`, f.juge), f.N > 1 ? B(`${f.N} essais cachés`, f.menti, 1) : null])),
            h("div", { class: "jbars" }, h("h3", {}, "Avec un vrai talent : reconnue"), C.vrai.flatMap((v) => [1, 2].map((k) => B(`Talent ${nb(v.sh)}, ${v.r[k].a} ans`, v.r[k].tient))), h("p", { class: "muted" }, `« Pas prouvé » ne veut pas dire « faux » : un vrai talent de 1 suivi dix ans n'est reconnu que ${nb(C.vrai[1].r[3].tient, 0)} fois sur 100 s'il a fallu 20 essais pour le trouver.`)))),
        panel("Les cinq contrôles", {}, h("ol", { class: "jregles" }, [["Le gain", "Il doit se détacher du hasard : statistique t d'au moins 2, la plus sévère entre la version simple et celle de Newey-West."], ["La chance", "Après avoir compté tous les essais, au moins 95 % de confiance."], ["Le marché", "Faire mieux que l'indice à risque égal, t d'au moins 2."], ["Les frais", "Avec des frais doublés, garder au moins la moitié du gain par unité de risque."], ["Le recul", "Au moins trois ans après la date où la règle a été fixée."]].map(([a, b]) => h("li", {}, h("b", {}, a), " ", b)))));
      options(); choose("hasard"); live(); new ResizeObserver(() => draw()).observe(box);
    },
    update() { wanted(); requestAnimationFrame(draw); },
  };
})();

App.views.fonds = (() => {
  const { nb, chip, bar } = LeagueJudge;
  const IDEAS = [["Suivre la contrainte, pas la courbe", "Le vendeur qui n'a pas le choix laisse la trace la plus parlante. Notre propre épreuve ne tranche pas encore.", "faible à moyenne"], ["Un gain affiché n'est pas un gain encaissé", "Le rebond des 1 500 plus grandes actions américaines : +0,62 % par semaine avant frais, −1,04 % après.", "moyenne"], ["Perdre lentement et perdre d'un coup sont deux problèmes", "Réduire quand la Bourse s'agite a protégé en 2008, et fait rater le rebond de 2020.", "faible à moyenne"], ["Les signaux marchent peut-être mieux par temps calme", "En Chine, l'élan gagne 1,27 % par mois en marché calme et perd 1,33 % en marché agité.", "faible, à tester"], ["L'étiquette ment souvent", "Notre « élan » américain était surtout la Bourse, avec des frais en plus.", "forte pour nos tests"], ["Une moyenne nulle ne prouve pas l'absence d'effet", "Passer sous un seuil n'est pas disparaître : il faut tester la baisse elle-même.", "moyenne"], ["Presque personne ne dit qui perd", "Sans perdant identifié, rien n'explique pourquoi un gain durerait.", "forte"], ["Le texte annonce parfois ce que son tableau ne montre pas", "Cinq cas rouverts à la source, du Chili à l'Italie.", "forte sur ces cas"]];
  return {
    title: () => ["Fonds Alpha"], sub: "Projet de recherche voisin, en argent fictif. Chaque idée est figée avant d'être testée ; seule la période qui suit la publication du papier compte. Courbes mensuelles, frais déduits, au-dessus d'un placement sans risque.",
    init(box) {
      const R = FundStudies.list.map((s) => ({ s, r: s })).sort((a, b) => (b.r?.force ?? -9) - (a.r?.force ?? -9)), ok = R.filter((x) => x.r?.verdict === "tient").length, v = R.filter((x) => x.s.conteste).length;
      box.append(panel("Onze idées publiées, après leur publication", { sub: "résumés arrêtés au 22 décembre 2026" },
        h("p", { class: "lead" }, ok ? `${ok} sur ${R.length} passe les cinq contrôles.` : `Aucune ne passe les cinq contrôles. La plus forte gagne ${nb(R[0].r.gain * 100)} % par an, ${R[0].r.verdict === "ecarter" ? "mais elle ne fait presque pas mieux que la Bourse à risque égal" : "sans que l'on puisse exclure la chance"}.`),
        h("p", { class: "jverif" }, `${v} résultats sur ${R.length} sont historiques : les dividendes de leurs fichiers de prix sont contestés. L'effet n'est pas mesuré. Ils seront recalculés une fois les données réparées, quel que soit le résultat.`),
        h("div", { class: "scroll nolimit" }, h("table", {}, h("thead", {}, h("tr", {}, ["Étude", "Avis", "Recul", "Par an", "De plus que la Bourse", "Preuve : perte ← → gain"].map((t, i) => h("th", { scope: "col", class: i > 1 && i < 5 ? "num" : null }, t)))),
          h("tbody", {}, R.map(({ s, r }) => h("tr", {}, h("td", { class: "wrap" }, h("b", {}, s.nom), s.conteste ? h("span", { class: "sub2 warn" }, "historique, données contestées") : null), h("td", {}, chip(r.verdict)), h("td", { class: "num" }, nb(r.annees, 0) + " ans"), h("td", { class: "num " + cls(r.gain) }, LeagueJudge.sgn(r.gain * 100)), h("td", { class: "num " + cls(r.alpha ?? 0) }, r.alpha == null ? "—" : LeagueJudge.sgn(r.alpha * 100)), h("td", {}, bar(r)))))))),
        panel("Ce que les papiers nous ont appris", { sub: "sept mécanismes, une soixantaine de sources en cinq langues" }, h("div", { class: "jidees" }, IDEAS.map(([a, b, c]) => h("div", {}, h("h3", {}, a), h("p", {}, b), h("small", { class: "muted" }, "Confiance : " + c))))));
    },
    update() {},
  };
})();
