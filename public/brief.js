"use strict";
/* « En bref » : ce que dit la page en deux ou trois phrases, calculées sur les données du moment. Aucune donnée : aucun bloc. */
const Brief = (() => {
  const boxes = {}, H = 3600e3, P = {};
  const FILES = { cockpit: ["leagues", "strategy_ledger", "zephyr"], ligues: ["leagues", "strategy_ledger"], shadowopt: ["shadow_opt"], zephyr: ["zephyr"], alloc: ["leagues"] };
  const dir = (g) => (g > 0.25 ? "à la hausse" : g < -0.25 ? "à la baisse" : "partagées"), frn = (v, d = 0) => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }).replace("-", "−");
  const pl = (n, a, b = a + "s") => `${frn(n)} ${n > 1 ? b : a}`;
  const names = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " et " + a.at(-1) : a[0] || "");
  const strongest = (S, s) => (S.sentiment || []).filter((x) => x.score * s >= 0.25).sort((a, b) => (b.score - a.score) * s).slice(0, 3).map((x) => x.name);
  const nextEvent = (S) => (S.x?.calendar?.events || []).filter((e) => e.t > Date.now() && e.impact === "High").sort((a, b) => a.t - b.t)[0];
  const when = (t) => { const d = (t - Date.now()) / H; return d < 1 ? `dans ${Math.round(d * 60)} min` : d < 36 ? `dans ${Math.round(d)} h` : `dans ${Math.round(d / 24)} jours`; };
  function whales(S) { if (S.gIndex == null) return null; const up = strongest(S, 1), dn = strongest(S, -1); return `Les gros comptes sont ${Math.abs(S.gIndex) <= 0.25 ? "partagés" : "tournés vers la " + (S.gIndex > 0 ? "hausse" : "baisse")} (${spct(S.gIndex)}).${up.length ? ` Plutôt acheteurs sur ${names(up)}.` : ""}${dn.length ? ` Plutôt vendeurs sur ${names(dn)}.` : ""}`; }
  function leagues() {
    if (!P.leagues) return null; const R = LeagueJudge.rows(P.leagues, P.strategy_ledger), L = R.rows.filter((r) => r.v !== "arret"), n = (v) => L.filter((r) => r.v === v).length, good = n("tient") + n("confirmer");
    return `Sur ${pl(R.essais, "stratégie testée", "stratégies testées")}, ${L.length} jouent encore. ${good ? pl(good, "donne", "donnent") + " de bons signes" : "Aucune n'a fait ses preuves"}${n("ecarter") ? `, ${n("ecarter")} à écarter` : ""}.`;
  }
  function weather() { const Z = P.zephyr; if (!Z) return null; const one = Z.league?.[0], can = (Z.signals || []).filter((s) => s.micro?.usd > 0).length; return `${pl((Z.signals || []).length, "écart repéré", "écarts repérés")} entre les cotes et la météo, dont ${can} assez liquide${can > 1 ? "s" : ""} pour un petit pari.${one?.micro ? ` Compte fictif de 1 000 $ : ${spct(one.micro.totalReturn, 1)}, ${pl(one.micro.trades, "pari terminé", "paris terminés")}.` : ""}`; }
  function macro(S) { const m = S.x?.macro, g = m?.regime?.score; if (g == null) return null; return `Le climat est ${g > 0.15 ? "favorable aux placements risqués" : g < -0.15 ? "à la prudence" : "neutre"} (${spct(g)}).`; }
  const event = (S) => { const e = nextEvent(S); return e ? `${e.title} (${e.cur}), ${when(e.t)}.` : "Aucune annonce majeure prévue cette semaine."; };
  const TEXT = {
    cockpit: (S) => [["Baleines", whales(S), "sent"], ["Climat", macro(S), "macro"], ["Stratégies", leagues(), "ligues"], ["Paris météo", weather(), "zephyr"], ["Prochaine annonce", event(S), "cal"]],
    sent: (S) => [whales(S), "Au-dessus de zéro, ils parient sur la hausse ; en dessous, sur la baisse. Un gros compte peut se tromper."],
    dirs: (S) => { const u = strongest(S, 1).length, d = strongest(S, -1).length; return u + d ? ["Lisez d'abord la conclusion, puis ce qui s'y oppose. Quand les signaux se contredisent, mieux vaut ne rien conclure."] : null; },
    ligues: () => [leagues(), "Tout est en argent fictif. Une bonne note au laboratoire n'annonce pas, pour l'instant, un gain sur de vrais prix."],
    zephyr: () => [weather(), P.zephyr?.league?.[0]?.micro?.trades < 30 ? "Moins de 30 paris terminés : trop peu pour savoir si la méthode gagne." : null],
    shadowopt: () => { const L = P.shadow_opt?.pairs || [], T = L.filter((p) => p.source !== "témoin" && p.paired && p.paired.dReturn), up = T.filter((p) => p.paired.dReturn > 0).length; if (!L.length) return null; return [`${pl(L.length, "essai")} au total. Dans la plupart, aucun réglage meilleur n'a passé l'examen : les deux versions sont identiques et servent de témoin.`, T.length ? `Quand le réglage a vraiment changé, il a fait mieux ${up} fois sur ${T.length}.` : null]; },
    macro: (S) => [macro(S), (() => { const c = (S.x?.cot?.markets || []).filter((m) => m.pctl != null && (m.pctl >= 0.9 || m.pctl <= 0.1)); return c.length ? `Les fonds sont à un extrême sur ${pl(c.length, "marché")}.` : null; })()],
    xasset: (S) => { const M = (S.x?.candles?.coins || []).map((c) => (S.hl?.markets || []).find((m) => m.coin === c)).filter(Boolean); if (!M.length) return null; const s = [...M].sort((a, b) => b.chg - a.chg), up = M.filter((m) => m.chg > 0).length; return [`Sur 24 h, ${up} des ${M.length} actifs suivis montent. Le plus fort : ${coinName(s[0].coin)} (${spct(s[0].chg, 1)}). Le plus faible : ${coinName(s.at(-1).coin)} (${spct(s.at(-1).chg, 1)}).`]; },
    cal: (S) => ["Prochaine annonce majeure : " + event(S), (() => { const m = S.x?.odds?.movers?.[0]; return m ? `La cote qui a le plus bougé : « ${m.single ? m.title : m.q} », ${m.d1 > 0 ? "+" : "−"}${Math.abs(m.d1 * 100).toFixed(0)} points en un jour.` : null; })()],
    globe: (S) => { const c = (S.x?.conflicts || []).filter((x) => x.level >= 3).map((x) => x.name), q = (S.x?.quakes?.list || [])[0]; return [c.length ? `Tensions les plus fortes : ${names(c.slice(0, 4))}.` : null, q ? `Séisme le plus fort de la semaine : magnitude ${frn(Math.max(...S.x.quakes.list.map((x) => x.mag)), 1)}.` : null]; },
    baleines: (S) => { const A = S.hl?.accounts || [], w = A.filter((a) => a.month?.pnl > 0).length; return A.length ? [`${w === A.length ? `Les ${w} comptes suivis gagnent tous ce mois-ci : ils ont été choisis pour cela.` : `${w} des ${A.length} comptes suivis gagnent ce mois-ci. Ils ont été choisis parce qu'ils avaient déjà gagné.`} Ce n'est pas une preuve de talent.`] : null; },
    alloc: () => { const n = (P.leagues?.entries || []).filter((e) => e.division === "D3").length; return P.leagues ? [n ? `${pl(n, "stratégie")} à financer.` : "Aucune stratégie n'est assez prouvée pour recevoir du capital : tout reste en réserve."] : null; },
  };
  function draw(id) {
    const b = boxes[id], S = App.S; if (!b || !S || !TEXT[id]) return; let T = null; try { T = TEXT[id](S); } catch (e) { console.warn("En bref :", e); }
    T = (T || []).filter((x) => (Array.isArray(x) ? x[1] : x)); b.hidden = !T.length; if (!T.length) return;
    b.replaceChildren(h("h2", {}, "En bref"), Array.isArray(T[0]) ? h("dl", {}, T.map(([k, t, to]) => h("div", {}, h("dt", {}, h("a", { href: "#" + to }, k)), h("dd", {}, t)))) : h("p", {}, T.join(" ")));
  }
  async function refresh(id) { draw(id); const F = FILES[id] || []; if (!F.length) return; const R = await Promise.all(F.map((f) => Paper.get(f))); F.forEach((f, i) => (P[f] = R[i] || P[f])); draw(id); }
  return { mount(id, box) { if (!TEXT[id]) return; boxes[id] = h("section", { class: "brief", "aria-label": "En bref", hidden: "" }); box.append(boxes[id]); refresh(id); }, refresh, TEXT };
})();
