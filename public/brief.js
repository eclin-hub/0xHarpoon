"use strict";
/* « En bref » : ce que dit la page en deux ou trois phrases, calculées sur les données du moment. Aucune donnée : aucun bloc. */
const Brief = (() => {
  const boxes = {}, H = 3600e3, P = {};
  const FILES = { cockpit: ["leagues", "strategy_ledger"], ligues: ["leagues", "strategy_ledger"], shadowopt: ["shadow_opt"], zephyr: ["zephyr"], alloc: ["leagues"] };
  const dir = (g) => (g > 0.25 ? "à la hausse" : g < -0.25 ? "à la baisse" : "partagées"), frn = (v, d = 0) => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }).replace("-", "−");
  const pl = (n, a, b = a + "s") => `${frn(n)} ${n > 1 ? b : a}`;
  const names = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " et " + a.at(-1) : a[0] || "");
  const strongest = (S, s) => (S.sentiment || []).filter((x) => x.score * s >= 0.25).sort((a, b) => (b.score - a.score) * s).slice(0, 3).map((x) => x.name);
  const nextEvent = (S) => (S.x?.calendar?.events || []).filter((e) => e.t > Date.now() && e.impact === "High").sort((a, b) => a.t - b.t)[0];
  const when = (t) => { const d = (t - Date.now()) / H; return d < 1 ? `dans ${Math.round(d * 60)} min` : d < 36 ? `dans ${Math.round(d)} h` : `dans ${Math.round(d / 24)} jours`; };
  function whales(S) { if (S.gIndex == null) return null; const up = strongest(S, 1), dn = strongest(S, -1); return `Positionnement net ${Math.abs(S.gIndex) <= 0.25 ? "neutre" : S.gIndex > 0 ? "acheteur" : "vendeur"} (${spct(S.gIndex)}).${up.length ? ` Acheteur : ${names(up)}.` : ""}${dn.length ? ` Vendeur : ${names(dn)}.` : ""}`; }
  function leagues() {
    if (!P.leagues) return null; const R = LeagueJudge.rows(P.leagues, P.strategy_ledger), L = R.rows.filter((r) => r.v !== "arret"), n = (v) => L.filter((r) => r.v === v).length;
    return `${pl(R.essais, "stratégie testée", "stratégies testées")}, ${L.length} en simulation sur prix observés. ${n("tient") ? pl(n("tient"), "validée") : "Aucune n'est validée statistiquement"}${n("confirmer") ? `, ${n("confirmer")} à confirmer` : ""}${n("ecarter") ? `, ${pl(n("ecarter"), "rejetée")}` : ""}.`;
  }
  function weather() { const Z = P.zephyr; if (!Z) return null; const one = Z.league?.[0], can = (Z.signals || []).filter((s) => s.micro?.usd > 0).length; return `${pl((Z.signals || []).length, "écart")} de valorisation avec les prévisions, dont ${can} exécutable${can > 1 ? "s" : ""} compte tenu de la liquidité.${one?.micro ? ` Compte simulé de 1 000 $ : ${spct(one.micro.totalReturn, 1)}, ${pl(one.micro.trades, "position clôturée", "positions clôturées")}.` : ""}`; }
  function macro(S) { const m = S.x?.macro, g = m?.regime?.score; if (g == null) return null; return `Régime macro ${g > 0.15 ? "risk-on" : g < -0.15 ? "risk-off" : "neutre"} (score ${spct(g)}).`; }
  const event = (S) => {
    const calendar = S.x?.calendar;
    if (!Array.isArray(calendar?.events) || !Number.isFinite(calendar?.at) || S.errors?.["x.calendar"] || Date.now() - calendar.at > 6 * H)
      return "Calendrier indisponible ou ancien : aucune conclusion sur les prochaines publications.";
    const e = nextEvent(S);
    return e ? `${e.title} (${e.cur}), ${when(e.t)}.` : "Aucune publication majeure restante dans le calendrier collecté.";
  };
  const TEXT = {
    cockpit: (S) => [["Stratégies", leagues(), "ligues"], ["Positionnement", whales(S), "sent"], ["Régime macro", macro(S), "macro"], ["Prochaine publication", event(S), "cal"]],
    sent: (S) => [whales(S), "Échelle de −100 % (vendeur) à +100 % (acheteur). Le positionnement de ces comptes ne constitue pas une prévision."],
    dirs: (S) => { const u = strongest(S, 1).length, d = strongest(S, -1).length; return u + d ? ["Chaque signal agrégé est présenté avec les facteurs contraires. En cas de signaux contradictoires, aucune conclusion n'est retenue."] : null; },
    ligues: () => [leagues(), "Capital fictif. À ce stade, la performance en laboratoire ne prédit pas la performance sur prix observés."],
    zephyr: () => [weather(), P.zephyr?.league?.[0]?.micro?.trades < 30 ? "Moins de 30 positions clôturées : échantillon insuffisant pour conclure." : null],
    shadowopt: () => { const L = P.shadow_opt?.pairs || [], T = L.filter((p) => p.source !== "témoin" && p.paired && p.paired.dReturn), up = T.filter((p) => p.paired.dReturn > 0).length; if (!L.length) return null; return [`${pl(L.length, "paire")} au total. Dans la plupart des cas, aucun paramétrage alternatif n'a satisfait le protocole : les deux versions sont identiques et servent de témoin.`, T.length ? `Lorsque les paramètres ont changé, la version modifiée a surperformé ${up} fois sur ${T.length}.` : null]; },
    macro: (S) => [macro(S), (() => { const c = (S.x?.cot?.markets || []).filter((m) => m.pctl != null && (m.pctl >= 0.9 || m.pctl <= 0.1)); return c.length ? `Positionnement CFTC extrême (centile inférieur à 10 ou supérieur à 90) sur ${pl(c.length, "marché")}.` : null; })()],
    xasset: (S) => { const M = (S.x?.candles?.coins || []).map((c) => (S.hl?.markets || []).find((m) => m.coin === c)).filter(Boolean); if (!M.length) return null; const s = [...M].sort((a, b) => b.chg - a.chg), up = M.filter((m) => m.chg > 0).length; return [`Sur 24 h, ${up} actifs sur ${M.length} en hausse. Plus forte performance : ${coinName(s[0].coin)} (${spct(s[0].chg, 1)}). Plus faible : ${coinName(s.at(-1).coin)} (${spct(s.at(-1).chg, 1)}).`]; },
    cal: (S) => ["Calendrier : " + event(S), (() => { const m = S.x?.odds?.movers?.[0]; return m ? `Plus forte variation de probabilité : « ${m.single ? m.title : m.q} », ${m.d1 > 0 ? "+" : "−"}${Math.abs(m.d1 * 100).toFixed(0)} points en un jour.` : null; })()],
    globe: (S) => { const c = (S.x?.conflicts || []).filter((x) => x.level >= 3).map((x) => x.name), q = (S.x?.quakes?.list || [])[0]; return [c.length ? `Tensions les plus fortes : ${names(c.slice(0, 4))}.` : null, q ? `Séisme le plus fort de la semaine : magnitude ${frn(Math.max(...S.x.quakes.list.map((x) => x.mag)), 1)}.` : null]; },
    baleines: (S) => { const A = S.hl?.accounts || [], w = A.filter((a) => a.month?.pnl > 0).length; return A.length ? [`${w === A.length ? `Les ${w} comptes suivis sont tous en gain sur le mois.` : `${w} comptes suivis sur ${A.length} sont en gain sur le mois.`} Biais de sélection : l'échantillon est constitué sur la performance passée.`] : null; },
    alloc: () => { const n = (P.leagues?.entries || []).filter((e) => e.division === "D3").length; return P.leagues ? [n ? `${pl(n, "stratégie éligible", "stratégies éligibles")} à l'allocation.` : "Aucune stratégie ne satisfait les critères d'allocation : 100 % en réserve."] : null; },
  };
  /* État des preuves : combien d'essais, et où ils en sont. Trois cases, jamais une moyenne. Le détail est à un clic.
     Exploitable : les cinq contrôles statistiques sont passés. Rejeté : sorti des ligues ou perte significative. Non prouvé : tout le reste. */
  function strategyProofs(lg, ledger) {
    if (!lg || !Array.isArray(ledger?.strategies)) return null;
    const live = new Map(LeagueJudge.rows(lg, ledger).rows.filter((r) => r.v !== "arret").map((r) => [r.id, r.v])), n = { ok: 0, open: 0, out: 0 };
    for (const s of ledger.strategies) { const v = live.get(s.id); n[v === "tient" ? "ok" : v === "ecarter" || (!v && /_OUT$|RELEGATED$/.test(s.status)) ? "out" : "open"]++; }
    return n;
  }
  let agents;   // résumé public du laboratoire, lu une fois puis à chaque rafraîchissement de la page
  async function loadAgents() {
    try {
      const A = await import(new URL("agentic-core.js", document.baseURI)), get = async (u, ok) => { const r = await fetch(u + "?t=" + Math.floor(Date.now() / 6e4), { cache: "no-store" }), d = r.ok ? await r.json() : null; return ok(d) ? d : null; };
      const [live, copy, bench] = await Promise.all([get(A.LIVE, A.valid).catch(() => null), get("agentic-status.json", A.valid).catch(() => null), get("agentic-bench.json", A.validBench).catch(() => null)]), S = live || copy;
      agents = { paper: S ? A.tally(A.liveRows(S)) : null, replay: bench ? A.tally(bench.groups.filter((g) => g.kind === "rejeu").flatMap(A.benchRows)) : null, now: S ? A.positionNow(S) : null };
    } catch { agents = {}; }
  }
  function proofs() {
    const row = (name, to, n, note) => h("tr", {}, h("th", { scope: "row" }, h("a", { href: to }, name), h("small", {}, note)), ...(n ? [n.ok, n.open, n.out].map((x, i) => h("td", { class: "num" + (x ? "" : " zero") + (i === 0 && x ? " up" : "") }, frn(x))) : [h("td", { colspan: 3, class: "muted" }, agents || to[0] === "#" ? "indisponible" : "lecture…")]));
    const n = strategyProofs(P.leagues, P.strategy_ledger);
    const detail = h("details", { class: "proof-detail", open: $("ck-proofs")?.querySelector("details")?.open ? "" : null },
      h("summary", {}, "Détail des preuves", h("span", { class: "proof-detail-note" }, "Ligues · agents · rejeux")),
      h("table", { "data-no-fold": "1" }, h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Essais"), h("th", { scope: "col", class: "num" }, "Prouvés"), h("th", { scope: "col", class: "num" }, "Ouverts"), h("th", { scope: "col", class: "num" }, "Rejetés"))),
        h("tbody", {}, row("Stratégies des ligues", "#ligues", n, "simulation, prix observés"), row("Agents en papier", "agentic-trading.html", agents?.paper, "décisions réelles, argent fictif"), row("Règle rejouée", "agentic-trading.html#rejeu", agents?.replay, "historique, un compte par actif"))));
    const metric = (label, v, cls) => h("div", { class: "proof-stat " + cls }, h("small", {}, label), h("b", {}, n ? frn(v) : "ND"));
    const total = n ? n.ok + n.open + n.out : null;
    return h("section", { class: "proofs proof-desk", "aria-label": "État des preuves" },
      h("div", { class: "proof-top" }, h("div", {}, h("small", {class:"desk-label"}, "RECHERCHE / LIGUES"), h("h2", {}, total === null ? "Registre indisponible" : frn(total) + " stratégies")),
        h("a", { class: "desk-link", href: "ledger.html" }, "Registre ↗")),
      h("div", { class: "proof-metrics" }, metric("Prouvées", n?.ok, "verified"), metric("Non prouvées", n?.open, "pending"), metric("Rejetées", n?.out, "rejected")),
      detail,
      agents?.now ? h("p", { class: "agent-now" }, h("a", { href: "agentic-trading.html" }, "Agent ↗"), " · ", h("b", {}, agents.now.text), agents.now.late ? h("span", { class: "warn" }, " · collecte en retard") : null) : null);

  }
  function draw(id) {
    const b = boxes[id], S = App.S; if (!b || !S || !TEXT[id]) return; let T = null; try { T = TEXT[id](S); } catch (e) { console.warn("En bref :", e); }
    T = (T || []).filter((x) => (Array.isArray(x) ? x[1] && !(id === "cockpit" && x[0] === "Stratégies") : x)); // accueil : le verdict clair le dit déjà
    b.hidden = !T.length; if (!T.length) return;
    const list = Array.isArray(T[0]) ? h("dl", {}, T.map(([k, t, to]) => h("div", {}, h("dt", {}, h("a", { href: "#" + to }, k)), h("dd", {}, t)))) : null;
    // accueil sur téléphone : la synthèse se replie pour laisser le graphique remonter ; l'état choisi survit aux rafraîchissements
    const wasOpen = b.querySelector(".brief-fold")?.open ?? !matchMedia("(max-width: 760px)").matches;
    b.replaceChildren(h("h2", {}, "Synthèse"), !list ? h("p", {}, T.join(" ")) : id === "cockpit" ? h("details", { class: "brief-fold", open: wasOpen ? "" : null }, h("summary", {}, "Synthèse des marchés"), list) : list);
    if (id === "cockpit") { const host = $("ck-proofs"), lit = host?.contains(document.activeElement) && document.activeElement.classList.contains("crible-svg"); host?.replaceChildren(proofs()); if (lit) host.querySelector(".crible-svg")?.focus({ preventScroll: true }); }
    if (id === "ligues" && Array.isArray(P.strategy_ledger?.strategies)) {
      const steps = typeof Crible !== "undefined" ? Crible.steps(P.strategy_ledger) : null; if (steps) b.prepend(steps);
      const records = P.strategy_ledger.strategies;
      const labels = {D1_PENDING:"En attente", D1_QUALIFIED:"Qualifiées au laboratoire", D1_OUT:"Rejetées au laboratoire", D2_ACTIVE:"Actives en D2", D2_OUT:"Sorties de D2", D3_CHAMPION:"Retenues en D3", D3_RELEGATED:"Rétrogradées de D3"};
      const counts = new Map();
      for (const r of records) counts.set(r.status, (counts.get(r.status) || 0) + 1);
      const detail = h("details", {class:"registry-breakdown"},
        h("summary", {}, `Répartition des ${records.length} stratégies du registre`),
        h("p", {}, "Chaque stratégie figure une seule fois selon son statut historique. Les places occupées ci-dessous indiquent la situation actuelle, y compris les retours en D2."),
        h("dl", {}, Array.from(counts, ([key,value]) => h("div", {}, h("dt", {}, labels[key] || key || "Non classée"), h("dd", {}, String(value))))),
        h("a", {href:"ledger.html"}, "Consulter le registre complet →"));
      detail.open = !!b.dataset.expanded;
      detail.ontoggle = () => { b.dataset.expanded = detail.open ? "1" : ""; };
      b.append(detail);
    }
  }
  async function refresh(id) { draw(id); if (id === "cockpit") loadAgents().then(() => draw(id)); const F = FILES[id] || []; if (!F.length) return; const R = await Promise.all(F.map((f) => Paper.get(f))); F.forEach((f, i) => (P[f] = R[i] || P[f])); draw(id); }
  return { mount(id, box) { if (!TEXT[id]) return; boxes[id] = h("section", { class: "brief", "aria-label": "Synthèse", hidden: "" }); box.append(boxes[id]); refresh(id); }, refresh, TEXT, strategyProofs };
})();
