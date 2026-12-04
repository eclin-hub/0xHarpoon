"use strict";
/* Labo & Infra Alpha · modèle de présentation (pur, sans DOM : testé dans test/paper/labo.test.mjs).
   Sources : paper/cross_venue_signals.json (section levy : aire de Lévy), paper/leagues.json (carnets D2 / D3),
   paper/x_alpha.json (statut de la collecte X). Inspiration terminal quant haute densité : une valeur, un signe, une couleur. */
const LaboCore = (() => {
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const fr = (x, d = 2) => (num(x) == null ? "—" : x.toFixed(d).replace(".", ","));
  const pct = (x, d = 1) => (num(x) == null ? "—" : (x * 100).toFixed(d).replace(".", ",") + " %");
  const sgn = (x, d = 2) => (num(x) == null ? "—" : (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d).replace(".", ","));
  // barre D2 → D3 (league_engine LEAGUE.d2.promote)
  const PROMOTE = { trades: 15, psr: 0.75, pf: 1.3 };
  const clamp01 = (x) => Math.max(0, Math.min(1, x));

  /* ---------- matrice lead-lag (aire de Lévy) ---------- */
  // cellule : score de la ligne (meneur) vers la colonne ; ton up si la ligne mène, down si elle suit
  function levyModel(levy) {
    const L = levy && typeof levy === "object" ? levy : {}, A = L.assets && typeof L.assets === "object" ? L.assets : null;
    const keys = Array.isArray(A?.keys) ? A.keys.map(String) : [], M = Array.isArray(A?.matrix) ? A.matrix : [];
    const cells = keys.map((r, i) => keys.map((c, j) => {
      const v = num(M[i]?.[j]);
      if (i === j) return { v: null, txt: "·", tone: "self", alpha: 0, title: r };
      return { v, txt: v == null ? "—" : sgn(v), tone: v == null ? "neutral" : v > 0 ? "up" : v < 0 ? "down" : "neutral", alpha: v == null ? 0 : Math.min(1, Math.abs(v) / 0.6),
        title: v == null ? `${r} / ${c} : —` : v > 0 ? `${r} mène ${c} (aire normalisée ${sgn(v)})` : `${c} mène ${r} (aire normalisée ${sgn(v)})` };
    }));
    const pairs = (Array.isArray(A?.pairs) ? A.pairs : []).filter((p) => p && num(p.score) != null).slice(0, 8)
      .map((p) => ({ text: `${p.leader} → ${p.follower}`, score: sgn(p.score), strong: p.score >= 0.15 }));
    const leaders = Object.entries(A?.leadership || {}).filter(([, v]) => num(v) != null).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ asset: k, score: sgn(v), tone: v > 0.05 ? "up" : v < -0.05 ? "down" : "neutral" }));
    const pmHl = (Array.isArray(L.pmHl) ? L.pmHl : []).filter((x) => x && num(x.score) != null).slice(0, 6).map((x) => ({
      text: x.leader === "PM" ? `Polymarket → ${x.asset} perp` : x.leader === "HL" ? `${x.asset} perp → Polymarket` : `${x.asset} · pas de meneur net`,
      q: String(x.q || "").slice(0, 80), score: sgn(x.score), tone: x.leader === "PM" ? "cyan" : x.leader === "HL" ? "violet" : "neutral", n: num(x.n) ?? 0 }));
    const books = Object.entries(L.books && typeof L.books === "object" ? L.books : {}).filter(([, x]) => x && num(x.score) != null)
      .sort((a, b) => Math.abs(b[1].score) - Math.abs(a[1].score)).map(([coin, x]) => ({
        coin: coin.replace(/^xyz:/, ""), text: x.leader === "L2" ? `Carnet L2 → ${coin.replace(/^xyz:/, "")}` : x.leader === "PRIX" ? `${coin.replace(/^xyz:/, "")} → carnet L2` : `${coin.replace(/^xyz:/, "")} · neutre`,
        score: sgn(x.score), tone: x.leader === "L2" ? "up" : x.leader === "PRIX" ? "warn" : "neutral", n: num(x.n) ?? 0 }));
    return { empty: !keys.length && !pmHl.length && !books.length, keys, cells, pairs, leaders, pmHl, books, bars: num(A?.bars) };
  }

  /* ---------- métriques QuantStats par stratégie (D2 / D3) ---------- */
  function quantRows(leagues) {
    const E = Array.isArray(leagues?.entries) ? leagues.entries : [];
    return E.filter((e) => e && (e.division === "D2" || e.division === "D3") && e.d2).map((e) => {
      const m = e.d2.metrics || {}, trades = num(m.trades) ?? 0;
      const prog = { trades: clamp01(trades / PROMOTE.trades), psr: clamp01((num(m.psr) ?? 0) / PROMOTE.psr), pf: clamp01((num(m.profitFactor) ?? 0) / PROMOTE.pf) };
      const ready = prog.trades >= 1 && prog.psr >= 1 && prog.pf >= 1;
      return { id: String(e.id), name: String(e.name || e.id), division: e.division, family: e.family || null,
        trades, winRate: pct(m.winRate, 0), pf: fr(m.profitFactor), sortino: fr(m.sortino),
        calmar: num(m.calmar) != null ? fr(m.calmar) : num(m.recovery) != null ? `RF ${sgn(m.recovery)}` : "—", calmarTitle: num(m.calmar) != null ? "Calmar annualisé (≥ 30 jours)" : "moins de 30 jours : facteur de récupération = rendement total / drawdown maximal", psr: fr(m.psr), sharpe: fr(m.sharpe),
        expectancy: num(m.expectancy) == null ? "—" : (m.expectancy >= 0 ? "+" : "−") + Math.abs(m.expectancy).toFixed(2).replace(".", ",") + " $",
        expectancyPct: num(m.expectancyPct) == null ? null : sgn(m.expectancyPct * 100) + " %", maxDD: pct(m.maxDrawdown), ret: pct(m.totalReturn, 2),
        retTone: num(m.totalReturn) == null ? "" : m.totalReturn >= 0 ? "up" : "down",
        prog, progLabel: { trades: `${trades} / ${PROMOTE.trades}`, psr: `${fr(m.psr)} / 0,75`, pf: `${fr(m.profitFactor)} / 1,30` },
        status: e.division === "D3" ? "D3 · champion" : ready ? "prête pour D3" : "en route vers D3", statusTone: e.division === "D3" ? "up" : ready ? "cyan" : "neutral" };
    }).sort((a, b) => (b.division === "D3") - (a.division === "D3") || Math.min(b.prog.trades, b.prog.psr, b.prog.pf) - Math.min(a.prog.trades, a.prog.psr, a.prog.pf));
  }

  /* ---------- microstructure L2 : depth map temps × actif et micro-prix ---------- */
  // Règles reprises de la depth map de londonstrategicedge/lse-terminal (MIT) : échelle racine carrée contre une référence au
  // 99,5ᵉ centile (une valeur extrême n'écrase pas l'image), dégradé bleu nuit → bleu → blanc → jaune, heure inconnue en gris
  // (jamais dessinée comme un carnet vide). Ici chaque ligne (actif) a sa propre référence : BTC et un titre xyz n'ont pas la
  // même profondeur, on lit la variation de chaque carnet dans le temps. Mode « imb » : (bids − asks) / total, divergent.
  const STOPS = [[0, 12, 18, 48], [0.35, 33, 96, 196], [0.7, 236, 242, 250], [1, 250, 204, 21]];
  const ramp = (t) => { let k = 0; while (k < STOPS.length - 2 && t > STOPS[k + 1][0]) k++;
    const [t0, r0, g0, b0] = STOPS[k], [t1, r1, g1, b1] = STOPS[k + 1], f = clamp01((t - t0) / (t1 - t0));
    return `rgb(${Math.round(r0 + (r1 - r0) * f)},${Math.round(g0 + (g1 - g0) * f)},${Math.round(b0 + (b1 - b0) * f)})`; };
  const refOf = (vals) => { const v = vals.filter((x) => x != null && x > 0).sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * 0.995))] : 1; };
  const usd = (x) => (num(x) == null ? "—" : x >= 1e6 ? (x / 1e6).toFixed(1).replace(".", ",") + " M$" : x >= 1e3 ? Math.round(x / 1e3) + " k$" : Math.round(x) + " $");
  function microModel(micro, mode = "depth") {
    const M = micro && typeof micro === "object" ? micro : {}, D = M.depth || {}, coins = Array.isArray(D.coins) ? D.coins.map(String) : [], T = Array.isArray(D.t) ? D.t : [];
    const hh = (t) => { const x = new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit" }); return /h$/.test(x) ? x : x + " h"; };
    const rows = coins.map((coin, i) => {
      const b = D.bid?.[i] || [], a = D.ask?.[i] || [];
      const tot = T.map((_, k) => (num(b[k]) != null && num(a[k]) != null ? b[k] + a[k] : null)), ref = refOf(tot);
      const cells = T.map((t, k) => {
        if (tot[k] == null) return { bg: null, unknown: true, title: `${coin.replace(/^xyz:/, "")} · ${hh(t)} : pas de relevé` };
        const imb = (b[k] - a[k]) / tot[k];
        if (mode === "imb") { const x = Math.sqrt(Math.min(1, Math.abs(imb) / 0.6));
          return { bg: imb >= 0 ? `rgba(34,197,94,${(0.08 + 0.85 * x).toFixed(2)})` : `rgba(239,68,68,${(0.08 + 0.85 * x).toFixed(2)})`, unknown: false, title: `${coin.replace(/^xyz:/, "")} · ${hh(t)} : déséquilibre ${sgn(imb)}` }; }
        return { bg: ramp(Math.sqrt(Math.min(1, tot[k] / ref))), unknown: false, title: `${coin.replace(/^xyz:/, "")} · ${hh(t)} : ${usd(tot[k])} (bids ${usd(b[k])} / asks ${usd(a[k])})` };
      });
      const lastK = tot.map((x, k) => (x == null ? -1 : k)).reduce((m, k) => Math.max(m, k), -1);
      return { coin: coin.replace(/^xyz:/, ""), cells, last: lastK >= 0 ? tot[lastK] : null, lastTxt: lastK >= 0 ? usd(tot[lastK]) : "—", known: tot.filter((x) => x != null).length };
    }).filter((r) => r.known).sort((x, y) => (y.last ?? 0) - (x.last ?? 0));
    const books = Object.entries(M.books && typeof M.books === "object" ? M.books : {}).filter(([, x]) => x && num(x.mps) != null)
      .sort((x, y) => Math.abs(y[1].mps) - Math.abs(x[1].mps)).map(([coin, x]) => ({ coin: coin.replace(/^xyz:/, ""), gap: num(x.gapBps) == null ? "—" : sgn(x.gapBps, 2) + " bp",
        spread: num(x.spreadBps) == null ? "—" : fr(x.spreadBps, 2) + " bp", l1: sgn(x.l1), imbW: sgn(x.imbW), slope: sgn(x.slopeAsym), mps: sgn(x.mps),
        tone: x.mps >= 0.25 ? "up" : x.mps <= -0.25 ? "down" : "neutral", read: x.slopeAsym >= 0.3 ? "vide côté vendeurs" : x.slopeAsym <= -0.3 ? "vide côté acheteurs" : "carnet équilibré" }));
    return { empty: !rows.length && !books.length, hours: T.length, from: T[0] ? hh(T[0]) : null, to: T.length ? hh(T.at(-1)) : null, rows, books, mode: mode === "imb" ? "imb" : "depth" };
  }

  // gènes essayés et non admis (protocole 35 graines) : le verdict reste affiché, la méthode est dans docs/LSE_TERMINAL_NOTES.md
  const REJECTED = Object.freeze([
    { name: "MicroPriceSlope · micro-prix L2", text: "162 réglages (Labo) · meilleur PF hors Labo 1,134 (9 635 trades) < 1,30 · DD 7,8 %", why: "avance d'une barre trop courte face aux coûts" },
    { name: "KalmanRegimeFilter · Kalman niveau / vitesse", text: "216 réglages (Labo) · meilleur Labo PF 1,302 → hors Labo 0,779 (614 trades)", why: "surapprentissage du Labo" },
  ]);

  /* ---------- expériences en cours et pipeline ---------- */
  const DIV = { D1: "Labo D1", D1Q: "D1Q · attente D2", D2: "D2 · ligue live", D3: "D3 · champion", OUT: "éliminée" };
  function labModel({ leagues = null, xAlpha = null, crossVenue = null } = {}) {
    const E = Array.isArray(leagues?.entries) ? leagues.entries : [];
    const count = (d) => E.filter((e) => e?.division === d).length;
    const pipeline = [
      { id: "local", label: "Recherche locale", sub: "ThinkPad + Colab · 35 graines", n: null },
      { id: "D1Q", label: "D1Q", sub: "qualifiées, attente D2", n: count("D1Q") },
      { id: "D2", label: "D2", sub: "ligue live, 6 places", n: count("D2") },
      { id: "D3", label: "D3", sub: "champions au vote", n: count("D3") },
    ];
    const levyE = E.find((e) => e?.id === "vault-levy-path-leadlag") || E.find((e) => (e?.blueprint?.blocks || []).some((b) => b?.type === "levy_leadlag"));
    const p35 = levyE?.d1?.protocol35;
    const levy = levyE ? { found: true, division: DIV[levyE.division] || levyE.division, tone: levyE.division === "OUT" ? "down" : levyE.division === "D3" ? "up" : "cyan",
      lab: levyE.d1 ? `Labo : PF ${fr(levyE.d1.profitFactor)} · ${levyE.d1.trades} trades · DD ${pct(levyE.d1.maxDrawdown)}` : null,
      p35: p35 ? `Protocole 35 graines : ${p35.pass ? "réussi" : "échoué"} · PF hors Labo ${fr(p35.oosPF, 3)} (${p35.oosTrades} trades) · DD max ${pct(p35.maxDrawdown)}` : null,
      live: levyE.d2?.metrics ? `Live : ${levyE.d2.metrics.trades ?? 0} trades · PF ${fr(levyE.d2.metrics.profitFactor)} · PSR ${fr(levyE.d2.metrics.psr)}` : null,
      reason: levyE.outReason || null }
      : { found: false, division: "en attente d'admission (cycle horaire suivant)", tone: "neutral" };
    const xOn = xAlpha?.xEnabled === true || (xAlpha?.xEnabled == null && !!xAlpha?.source);
    const x = { on: xOn, tone: xOn ? "warn" : "neutral", label: xOn ? "X actif" : "X coupé",
      text: xOn ? String(xAlpha?.status || "collecte X active") : "Collecte X désactivée par défaut (CONFIG.x.enabled = false) : aucune requête ni alerte X ; RSS, arXiv et chasse Builders alimentent les flux ε / ∞. Réactivation : variable de dépôt X_ENABLED = true (--with-x).",
      free: xAlpha?.free ? `${xAlpha.free.rss ?? 0} RSS · ${xAlpha.free.arxiv ?? 0} arXiv` : null };
    const lv = crossVenue?.levy || null;
    const stats = { pairs: lv?.assets?.pairs?.length ?? 0, pmHl: lv?.pmHl?.length ?? 0, books: Object.keys(lv?.books || {}).length };
    return { pipeline, levy, x, stats, rejected: REJECTED.map((r) => ({ ...r })), at: crossVenue?.at || leagues?.updatedAt || null };
  }

  return { levyModel, quantRows, labModel, microModel, PROMOTE };
})();
if (typeof globalThis !== "undefined") globalThis.LaboCore = LaboCore;
