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
  const VERDICT = { tient: ["Validée", "cyan"], confirmer: ["À confirmer", "violet"], indecis: ["Non concluante", "warn"], ecarter: ["Rejetée", "warn"], tot: ["Historique insuffisant", "neutral"], arret: ["Arrêtée", "neutral"] };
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
    if (!x.r) return `${x.bets} position${x.bets > 1 ? "s" : ""} indépendante${x.bets > 1 ? "s" : ""}, minimum 8 pour estimer`;
    const r = x.r; if (x.v === "ecarter") return "Perte statistiquement significative";
    return `z = ${nb(r.force)} (seuil déflaté ${nb(r.exige)}) ; historique de ${nb(x.jours, 0)} jour${x.jours >= 1.5 ? "s" : ""}, minimum 3 ans`;
  }
  const bar = (r) => { if (!r) return h("span", { class: "dim" }, "—"); const v = Math.max(-4, Math.min(4, r.force)); return h("span", { class: "jaxe", title: `statistique z du Sharpe : ${nb(r.force)}` }, h("i", { class: v < 0 ? "m" : "", style: `left:${v < 0 ? 50 + v * 12.5 : 50}%;width:${Math.abs(v) * 12.5}%` })); };

  // note au laboratoire contre résultat sur vrais prix (carnet permanent, 15 opérations au moins)
  function labReal(ledger) {
    const P = (ledger?.strategies || []).filter((s) => s.d2Stats?.trades >= 15 && s.d1Stats?.profitFactor > 0 && s.d2Stats.profitFactor > 0).map((s) => ({ n: nameOfStrategy(s), a: s.d1Stats.profitFactor, b: s.d2Stats.profitFactor, k: s.d2Stats.trades }));
    if (P.length < 5) return null;
    const med = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    return { P, lab: med(P.map((p) => p.a)), real: med(P.map((p) => p.b)), win: P.filter((p) => p.b > 1).length };
  }
  function scatter(L) {
    const w = innerWidth < 760 ? 420 : 900, H = 300, x = (v) => 40 + (Math.log(Math.max(1, Math.min(6, v))) / Math.log(6)) * (w - 70), y = (v) => 12 + ((2.4 - Math.min(2.4, v)) / 2.4) * (H - 56), S = Ch.el, t = (a, s, c) => S("text", a, s);
    return h("div", { class: "scroll" }, S("svg", { viewBox: `0 0 ${w} ${H}`, class: "jsvg", role: "img", "aria-label": "Profit factor en laboratoire et sur prix observés" },
      [0, 1, 2].map((v) => [S("line", { x1: 40, x2: w - 20, y1: y(v), y2: y(v), stroke: v === 1 ? "var(--fg)" : "var(--line-hi)" }), t({ x: 14, y: y(v) + 5 }, v)]),
      [1, 1.5, 2, 3, 5].map((v) => t({ x: x(v), y: H - 24, "text-anchor": "middle" }, nb(v, v % 1 ? 1 : 0))), t({ x: 40, y: H - 4 }, "profit factor en laboratoire →"),
      t({ x: w - 20, y: y(1) - 8, "text-anchor": "end", class: "fort" }, "gain sur prix observés"), t({ x: w - 20, y: y(1) + 20, "text-anchor": "end", class: "fort" }, "perte"),
      L.P.map((p) => S("circle", { cx: x(p.a), cy: y(p.b), r: 3 + Math.sqrt(p.k) / 1.6, fill: p.b > 1 ? "var(--mint)" : "var(--rose)", opacity: 0.75 }, S("title", {}, `${p.n} : PF ${nb(p.a, 2)} en laboratoire, ${nb(p.b, 2)} sur prix observés, ${p.k} opérations`)))));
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
    const sel = (k, l, o) => labelled(l, choice(o, { value: F[k], label: l, onchange: (v) => { F[k] = v; fill(); } }));
    const L = labReal(ledger), ready = live.filter((r) => r.v === "tient" || r.v === "confirmer").length;
    fill();
    const old = document.activeElement, typing = old && box.contains(old) && old.type === "search" ? old.selectionStart : null;
    box.replaceChildren(panel("Validation par stratégie", { sub: "significativité, tests multiples, coûts et longueur d'historique, sur les opérations simulées aux prix observés",
      noteText: `Les opérations ouvertes au même instant sont agrégées en une seule position. Les ${R.essais} stratégies du registre comptent toutes comme des essais dans le Sharpe déflaté (Bailey et López de Prado). Ce statut est informatif : il ne modifie pas la sélection. Les stratégies arrêtées gardent leur résumé, leurs opérations ne sont plus publiées. La comparaison avec le marché n'est pas mesurée ici.` },
      h("p", { class: "lead" }, live.length ? `${live.length} stratégies en simulation : ${ready ? `${ready} favorable${ready > 1 ? "s" : ""}` : "aucune validée"}${n("ecarter") ? `, ${n("ecarter")} rejetée${n("ecarter") > 1 ? "s" : ""}` : ""}${n("tot") ? `, ${n("tot")} à l'historique insuffisant` : ""}. Sélectionnez une stratégie pour ouvrir son analyse.` : "Aucune stratégie en simulation."),
      h("div", { class: "filters" }, sel("v", "Statut", [["", "Tous"], ...Object.entries(VERDICT).filter(([k]) => n(k)).map(([k, t]) => [k, `${t[0]} (${n(k)})`])]), sel("fam", "Famille", [["", "Toutes"], ...Object.entries(FAMILY_LBL).filter(([k]) => R.rows.some((r) => r.fam === k))]),
        h("label", {}, "Nom", h("input", { type: "search", value: F.q, oninput: (e) => { F.q = e.target.value; fill(); } })), count),
      h("div", { class: "scroll nolimit" }, h("table", {}, h("thead", {}, h("tr", {}, ["Stratégie", "Statut", "Opérations", "Rendement net", "Statistique z (−4 à +4)", "Commentaire"].map((t, i) => h("th", { scope: "col", class: i === 2 || i === 3 ? "num" : null }, t)))), body))),
      L ? panel("Laboratoire et prix observés : pouvoir prédictif", { sub: `${L.P.length} stratégies avec au moins 15 opérations simulées aux prix observés` },
        h("p", { class: "lead" }, `Le profit factor médian passe de ${nb(L.lab, 2)} en laboratoire à ${nb(L.real, 2)} sur prix observés. ${L.win} stratégie${L.win > 1 ? "s" : ""} sur ${L.P.length} reste${L.win > 1 ? "nt" : ""} au-dessus de 1.`), scatter(L),
        h("p", { class: "muted" }, "Les prix du laboratoire sont synthétiques et contiennent certains des signaux recherchés, ce qui biaise les résultats à la hausse. La période observée ne couvre que quelques semaines.")) : "");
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
    { id: "hasard", nom: "Exemple : biais de sélection (200 essais)", x: C.exemples.chance, essais: 1, vrais: 200, connus: 0.01, demo: true },
    { id: "talent", nom: "Exemple : signal réel (un seul essai)", x: C.exemples.vrai, essais: 1, connus: 0.01, demo: true }].map((s) => ({ ...s, r: D.bourse.slice(-s.x.length) }));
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
    if (g.some((p) => !isFinite(p[1]) || p[1] < -1)) return { erreur: "Rendement impossible (perte supérieure à 100 % ou capital nul). Vérifiez le format choisi." };
    if (dated && z.depuis.value) g = g.filter((p) => p[0] >= z.depuis.value);
    const rf = (+z.sansrisque.value || 0) / 100, s = { nom: "Série importée", essais: 1, connus: Math.max(0, +z.deja.value || 0) / 100, rates: bad };
    if (dated) {
      const M = new Map(); for (const [d, v] of g) { const k = d.slice(0, 7); M.set(k, (M.get(k) ?? 1) * (1 + v)); }
      const K = [...M.keys()]; if (K.length < 8) return { erreur: "Il faut au moins 8 mois de chiffres." };
      if (idx(K[0], K.at(-1)) + 1 !== K.length) return { erreur: `Il manque des mois entre ${an(K[0])} et ${an(K.at(-1))}. Ajoutez-les, avec 0 en l'absence de rendement.` };
      s.x = K.map((k) => M.get(k) - 1 - rf / 12); s.d = K[0];
    } else { s.an = +z.pas.value; s.x = g.map((p) => p[1] - rf / s.an); if (s.x.length < 8) return { erreur: P.length ? "Il faut au moins 8 lignes." : "Collez une série de rendements ou choisissez un fichier." }; }
    return Juge.ecart(s.x) < 1e-9 ? { erreur: "Tous les rendements sont identiques : la volatilité est nulle." } : s;
  }
  function sentence(s, R) {
    const v = R.verdict, g = nb(Math.abs(R.gain * 100));
    if (s.live) { const t = s.x.reduce((a, b) => a + b, 0) * 100; return `Rendement net de ${LeagueJudge.sgn(t)} du capital sur opérations closes, en ${nb(s.annees * 365, 0)} jours. ` + (v === "tot" ? "L'historique est trop court pour conclure." : v === "ecarter" ? "La perte est statistiquement significative." : ""); }
    if (v === "tient" && R.recent?.eteinte) return `Les cinq contrôles sont satisfaits, mais la performance récente s'érode : sur les ${nb(R.recent.annees, 0)} dernières années, le rendement excédentaire (${nb(R.recent.gain * 100)} % par an) n'est plus significatif.`;
    if (v === "tient") return `Les cinq contrôles sont satisfaits : rendement excédentaire de ${g} % par an, significatif après correction du nombre d'essais déclaré.`;
    if (v === "confirmer") return "Aucun contrôle en échec, mais certains ne sont pas mesurés.";
    if (v === "tot") return "Moins d'un an d'historique : aucune conclusion possible.";
    if (v === "ecarter") return R.gain <= 0 ? `Rendement excédentaire net négatif ou nul (${nb(R.gain * 100)} % par an).` : `Rendement excédentaire de ${g} % par an, expliqué pour l'essentiel par l'exposition au marché : alpha proche de zéro.`;
    return `Rendement excédentaire de ${g} % par an, non significatif après correction des tests multiples.` + (R.attendre > 1 && R.attendre < 200 ? ` À Sharpe constant, il faudrait environ ${nb(R.attendre, 0)} années supplémentaires pour conclure.` : "");
  }
  function show() {
    const free = z.choix.value === "libre"; z.perso.hidden = !free; const n = trials(), f = +z.frais.value / 100;
    const s = (S.cur = free ? read() : S.list.find((q) => q.id === z.choix.value) || S.list[0]); z.oessais.textContent = nb(n, 0); z.ofrais.textContent = nb(f * 100, 2) + " pt";
    z.notessais.textContent = free ? "Inclure toutes les variantes testées, même abandonnées." : s.id === "hasard" ? "Nombre déclaré par l'auteur : 1." : s.id === "talent" ? "Un seul essai effectué." : s.live ? `Registre : ${s.essais} stratégies testées.` : "";
    z.alerte.hidden = !s.vrais; if (s.vrais) { const said = n >= s.vrais; z.alerte.firstChild.textContent = said ? "Avec les 200 essais pris en compte, le résultat n'est plus significatif. La courbe de performance est inchangée." : "Biais de sélection : cette série est la meilleure de 200 séries aléatoires, mais un seul essai est déclaré."; z.alerte.lastChild.textContent = said ? "Revenir à 1 essai" : "Intégrer les 200 essais"; }
    
    const R = (S.R = s.erreur ? null : judge(s, n, f)); z.detail.hidden = !R;
    if (!R) { z.mot.textContent = "En attente"; z.mot.className = "jmot"; z.phrase.textContent = s.erreur || `Trop peu de positions indépendantes (${s.x.length}) pour estimer.`; return; }
    z.mot.textContent = VERDICT[R.verdict][0]; z.mot.className = "jmot " + VERDICT[R.verdict][1];
    z.phrase.textContent = sentence(s, R) + (s.rates ? ` ${s.rates} ligne(s) illisible(s) ignorée(s).` : "");
    const T = { gain: ["Rendement excédentaire", `t-stat ${nb(R.t)} (seuil 2,0)`], chance: ["Sharpe déflaté", `Probabilité de ${nb(Math.min(99.9, R.deflate * 100))} % pour ${nb(n, 0)} essai${n > 1 ? "s" : ""} (seuil 95 %)`],
      marche: ["Alpha contre l'indice", R.alpha == null ? "Aucun indice de référence" : `${nb(R.alpha * 100)} % par an, bêta ${nb(R.beta, 2)}, t-stat ${nb(R.tAlpha)} (seuil 2,0)`],
      frais: ["Sensibilité aux coûts", s.connus || f ? `Sharpe ${nb(R.sharpe, 2)}, puis ${nb(R.sharpeStress, 2)} avec des coûts doublés` : "Coûts non renseignés"], recul: ["Longueur d'historique", R.annees < 1 ? `${nb(R.annees * 365, 0)} jours (minimum 3 ans)` : `${nb(R.annees)} ans (minimum 3 ans)`] };
    z.portes.replaceChildren(...R.portes.map((p) => h("li", {}, h("b", { class: p.ok == null ? "muted" : p.ok ? "cyan" : "warn" }, p.ok == null ? "Non mesuré" : p.ok ? "Validé" : "Échec"), h("span", {}, T[p.id][0]), h("span", { class: "muted" }, T[p.id][1]))));
    draw();
  }
  function draw() {
    const R = S.R, s = S.cur; if (!R || !z.regle.clientWidth) return;
    { const w = z.regle.clientWidth, lo = Math.min(-3, R.force - 2.2), hi = Math.max(6, R.force + 2.2, R.exige + 0.6), X = (v) => ((v - lo) / (hi - lo)) * w, col = R.force >= R.exige ? "var(--mint)" : R.force < 0 ? "var(--rose)" : "var(--amber)", cx = X(R.force), ex = X(R.exige), anc = (x) => (x < 90 ? "start" : x > w - 90 ? "end" : "middle"), n = trials();
      z.regle.replaceChildren(el("svg", { width: w, height: 104, class: "jsvg", role: "img", "aria-label": "Statistique z du Sharpe et seuil déflaté" }, el("rect", { x: 0, y: 40, width: ex, height: 26, fill: "var(--line)" }), el("line", { x1: ex, x2: ex, y1: 30, y2: 76, stroke: "var(--fg)", "stroke-width": 2 }),
        el("text", { x: ex, y: 94, "text-anchor": anc(ex), class: "fort" }, `seuil déflaté à 95 %, ${nb(n, 0)} essai${n > 1 ? "s" : ""}`), ex > 330 && X(R.force - 1.645) > 140 ? el("text", { x: 8, y: 58 }, "non significatif") : null,
        el("line", { x1: X(R.force - 1.645), x2: X(R.force + 1.645), y1: 53, y2: 53, stroke: col, "stroke-width": 5 }), el("circle", { cx, cy: 53, r: 10, fill: col }), el("text", { x: cx, y: 24, "text-anchor": anc(cx), class: "fort" }, `z = ${nb(R.force)}`))); }
    { const w = z.courbe.clientWidth, H = 190, cum = (a) => a.reduce((c, v) => (c.push(c.at(-1) * (1 + v)), c), [1]), f = +z.frais.value / 100 / (s.annees ? s.x.length / s.annees : s.an || 12), c = cum(s.x.map((v) => v - f)), m = s.r && cum(s.r), T = [...c, ...(m || [])], lo = Math.log(Math.max(0.01, Math.min(...T))), hi = Math.log(Math.max(...T)), et = hi - lo || 1;
      const Y = (v) => 12 + ((hi - Math.log(Math.max(0.01, v))) / et) * (H - 38), P = (a) => a.map((v, i) => (i ? "L" : "M") + ((i / (a.length - 1)) * (w - 58)).toFixed(1) + " " + Y(v).toFixed(1)).join("");
      let yc = Y(c.at(-1)) + 4, ym = m && Y(m.at(-1)) + 4; if (m && Math.abs(yc - ym) < 17) { const k = yc <= ym ? -1 : 1, mid = (yc + ym) / 2; yc = mid + k * 8.5; ym = mid - k * 8.5; }
      z.courbe.replaceChildren(el("svg", { width: w, height: H, class: "jsvg", role: "img", "aria-label": "Performance cumulée, base 1" }, el("line", { x1: 0, x2: w - 58, y1: Y(1), y2: Y(1), stroke: "var(--line-hi)" }), m ? [el("path", { d: P(m), fill: "none", stroke: "var(--muted)", "stroke-width": 1.5, "stroke-dasharray": "5 4" }), el("text", { x: w - 52, y: ym }, nb(m.at(-1), 2))] : null,
        el("path", { d: P(c), fill: "none", stroke: "var(--fg)", "stroke-width": 2.2 }), el("text", { class: "fort", x: w - 52, y: yc }, nb(c.at(-1), 2)), s.d ? [el("text", { x: 0, y: H - 2 }, an(s.d)), el("text", { x: w - 58, y: H - 2, "text-anchor": "end" }, an(plus(s.d, s.x.length - 1)))] : null));
      z.legende.textContent = s.live ? `Performance cumulée nette de coûts, base 1 (${s.ops} opérations, ${s.x.length} positions indépendantes).` : "Performance cumulée en excès du taux sans risque, base 1, échelle logarithmique." + (m ? " En pointillé : indice de marché synthétique." : ""); }
  }
  function choose(id) { z.choix.value = id; const s = S.list.find((q) => q.id === id); S.exact = s ? s.essais : 1; z.essais.value = cursor(S.exact); z.frais.value = 0; show(); }
  function options() {
    const G = [["Démonstration (données synthétiques)", (s) => s.demo], ["Stratégies en simulation", (s) => s.live]], cur = z.choix.value;
    z.choix.setItems([...G.flatMap(([g, f]) => { const l = S.list.filter(f); return l.length ? [[null, g], ...l.map((s) => [s.id, s.nom])] : []; }), [null, "Vos données"], ["libre", "Importer une série…"]]);
    if (cur) z.choix.value = cur;
  }
  // la piste réelle la plus solide de la recherche du 22 décembre 2026 : chiffres de synthèse seulement, aucune série de prix
  function realLead() {
    const P = [["Validé", "Rendement excédentaire", "+3,5 % par an, net des frais des fonds ; t-stat 4,2 (seuil 2,0)"],
      ["Échec", "Sharpe déflaté", "Probabilité de 91,7 % pour 199 essais (seuil 95 %)"],
      ["Validé", "Alpha contre l'indice", "3,0 % par an, t-stat 3,3 (seuil 2,0)"],
      ["Validé", "Sensibilité aux coûts", "Sharpe 1,35, puis 0,76 avec des coûts doublés"],
      ["Validé", "Longueur d'historique", "Près de 15 ans, de janvier 2012 à octobre 2026"],
      ["Validé", "Stabilité récente", "Depuis 2017 : +2,6 % par an, t-stat 2,4 ; performance nulle de 2017 à 2022"]];
    return panel("Étude de cas : obligations catastrophe (cat bonds)", { sub: "sept fonds européens équipondérés, données au 22 décembre 2026", noteText: "Règle écrite avant de lire les rendements de ces fonds, calcul de l'indice reproduit de façon indépendante par un second modèle d'IA. L'étude n'est pas en aveugle : la bonne performance passée de ce marché était connue. Biais de survie : les fonds disparus ne sont pas inclus. Ce n'est pas un conseil d'investissement." },
      h("p", { class: "lead" }, "Quatre contrôles sur cinq satisfaits : la stratégie n'est pas validée. La prime rémunère le transfert du risque de catastrophe naturelle des assureurs vers les investisseurs, qui supportent la perte en capital si l'événement survient."),
      h("ul", { class: "jportes" }, P.map(([a, b, c]) => h("li", {}, h("b", { class: a === "Validé" ? "cyan" : "warn" }, a), h("span", {}, b), h("span", { class: "muted" }, c)))),
      h("p", { class: "jverif" }, "Risque de queue sous-représenté dans l'historique. Une perte unique de 30 points au pire moment ramènerait le rendement excédentaire à 1,4 % par an, non significatif."),
      h("p", {}, "L'indice du marché, plus long (2002 à 2025), satisfait les cinq contrôles, mais échoue de peu à deux tests complémentaires : la période récente et la correction du lissage des prix. Il n'est pas investissable directement."),
      h("p", { class: "muted" }, "Rejetés lors de la même étude : l'arbitrage de base sur bitcoin et ether, qui satisfait les cinq contrôles mais dont le rendement est presque nul depuis 2022, et quatre primes de risque actions mondiales, absorbées par les coûts."));
  }
  const field = (l, ctl, note) => h(ctl.classList.contains("choice") ? "div" : "label", { class: "fld" }, h("span", {}, l), note ? h("small", {}, note) : null, ctl);
  async function live() {
    const [lg, ld] = await Promise.all([Paper.get("leagues"), Paper.get("strategy_ledger")]); if (!lg) return;
    const n = ld?.strategies?.length || 1, L = (lg.entries || []).filter((e) => e.division === "D2" || e.division === "D3").map(LeagueJudge.subject).filter(Boolean).map((s) => ({ ...s, essais: n }));
    S.list = [...FundStudies.demo, ...L]; options(); wanted();
  }
  function wanted() { const w = LeagueJudge.want; if (w && S.list.some((s) => s.id === w)) { LeagueJudge.want = null; choose(w); } }
  return {
    title: () => ["Validation statistique"], sub: "Sharpe déflaté (Bailey et López de Prado), t-stat de Newey-West, régression sur l'indice : mêmes formules que le moteur de recherche du Fonds Alpha. Les séries importées restent dans le navigateur.",
    init(box) {
      const on = (e) => { e.addEventListener("input", show); return e; };
      z.choix = choice([], { list: true, label: "Stratégie", onchange: (v) => { if (v === "libre") { S.exact = 1; z.essais.value = 0; show(); } else choose(v); } }); z.texte = on(h("textarea", { rows: 7, spellcheck: "false", placeholder: "2020-01-31 ; 1,8\n2020-02-29 ; -3,2" })); z.sorte = on(choice([["pct", "Rendements en %"], ["cap", "Valeur liquidative"]], { label: "Format" }));
      z.pas = on(choice([["12", "Mensuelle"], ["52", "Hebdomadaire"], ["252", "Quotidienne"]], { label: "Fréquence" })); z.sansrisque = on(h("input", { type: "number", step: "0.1", value: "2" })); z.deja = on(h("input", { type: "number", step: "0.1", min: "0", value: "1" })); z.depuis = on(h("input", { type: "date" }));
      const file = h("input", { type: "file", accept: ".csv,.txt", onchange: async (e) => { const f = e.target.files[0]; if (f) { z.texte.value = await f.text(); show(); } } });
      z.essais = h("input", { type: "range", min: 0, max: 100, value: 0, oninput: () => { S.exact = null; show(); } }); z.frais = on(h("input", { type: "range", min: 0, max: 8, step: 0.25, value: 0 }));
      z.oessais = h("output", {}); z.ofrais = h("output", {}); z.notessais = h("small", {});
      z.perso = h("div", { class: "stack", hidden: "" }, field("Série", z.texte, "Une ligne par période : date ; valeur. La date peut manquer."), field("Ou un fichier CSV", file), field("Format", z.sorte), field("Fréquence, si les dates manquent", z.pas), field("Taux sans risque, % par an", z.sansrisque, "0 si les rendements sont déjà en excès."), field("Coûts déjà déduits, % par an", z.deja), field("Début hors échantillon", z.depuis, "Date à laquelle la règle a été figée. Vide : série entière."));
      z.alerte = h("div", { class: "jalerte", hidden: "" }, h("span", {}), h("button", { type: "button", class: "btn", onclick: () => { S.exact = trials() >= 200 ? 1 : 200; z.essais.value = cursor(S.exact); show(); } }));
      z.mot = h("div", { class: "jmot", role: "status" }); z.phrase = h("p", { class: "lead" }); z.regle = h("div", {}); z.courbe = h("div", {}); z.legende = h("p", { class: "muted" }); z.portes = h("ul", { class: "jportes" }); z.detail = h("div", {}, z.regle, z.courbe, z.legende, z.portes);
      const F = C.faux, B = (t, v, m) => h("div", {}, h("span", {}, t), h("i", { class: m ? "m" : "", style: `width:${v}%` }), h("b", {}, nb(v) + " %"));
      box.append(realLead(), h("section", { class: "panel" }, h("div", { class: "body juge" }, h("form", { class: "stack", onsubmit: (e) => e.preventDefault() }, field("Stratégie", z.choix), z.perso,
        h("label", {}, h("span", {}, "Nombre d'essais", z.oessais), z.notessais, z.essais), h("label", {}, h("span", {}, "Coûts supplémentaires", z.ofrais), h("small", {}, "En points de pourcentage par an, au-delà des coûts déjà déduits."), z.frais)),
        h("div", {}, z.alerte, z.mot, z.phrase, z.detail))),
        panel("Calibration du test", { sub: `${nb(C.tirages, 0)} séries simulées par scénario, Sharpe réel connu`, noteText: "Taux établis pour des rendements mensuels indépendants à queues épaisses ; ils peuvent être plus défavorables sur données de marché. Le test ne détecte ni le biais d'anticipation, ni le biais de survie, ni un nombre d'essais sous-déclaré." },
          h("p", { class: "lead" }, `Taux de faux positifs : ${nb(Math.max(...F.map((f) => f.juge)))} % au plus lorsque le nombre d'essais est déclaré, ${nb(F[3].menti, 0)} % lorsque 100 essais sont déclarés comme un seul.`),
          h("div", { class: "grid g2" }, h("div", { class: "jbars" }, h("h3", {}, "Faux positifs (Sharpe réel nul)"), F.map((f) => [B(f.N === 1 ? "1 essai" : `${f.N} essais déclarés`, f.juge), f.N > 1 ? B(`${f.N} essais non déclarés`, f.menti, 1) : null])),
            h("div", { class: "jbars" }, h("h3", {}, "Puissance (Sharpe réel positif, 1 essai)"), C.vrai.flatMap((v) => [1, 2].map((k) => B(`Sharpe ${nb(v.sh)}, ${v.r[k].a} ans`, v.r[k].tient))), h("p", { class: "muted" }, `« Non concluante » ne signifie pas « sans valeur » : un Sharpe réel de 1 sur dix ans n'est détecté que dans ${nb(C.vrai[1].r[3].tient, 0)} % des cas après 20 essais.`)))),
        panel("Les cinq contrôles", {}, h("ol", { class: "jregles" }, [["Rendement excédentaire.", "t-stat d'au moins 2, en retenant la plus faible entre l'estimation simple et celle de Newey-West."], ["Tests multiples.", "Probabilité du Sharpe déflaté d'au moins 95 %, tous essais inclus."], ["Alpha.", "Alpha positif après régression sur l'indice, t-stat d'au moins 2."], ["Coûts.", "Avec des coûts doublés, conserver au moins la moitié du ratio de Sharpe."], ["Historique.", "Au moins trois ans après la date à laquelle la règle a été figée."]].map(([a, b]) => h("li", {}, h("b", {}, a), " ", b)))));
      options(); choose("hasard"); live(); new ResizeObserver(() => draw()).observe(box);
    },
    update() { wanted(); requestAnimationFrame(draw); },
  };
})();

