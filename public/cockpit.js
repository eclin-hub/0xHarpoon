"use strict";
/* Cockpit · vue d'ensemble du terminal. Bandeau : régime (leagues.json), phase prédateur-proie (cross_venue_signals.json,
   Dionysos), boussole des baleines (state.gIndex), performance des champions D3 (leagues.json). Graphique horaire d'un actif
   Hyperliquid (candleSnapshot 1 h lu par le navigateur, repli sur les clôtures journalières de state.x.candles) à trois calques :
   Trades D3 (entrées / sorties des livres D3 sur cet actif), Régime & Baleines (murs de liquidation, dernier rapport CFTC daté,
   gros mouvements des baleines suivies), Événements & Macro (publications à fort impact du calendrier, sur sa seule fenêtre
   réelle). Aucun point n'est inventé : un calque sans donnée dans la fenêtre le dit dans la légende. */
App.views.cockpit = (() => {
  const z = {}, D = { lg: null, cv: null, at: 0, candles: {}, src: {} };
  const COINS = ["BTC", "ETH", "SOL", "HYPE"], RANGES = [[3, "3 j"], [7, "7 j"], [14, "14 j"]];
  const LAYERS = [["trades", "Trades D3"], ["whales", "Régime & Baleines"], ["macro", "Événements & Macro"]];
  ui.cockpit = { coin: "BTC", days: 7, layers: { trades: true, whales: true, macro: true }, ...(ui.cockpit || {}) };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  const H = 3600e3, DAY = 86400e3;
  const f2 = (x) => (x == null || !Number.isFinite(x) ? "—" : x.toFixed(2));
  const sp = (x, d = 1) => (x == null || !Number.isFinite(x) ? "—" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x * 100).toFixed(d) + " %");
  const hhmm = (t) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const dday = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
  const PHASE = { PREDATOR_BLOOM: ["Prédateurs en essor", "down"], PREY_RECOVERY: ["Liquidité qui revient", "up"], PREDATOR_DECLINE: ["Prédateurs en repli", "cyan"], GRAZING: ["Pâturage (équilibre)", "neutral"] };

  async function loadPaper() {
    const b = base(); if (!b) return;
    const get = (f) => fetch(b + f + (App.PAGES ? "?t=" + Date.now() : ""), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    [D.lg, D.cv] = await Promise.all([get("leagues.json"), get("cross_venue_signals.json")]); D.at = Date.now();
    render();
  }
  // bougies horaires Hyperliquid (cache 10 min par actif et par fenêtre) ; repli : clôtures journalières de la collecte
  async function loadCandles(coin, days) {
    const k = coin + "|" + days, c = D.candles[k];
    if (c && Date.now() - c.at < 10 * 60e3) return;
    const end = Date.now(), start = end - days * DAY;
    try {
      const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "1h", startTime: start, endTime: end } }) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const rows = (await r.json()).map((x) => [Number(x.t), Number(x.c), Number(x.h), Number(x.l)]).filter((p) => p[1] > 0);
      if (rows.length < 12) throw new Error("trop peu de bougies");
      D.candles[k] = { at: Date.now(), pts: rows, src: "Hyperliquid · bougies 1 h" };
    } catch (e) {
      const st = App.S?.x?.candles?.stats?.[coin], at = App.S?.x?.candles?.at;
      const sp = (st?.spark || []).slice(-Math.max(days + 1, 2));
      D.candles[k] = sp.length >= 2 ? { at: Date.now(), pts: sp.map((v, i) => [at - (sp.length - 1 - i) * DAY, v, v, v]), src: `clôtures journalières de la collecte (bougies horaires indisponibles : ${e.message})` }
        : { at: Date.now(), pts: [], src: "aucun cours disponible" };
    }
    if (App.cur === "cockpit") render();
  }

  /* ---------- bandeau ---------- */
  const d3Entries = () => (D.lg?.entries || []).filter((e) => e.division === "D3");
  function tile(label, omegaKey, value, sub, tone) {
    return h("div", { class: "ck-tile" }, h("div", { class: "l" }, label, Greek.omega(omegaKey)), h("div", { class: "v " + (tone || "") }, value), sub ? h("div", { class: "s" }, sub) : null);
  }
  function band(S) {
    const rg = D.lg?.regime || null;
    const traps = D.cv?.dionysos?.traps || {}, ph = (c) => traps[c] ? `${c} ${PHASE[traps[c].phase]?.[0] || traps[c].phase} · ${f2(traps[c].intensity)}` : null;
    const main = traps.BTC || traps.ETH, phTone = main ? PHASE[main.phase]?.[1] : "";
    const g = S?.gIndex ?? null;
    const d3 = d3Entries(), m = d3.map((e) => e.d2?.metrics || {}), avg = (f) => (m.length ? m.reduce((a, x) => a + (f(x) ?? 0), 0) / m.length : null);
    const ret = avg((x) => x.totalReturn), pf = avg((x) => x.profitFactor);
    return h("div", { class: "ck-band" },
      tile("Régime", "regime", rg?.regime ? h("span", { class: "chip " + (REGIME_TONE[rg.regime] || "neutral") }, rg.regime) : "—", rg?.at ? `posé le ${hhmm(Date.parse(rg.at))}` : base() ? "lecture de leagues.json…" : "visible en ligne"),
      tile("Phase prédateur-proie", "phase", main ? (PHASE[main.phase]?.[0] || main.phase) : "—", [ph("BTC"), ph("ETH")].filter(Boolean).join(" · ") || "écologie des carnets non publiée", phTone),
      tile("Boussole des baleines", "gindex", g == null ? "—" : sp(g, 0), g == null ? "" : label(g), toneOf(g ?? 0)),
      tile("Performance D3", "d3perf", ret == null ? "—" : sp(ret), d3.length ? `${d3.length} champion(s) · PF moyen ${f2(pf)}` : "aucun champion en D3", ret > 0 ? "up" : ret < 0 ? "down" : ""));
  }

  /* ---------- calques ---------- */
  function d3Trades(coin, t0) {
    const out = [];
    for (const e of d3Entries()) {
      const bk = e.d2?.book || {};
      for (const t of bk.trades || []) if (t.T === coin && (t.tClose || t.tOpen) >= t0) out.push({ ...t, who: e.name, open: false });
      // positions ouvertes : objet { actif: { dir, entry, t0, stop, tp, … } } (les paris Polymarket « PM:… » ne vont pas sur un cours HL)
      for (const [k, p] of Object.entries(bk.positions || {})) if (k === coin && !p.pm) out.push({ T: coin, side: p.dir > 0 ? "long" : "short", entry: p.entry, tOpen: p.t0 ?? null, stop: p.stop, tp: p.tp, who: e.name, open: true });
    }
    return out.filter((t) => t.tOpen != null && t.entry > 0);
  }
  function whales(S, coin, t0) {
    const liq = (S?.liq || []).find((l) => l.coin === coin);
    const walls = liq ? [...liq.list].sort((a, b) => b.n - a.n).slice(0, 8) : [];
    const cot = (S?.x?.cot?.markets || []).find((m) => m.topic === coin) || null;
    const moves = (S?.events || []).filter((e) => e.src === "hl" && e.coin === coin && e.t >= t0 && Math.abs(e.delta || 0) >= 1e6);
    return { walls, cot, moves, mark: liq?.mark };
  }
  function macroEvents(S, t0, t1) {
    const cal = S?.x?.calendar?.events || [];
    if (!cal.length) return { list: [], from: null, to: null };
    const from = Math.min(...cal.map((e) => e.t)), to = Math.max(...cal.map((e) => e.t));
    return { list: cal.filter((e) => e.impact === "High" && e.t >= t0 && e.t <= t1), from, to };
  }

  /* ---------- graphique ---------- */
  function chart(S) {
    const { coin, days, layers: L } = ui.cockpit, c = D.candles[coin + "|" + days];
    const host = h("div", { class: "ck-chart" }), legend = h("div", { class: "ck-legend" });
    if (!c) { host.append(empty("Chargement des bougies horaires…")); return [host, legend]; }
    if (c.pts.length < 2) { host.append(empty("Aucun cours disponible pour " + coin + ".")); return [host, legend]; }
    const el = Ch.el, P = c.pts, t0 = P[0][0], t1 = Math.max(P.at(-1)[0], Date.now() - H);
    const W = Math.max(320, z.chartW || 900), HH = W < 640 ? 300 : 400, m = { l: 58, r: 14, t: 18, b: 44 };
    const trades = L.trades ? d3Trades(coin, t0) : [], wh = L.whales ? whales(S, coin, t0) : null, mac = L.macro ? macroEvents(S, t0, t1) : null;
    let lo = Math.min(...P.map((p) => p[3])), hi = Math.max(...P.map((p) => p[2]));
    for (const t of trades) { lo = Math.min(lo, t.entry, t.exit ?? t.entry); hi = Math.max(hi, t.entry, t.exit ?? t.entry); }
    const pad = (hi - lo) * 0.06 || hi * 0.01; lo -= pad; hi += pad;
    const X = (t) => m.l + ((t - t0) / (t1 - t0 || 1)) * (W - m.l - m.r), Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (HH - m.t - m.b);
    const inX = (t) => t >= t0 && t <= t1, inY = (v) => v >= lo && v <= hi;
    const svg = el("svg", { class: "chart", viewBox: `0 0 ${W} ${HH}`, height: HH, role: "img", "aria-label": `Cours horaire de ${coin} sur ${days} jours` });
    const g = el("g", { class: "grid" });
    for (let i = 0; i <= 4; i++) { const v = lo + ((hi - lo) * i) / 4; g.append(el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }), el("text", { x: m.l - 6, y: Y(v) + 3, "text-anchor": "end" }, px(v))); }
    const nT = W < 640 ? 3 : 6;
    for (let i = 0; i <= nT; i++) { const t = t0 + ((t1 - t0) * i) / nT; g.append(el("text", { x: X(t), y: HH - m.b + 16, "text-anchor": i === 0 ? "start" : i === nT ? "end" : "middle" }, days > 3 ? dday(t) : hhmm(t))); }
    svg.append(g);
    const tipOn = (node, rows) => { node.addEventListener("pointerenter", (e) => Ch.showTip(e, rows)); node.addEventListener("pointermove", (e) => Ch.showTip(e, rows)); node.addEventListener("pointerleave", Ch.hideTip); return node; };
    const notes = [];
    // Événements & Macro (sous le cours)
    if (mac) {
      for (const e of mac.list) {
        const x = X(e.t);
        svg.append(tipOn(el("g", { class: "ck-ev" }, el("line", { x1: x, x2: x, y1: m.t, y2: HH - m.b, stroke: Ch.C.amber, "stroke-dasharray": "3 4", opacity: 0.55 }),
          el("rect", { x: x - 5, y: HH - m.b + 22, width: 10, height: 10, rx: 2, fill: Ch.C.amber, opacity: 0.85 })),
          [el("b", {}, `${e.cur} · ${e.title}`), el("div", {}, hhmm(e.t) + " · impact fort"), e.actual ? el("div", {}, `publié ${e.actual} (prévu ${e.forecast || "—"}, précédent ${e.previous || "—"})`) : e.forecast ? el("div", {}, `prévu ${e.forecast} · précédent ${e.previous || "—"}`) : null].filter(Boolean)));
      }
      notes.push(mac.from == null ? "Calendrier indisponible" : `${mac.list.length} publication(s) à fort impact · calendrier couvert du ${dday(mac.from)} au ${dday(mac.to)}`);
    }
    // Régime & Baleines : murs de liquidation, CFTC daté, gros mouvements
    if (wh) {
      const walls = wh.walls.filter((w) => inY(w.px)), nMax = Math.max(1, ...wh.walls.map((w) => w.n));
      const used = [];   // étiquettes : une seule par bande de 12 px (les murs voisins restent tracés, détail au survol)
      for (const w of walls) {
        const y = Y(w.px), col = w.side === "long" ? Ch.C.down : Ch.C.up, lbl = !used.some((u) => Math.abs(u - y) < 12); if (lbl) used.push(y);
        svg.append(tipOn(el("g", {}, el("line", { x1: m.l, x2: W - m.r, y1: y, y2: y, stroke: col, "stroke-width": 1 + 3 * (w.n / nMax), opacity: 0.35 }),
          lbl ? el("text", { x: W - m.r - 4, y: y - 4, "text-anchor": "end", fill: col, "font-size": 10 }, `${w.side === "long" ? "longs" : "shorts"} liquidables ${usd(w.n)}`) : null),
          [el("b", {}, `Mur de liquidation · ${px(w.px)}`), el("div", {}, `${usd(w.n)} de positions ${w.side === "long" ? "acheteuses" : "vendeuses"} des baleines suivies`)]));
      }
      if (wh.cot && inX(wh.cot.date)) {
        const x = X(wh.cot.date);
        svg.append(tipOn(el("g", {}, el("line", { x1: x, x2: x, y1: m.t, y2: HH - m.b, stroke: Ch.C.violet, "stroke-width": 1.5, opacity: 0.7 }), el("text", { x: x + 4, y: m.t + 10, fill: Ch.C.violet, "font-size": 10 }, "CFTC")),
          [el("b", {}, `CFTC · ${wh.cot.name}`), el("div", {}, `arrêté au ${dday(wh.cot.date)} (donnée hebdomadaire)`), el("div", {}, `net spéculatif ${sp(wh.cot.net)} de l'open interest · centile ${Math.round((wh.cot.pctl ?? 0) * 100)}`)]));
      }
      for (const e of wh.moves) {
        const near = P.reduce((a, p) => (Math.abs(p[0] - e.t) < Math.abs(a[0] - e.t) ? p : a), P[0]);
        const up = (e.side === "long") === (e.delta > 0), r = Math.min(9, 3 + Math.log10(Math.abs(e.delta) / 1e6 + 1) * 5);
        svg.append(tipOn(el("circle", { cx: X(e.t), cy: Y(near[1]), r, fill: "none", stroke: up ? Ch.C.up : Ch.C.down, "stroke-width": 1.5, opacity: 0.9 }),
          [el("b", {}, `${e.name || sh(e.addr)} ${KIND[e.kind] || e.kind} un ${e.side === "long" ? "long" : "short"}`), el("div", {}, `${usd(Math.abs(e.delta))} · ${hhmm(e.t)}`)]));
      }
      const cotTxt = wh.cot ? (inX(wh.cot.date) ? `CFTC du ${dday(wh.cot.date)}` : `dernier CFTC le ${dday(wh.cot.date)} (hors fenêtre)`) : "pas de rapport CFTC pour cet actif";
      notes.push(`${walls.length} mur(s) de liquidation dans l'échelle${wh.walls.length > walls.length ? ` (${wh.walls.length - walls.length} hors échelle)` : ""} · ${cotTxt} · ${wh.moves.length} mouvement(s) ≥ 1 M$`);
    }
    // cours
    const d = P.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" ");
    svg.append(el("path", { d: d + ` L${X(P.at(-1)[0]).toFixed(1)},${HH - m.b} L${X(P[0][0]).toFixed(1)},${HH - m.b} Z`, fill: Ch.C.cyan, opacity: 0.06 }),
      el("path", { d, fill: "none", stroke: Ch.C.cyan, "stroke-width": 1.6, "stroke-linejoin": "round" }));
    // Trades D3 (au-dessus du cours)
    if (L.trades) {
      for (const t of trades) {
        const x0 = X(Math.max(t0, t.tOpen)), y0 = Y(t.entry), long = t.side === "long", col = t.open ? Ch.C.cyan : t.pnl >= 0 ? Ch.C.up : Ch.C.down;
        const tri = long ? `M${x0},${y0 - 7} l6,10 h-12 z` : `M${x0},${y0 + 7} l6,-10 h-12 z`;
        const rows = [el("b", {}, `${t.who}`), el("div", {}, `${long ? "LONG" : "SHORT"} ${coin} · entrée ${px(t.entry)} le ${hhmm(t.tOpen)}`),
          t.open ? el("div", {}, `position ouverte · stop ${px(t.stop)} · objectif ${px(t.tp)}`) : el("div", {}, `sortie ${px(t.exit)} le ${hhmm(t.tClose)} · ${t.reason || ""} · PnL ${signed(t.pnl)} (${sp(t.ret, 2)})`)];
        const grp = el("g", {});
        if (!t.open && t.tClose) grp.append(el("line", { x1: x0, y1: y0, x2: X(t.tClose), y2: Y(t.exit), stroke: col, "stroke-dasharray": "2 3", opacity: 0.8 }), el("circle", { cx: X(t.tClose), cy: Y(t.exit), r: 4, fill: col }));
        grp.append(el("path", { d: tri, fill: col, stroke: "#0a0d12", "stroke-width": 1 }));
        svg.append(tipOn(grp, rows));
      }
      notes.unshift(trades.length ? `${trades.length} trade(s) D3 sur ${coin} dans la fenêtre` : `aucun trade D3 sur ${coin} dans la fenêtre`);
    }
    // curseur : prix et heure au survol
    const cross = el("line", { y1: m.t, y2: HH - m.b, stroke: Ch.C.cyan, opacity: 0 }), dot = el("circle", { r: 3.5, fill: Ch.C.cyan, opacity: 0 });
    const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: HH - m.t - m.b, fill: "transparent" });
    hit.addEventListener("pointermove", (e) => {
      const rb = svg.getBoundingClientRect(), xx = ((e.clientX - rb.left) / rb.width) * W, t = t0 + ((xx - m.l) / (W - m.l - m.r)) * (t1 - t0);
      const p = P.reduce((a, q) => (Math.abs(q[0] - t) < Math.abs(a[0] - t) ? q : a), P[0]);
      cross.setAttribute("x1", X(p[0])); cross.setAttribute("x2", X(p[0])); cross.setAttribute("opacity", 0.4); dot.setAttribute("cx", X(p[0])); dot.setAttribute("cy", Y(p[1])); dot.setAttribute("opacity", 1);
      Ch.showTip(e, [el("b", {}, hhmm(p[0])), el("div", {}, `${coin} ${px(p[1])}`)]);
    });
    hit.addEventListener("pointerleave", () => { cross.setAttribute("opacity", 0); dot.setAttribute("opacity", 0); Ch.hideTip(); });
    svg.insertBefore(hit, svg.children[1]); svg.append(cross, dot);
    host.append(svg);
    legend.append(h("span", { class: "muted" }, c.src), ...notes.map((n) => h("span", {}, n)));
    return [host, legend];
  }

  function tools() {
    const s = ui.cockpit, bar = h("div", { class: "ck-tools" });
    const set = (patch) => { Object.assign(s, patch); save(); render(); loadCandles(s.coin, s.days); };
    bar.append(h("div", { class: "seg" }, ...COINS.map((c) => h("button", { type: "button", "aria-pressed": String(s.coin === c), onclick: () => set({ coin: c }) }, c))),
      h("div", { class: "seg" }, ...RANGES.map(([d, l]) => h("button", { type: "button", "aria-pressed": String(s.days === d), onclick: () => set({ days: d }) }, l))),
      h("div", { class: "seg ck-layers", role: "group", "aria-label": "Calques" }, ...LAYERS.map(([k, l]) => h("button", { type: "button", "aria-pressed": String(!!s.layers[k]),
        onclick: () => { s.layers = { ...s.layers, [k]: !s.layers[k] }; save(); render(); } }, l))));
    return bar;
  }

  function render() {
    if (!z.box) return;
    const S = App.S; z.seen = S?.updatedAt; z.drawn = Date.now();
    z.chartW = z.box.clientWidth ? z.box.clientWidth - 40 : z.chartW;
    const [host, legend] = chart(S);
    z.box.replaceChildren(band(S),
      panel(["Cours et calques", Greek.omega("chart")], { sub: `${ui.cockpit.coin} · ${ui.cockpit.days} jours · heure de Paris`, tools: tools() }, host, legend));
  }
  return {
    title: () => ["Cockpit"],
    sub: "Régime, phase du carnet, boussole des baleines et champions D3 ; le cours horaire avec ce qui s'y est passé.",
    init(box) {
      z.box = h("div", { class: "ck", style: "display:flex;flex-direction:column;gap:var(--gap)" }); box.append(z.box);
      let rt = 0; new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { const w = z.box.clientWidth - 40; if (Math.abs(w - (z.chartW || 0)) > 24 && App.cur === "cockpit") render(); }, 150); }).observe(z.box);
      render(); loadPaper(); loadCandles(ui.cockpit.coin, ui.cockpit.days);
    },
    // le direct met l'état à jour toutes les quelques secondes : on ne redessine que si les analyses ont changé (ou chaque minute),
    // pour ne pas couper une infobulle ni une bulle Ω ouverte
    update(S) {
      if (Date.now() - D.at > 5 * 60e3) loadPaper(); loadCandles(ui.cockpit.coin, ui.cockpit.days);
      if (S?.updatedAt !== z.seen || Date.now() - (z.drawn || 0) > 60e3) render();
    },
  };
})();