App.views.fonds = (() => {
  const { nb, chip, bar, VERDICT } = LeagueJudge;
  const IDEAS = [["Les flux contraints sont le signal le plus crédible", "Les ventes forcées fournissent la justification économique la plus solide. Notre propre test n'est pas concluant à ce stade.", "faible à moyenne"], ["Les coûts absorbent une large part des anomalies", "Le retournement des 1 500 plus grandes actions américaines : +0,62 % par semaine avant frais, −1,04 % après.", "moyenne"], ["Le ciblage de volatilité ne protège pas de tous les chocs", "Réduire l'exposition quand la volatilité monte a protégé en 2008, mais a fait manquer le rebond de 2020.", "faible à moyenne"], ["Le momentum dépend du régime de volatilité", "En Chine, il rapporte 1,27 % par mois en régime calme et perd 1,33 % en régime agité.", "faible, à tester"], ["Une prime de style peut masquer une exposition au marché", "Notre stratégie de momentum américaine était surtout une exposition au marché, coûts en plus.", "forte pour nos tests"], ["Non significatif ne veut pas dire nul", "Pour conclure à la disparition d'une anomalie, il faut tester la baisse elle-même.", "moyenne"], ["La contrepartie est rarement identifiée", "Sans contrepartie identifiée, la persistance d'une prime reste inexpliquée.", "forte"], ["Le texte et les tableaux divergent parfois", "Cinq articles vérifiés à la source, du Chili à l'Italie.", "forte sur ces cas"]];
  return {
    title: () => ["Fonds Alpha"], sub: "Projet de recherche associé, capital fictif. Chaque règle est figée avant le test ; seule la période postérieure à la publication de l'article est retenue. Rendements mensuels nets de coûts, en excès du taux sans risque.",
    init(box) {
      const R = FundStudies.list.map((s) => ({ s, r: s })).sort((a, b) => Number(!!a.s.conteste) - Number(!!b.s.conteste) || (b.r?.force ?? -9) - (a.r?.force ?? -9)), ok = R.filter((x) => x.r?.verdict === "tient").length, v = R.filter((x) => x.s.conteste).length;
      box.append(panel("Performance après publication de onze stratégies", { sub: "résultats au 22 décembre 2026, nets de coûts, en excès du taux sans risque" },
        h("p", { class: "lead" }, ok ? `Contrôles réussis avant revue des données : ${ok} sur ${R.length}.` : "Aucune stratégie ne satisfait les cinq contrôles. Les résultats suspendus sont exclus de toute décision."),
        h("p", { class: "jverif review-alert", id: "fonds-warning" }, `${v} résultats sur ${R.length} sont suspendus : des anomalies ont été relevées dans les dividendes des séries de prix. L'effet n'est pas mesuré. Ils seront recalculés après correction des données, quel que soit le résultat. Les chiffres historiques grisés et les anciens verdicts ne sont pas utilisables pour décider.`),
        h("div", { class: "scroll nolimit" }, h("table", {}, h("thead", {}, h("tr", {}, ["Stratégie", "Statut", "Historique", "Rendement excédentaire", "Alpha annualisé", "Statistique z (−4 à +4)"].map((t, i) => h("th", { scope: "col", class: i > 1 && i < 5 ? "num" : null }, t)))),
          h("tbody", {}, R.map(({ s, r }) => h("tr", { class: s.conteste ? "fund-suspended" : null, "aria-describedby": s.conteste ? "fonds-warning" : null },
            h("td", { class: "wrap" }, h("b", {}, s.nom)),
            h("td", {}, s.conteste ? h("div", {}, h("span", { class: "chip warn" }, "Suspendu"), h("small", { class: "sub2 muted" }, "Ancien : " + VERDICT[r.verdict][0])) : chip(r.verdict)),
            h("td", { class: "num" }, nb(r.annees, 0) + " ans"),
            h("td", { class: "num " + (s.conteste ? "historical" : cls(r.gain)) }, LeagueJudge.sgn(r.gain * 100)),
            h("td", { class: "num " + (s.conteste ? "historical" : cls(r.alpha ?? 0)) }, r.alpha == null ? "—" : LeagueJudge.sgn(r.alpha * 100)),
            h("td", { class: s.conteste ? "historical" : null }, bar(r)))))))),
        panel("Enseignements de la revue de littérature", { sub: "sept mécanismes, une soixantaine de sources en cinq langues" }, h("div", { class: "jidees" }, IDEAS.map(([a, b, c]) => h("div", {}, h("h3", {}, a), h("p", {}, b), h("small", { class: "muted" }, "Confiance : " + c))))));
    },
    update() {},
  };
})();
