"use strict";
/* Cockpit · vue d'ensemble du terminal. Bandeau : régime (leagues.json), phase prédateur-proie (cross_venue_signals.json,
   Dionysos), boussole des baleines (state.gIndex), performance des champions D3 (leagues.json).
   Frise narrative multi-actifs : cours horaire (candleSnapshot 1 h d'Hyperliquid lu par le navigateur, repli sur les clôtures
   journalières de state.x.candles) de BTC, ETH, Or, Pétrole (WTI), S&P 500 ou Nvidia sur 3 à 30 jours, avec les catalyseurs datés
   gardés 30 jours par la collecte (state.catalysts, lib/catalysts.mjs), posés sur leur bougie et filtrables par calque :
   News & Rumeurs (au-dessus du cours), Baleines & Flux (en dessous), Macro & CFTC (repères verticaux). Au survol ou au clic :
   titre exact, heure, source et variation observée du cours 1 h, 4 h et 24 h après. Aucun point n'est inventé.
   Dépêches quasi identiques (±90 min, mêmes actifs : lib/catalysts.mjs clusterNews) : un seul repère, daté de la première
   (référence des variations), avec la liste des sources agrégées au clic.
   Flux live (bouton, désactivé par défaut et jamais mémorisé) : WebSocket public Hyperliquid (live_feed.js), bougie 1 h en cours
   et dernier prix de l'actif affiché mis à jour en direct ; frise redessinée au plus toutes les 5 s et jamais sous la souris ;
   coupé en quittant le Cockpit, en pause quand l'onglet du navigateur est masqué ; échec de reconnexion → données statiques.
   Calque « Tension de queue SONAR » (bouton, désactivé par défaut ; BTC et ETH) : bascules confirmées de la pente β̂ des
   barrières basses Polymarket (paper/sonar.json, filtre OU-Kalman, deux relevés aberrants concordants au test NIS), en repère
   vertical : ▼ queue qui s'épaissit (pente en baisse), ▲ détente. */
App.views.cockpit = (() => {
  const z = {}, D = { lg: null, cv: null, sonar: null, at: 0, candles: {} };
  const ASSETS = [["BTC", "BTC", "Bitcoin"], ["ETH", "ETH", "Ether"], ["GOLD", "xyz:GOLD", "Or (Gold)"], ["OIL", "xyz:CL", "Pétrole (WTI)"], ["SPX", "xyz:SP500", "S&P 500"], ["NVDA", "xyz:NVDA", "Nvidia (NVDA)"]];
  const RANGES = [[3, "3 j"], [7, "7 j"], [14, "14 j"], [30, "30 j"]];
  const LAYERS = [["news", "Actualités", "var(--amber)"], ["whales", "Grands comptes & flux", "var(--violet)"], ["macro", "Macro & CFTC", "var(--s6)"]];
  const COL = Object.fromEntries(LAYERS.map(([k, , c]) => [k, c])), LBL = Object.fromEntries(LAYERS.map(([k, l]) => [k, l]));
  ui.cockpit = { asset: "BTC", days: 7, sonar: false, ...(ui.cockpit || {}) };
  if (!ASSETS.some((a) => a[0] === ui.cockpit.asset)) ui.cockpit.asset = "BTC";
  if (!RANGES.some((r) => r[0] === ui.cockpit.days)) ui.cockpit.days = 7;
  ui.cockpit.layers = { news: true, whales: true, macro: true, ...(ui.cockpit.layers || {}) };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  const H = 3600e3, DAY = 86400e3;
  const f2 = (x) => (x == null || !Number.isFinite(x) ? "—" : x.toFixed(2).replace(".", ","));
  const sp = (x, d = 1) => (x == null || !Number.isFinite(x) ? "—" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x * 100).toFixed(d).replace(".", ",") + " %");
  const hhmm = (t) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const dday = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
  const PHASE = { PREDATOR_BLOOM: ["Pression en hausse", "down"], PREY_RECOVERY: ["Liquidité en reconstitution", "up"], PREDATOR_DECLINE: ["Pression en baisse", "cyan"], GRAZING: ["Équilibré", "neutral"] };
  const asset = () => ASSETS.find((a) => a[0] === ui.cockpit.asset) || ASSETS[0];

  /* ---------- flux live (WebSocket Hyperliquid) ---------- */
  const LIVE = { on: false, feed: null, status: "idle", note: "", last: null, redraw: 0, paused: false };
  const liveText = () => {
    if (LIVE.status === "live" && LIVE.last) return `● direct · ${px(LIVE.last.c)} · ${new Date(LIVE.last.at).toLocaleTimeString("fr-FR")}`;
    if (LIVE.status === "live") return "● direct · en attente d'une transaction";
    if (LIVE.status === "connecting") return "connexion au flux…";
    if (LIVE.status === "reconnecting") return `reconnexion ${LIVE.note}`;
    if (LIVE.status === "failed") return `flux indisponible (${LIVE.note}) : données statiques`;
    return LIVE.paused ? "flux en pause (onglet masqué)" : "";
  };
  const paintLive = () => { if (z.liveTag) { z.liveTag.textContent = liveText(); z.liveTag.className = "ck-live-st " + (LIVE.status === "live" ? "up" : LIVE.status === "failed" ? "warn" : "muted"); } };
  function onCandle(k) {
    const coin = asset()[1]; if (k.s !== coin) return;
    LIVE.last = { c: Number(k.c), at: Date.now() };
    for (const [key, c] of Object.entries(D.candles)) {
      const [cn, days] = key.split("|");
      if (cn === coin && c.step === H && c.pts?.length) c.pts = LiveFeed.mergeCandle(c.pts, k, Number(days) * DAY + H);
    }
    paintLive();
    // redessin limité : au plus toutes les 5 s, jamais pendant un survol de la frise (infobulle ouverte)
    if (App.cur === "cockpit" && !z.hover && Date.now() - LIVE.redraw > 5000) { LIVE.redraw = Date.now(); render(); }
  }
  function startLive() {
    if (typeof LiveFeed === "undefined") { LIVE.status = "failed"; LIVE.note = "module absent"; paintLive(); return; }
    LIVE.on = true; LIVE.paused = false;
    LIVE.feed ??= LiveFeed.create({ coin: asset()[1], onCandle, onStatus: (s) => {
      LIVE.status = s.status; LIVE.note = s.status === "reconnecting" ? `${s.retries}/5 dans ${Math.round(s.delay / 1000)} s` : s.reason || "";
      if (s.status === "failed") { LIVE.on = false; LIVE.feed = null; if (App.cur === "cockpit") render(); }
      paintLive(); } });
    LIVE.feed.setCoin(asset()[1]); LIVE.feed.start();
  }
  function stopLive(paused = false) { LIVE.feed?.stop(); LIVE.feed = null; LIVE.on = paused; LIVE.paused = paused; LIVE.status = "idle"; LIVE.last = null; paintLive(); }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
    if (document.hidden && LIVE.on && LIVE.feed) stopLive(true);
    else if (!document.hidden && LIVE.paused && App.cur === "cockpit") startLive();
  });

  async function loadPaper() {
    const b = base(); if (!b) return;
    const get = (f) => fetch(b + f + (App.PAGES ? "?t=" + Date.now() : ""), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    [D.lg, D.cv, D.sonar] = await Promise.all([get("leagues.json"), get("cross_venue_signals.json"), get("sonar.json")]); D.at = Date.now();
    render();
  }
  // bougies horaires Hyperliquid (cache 10 min par actif et par fenêtre) ; repli : clôtures journalières de la collecte.
  // Point : [début de la bougie, clôture, plus haut, plus bas, ouverture]
  async function loadCandles(coin, days) {
    const k = coin + "|" + days, c = D.candles[k];
    if (c && Date.now() - c.at < 10 * 60e3) return;
    const end = Date.now(), start = end - days * DAY;
    try {
      const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "1h", startTime: start, endTime: end } }) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const rows = (await r.json()).map((x) => [Number(x.t), Number(x.c), Number(x.h), Number(x.l), Number(x.o)]).filter((p) => p[1] > 0);
      if (rows.length < 12) throw new Error("trop peu de bougies");
      D.candles[k] = { at: Date.now(), pts: rows, step: H, src: "Hyperliquid · bougies 1 h" };
    } catch (e) {
      const st = App.S?.x?.candles?.stats?.[coin], at = App.S?.x?.candles?.at;
      const s2 = (st?.spark || []).slice(-Math.max(days + 1, 2));
      D.candles[k] = s2.length >= 2 ? { at: Date.now(), step: DAY, asof: at, pts: s2.map((v, i) => [Math.floor(at / DAY) * DAY - (s2.length - 1 - i) * DAY, v, v, v, v]), src: `clôtures journalières de la collecte (bougies horaires indisponibles : ${e.message})` }
        : { at: Date.now(), pts: [], src: "aucun cours disponible" };
    }
    if (App.cur === "cockpit") render();
  }

  /* ---------- bandeau ---------- */
  const d3Entries = () => (D.lg?.entries || []).filter((e) => e.division === "D3");
  function tile(label, omegaKey, value, sub, tone) {
    return h("div", { class: "ck-tile" }, h("div", { class: "l" }, label, Greek.omega(omegaKey)), h("div", { class: "v " + (tone || "") + (typeof value === "string" && !/\d|^[—–]$/.test(value) ? " txt" : "") }, value), sub ? h("div", { class: "s" }, sub) : null);
  }
  function band(S) {
    const rg = D.lg?.regime || null;
    const traps = D.cv?.dionysos?.traps || {}, ph = (c) => traps[c] ? `${c} ${PHASE[traps[c].phase]?.[0] || traps[c].phase} · ${f2(traps[c].intensity)}` : null;
    const main = traps.BTC || traps.ETH, phTone = main ? PHASE[main.phase]?.[1] : "";
    const g = S?.gIndex ?? null;
    const d3 = d3Entries(), m = d3.map((e) => e.d2?.metrics || {}), avg = (f) => (m.length ? m.reduce((a, x) => a + (f(x) ?? 0), 0) / m.length : null);
    const ret = avg((x) => x.totalReturn), pf = avg((x) => x.profitFactor);
    return h("div", { class: "ck-band" },
      tile("Marché", "regime", rg?.regime ? h("span", { class: "txt", title: rg.regime }, REGIME_LBL[rg.regime] || rg.regime) : "—", rg?.at ? `posé le ${hhmm(Date.parse(rg.at))}` : base() ? "lecture de leagues.json…" : "visible en ligne"),
      tile("Carnets d'ordres", "phase", main ? (PHASE[main.phase]?.[0] || main.phase) : "—", [ph("BTC"), ph("ETH")].filter(Boolean).join(" · ") || "écologie des carnets non publiée", phTone),
      tile("Positionnement des grands comptes", "gindex", g == null ? "—" : sp(g, 0), g == null ? "" : label(g), toneOf(g ?? 0)),
      tile("Performance D3", "d3perf", ret == null ? "—" : sp(ret), d3.length ? `${d3.length} en D3 · PF moyen ${f2(pf)}` : "aucune stratégie retenue", ret > 0 ? "up" : ret < 0 ? "down" : ""));
  }

  /* ---------- catalyseurs et impact observé ---------- */
  // dernière clôture connue avant l'instant T (bougie terminée) ; null si T dépasse le dernier cours connu
  // (repli journalier : la dernière bougie est encore ouverte à l'heure de la collecte, asof)
  function closeBefore(c, T) {
    const P = c.pts; let best = null;
    if (T > (c.asof ?? Date.now())) return null;
    for (const p of P) { if (p[0] + c.step <= T) best = p[1]; else break; }
    return T > P.at(-1)[0] + c.step ? null : best;
  }
  function impact(c, t) {
    if (!c?.pts?.length) return {};
    const b = closeBefore(c, t + 1) ?? c.pts[0][4], at = (dt) => { const v = closeBefore(c, t + dt); return v != null && b ? v / b - 1 : null; };
    return { base: b, r1: c.step <= H ? at(H) : null, r4: c.step <= H ? at(4 * H) : null, r24: at(DAY) };
  }
  const catalysts = (S, key, t0, t1) => (Array.isArray(S?.catalysts) ? S.catalysts : []).filter((e) => e.assets?.includes(key) && e.t >= t0 && e.t <= t1);
  const upcoming = (S, key) => (Array.isArray(S?.catalysts) ? S.catalysts : []).filter((e) => e.layer === "macro" && e.kind === "calendar" && e.assets?.includes(key) && e.t > Date.now()).sort((a, b) => a.t - b.t).slice(0, 3);
  const impTxt = (im) => [["1 h", im.r1], ["4 h", im.r4], ["24 h", im.r24]].filter(([, v]) => v !== undefined).map(([l, v]) => h("span", { class: "ck-imp " + (v == null ? "muted" : v > 0 ? "up" : v < 0 ? "down" : "") }, `+${l} ${v == null ? "à venir" : sp(v, 2)}`));
  function detailRows(e) {
    const x = [];
    if (e.layer === "whales") x.push(`${usd(Math.abs(e.delta || 0))}${e.flow ? " · " + e.flow : e.side ? " · " + (e.side === "long" ? "acheteur" : "vendeur") : ""}`);
    if (e.kind === "cftc") x.push(`net spéculatif ${e.net == null ? "—" : sp(e.net)} de l'open interest${e.chg != null ? ` · ${sp(e.chg)} sur la semaine` : ""}`,
      // bi-temporel : repère posé à la publication (available_ts = e.t), date d'arrêté des positions (event_ts) rappelée ici
      Number.isFinite(e.event_ts) ? `positions arrêtées au ${dday(e.event_ts)} · publiées le ${hhmm(e.t)} : repère et variations comptés depuis la publication` : "publié le vendredi suivant l'arrêté du mardi");
    if (e.kind === "calendar") x.push(e.actual ? `publié ${e.actual} (prévu ${e.forecast || "—"}, précédent ${e.previous || "—"})` : `prévu ${e.forecast || "—"} · précédent ${e.previous || "—"}`);
    if (e.themes?.length) x.push("thèmes : " + e.themes.join(", "));
    return x;
  }
  // sources agrégées d'un repère regroupé (clusterNews) : autres titres que le premier
  const others = (e) => (Array.isArray(e.sources) ? e.sources.length - 1 : 0);
  function tipRows(e, c, lbl) {
    const im = impact(c, e.t), el = Ch.el, n = others(e);
    return [el("b", {}, e.title), el("div", { class: "muted" }, `${hhmm(e.t)} · ${LBL[e.layer]} · ${e.src || ""}${n ? ` · + ${n} source(s) agrégée(s), cliquer pour la liste` : ""}`), ...detailRows(e).map((t) => el("div", {}, t)),
      el("div", {}, `${lbl} après : ` + [["1 h", im.r1], ["4 h", im.r4], ["24 h", im.r24]].filter(([, v]) => v !== undefined).map(([l, v]) => `+${l} ${v == null ? "à venir" : sp(v, 2)}`).join(" · "))];
  }

  /* ---------- frise ---------- */
  function chart(S) {
    const { days, layers: L } = ui.cockpit, [key, coin, lbl] = asset(), c = D.candles[coin + "|" + days];
    const host = h("div", { class: "ck-chart", onpointerenter: () => { z.hover = true; }, onpointerleave: () => { z.hover = false; } }), legend = h("div", { class: "ck-legend" });
    if (!c) { host.append(empty("Chargement des bougies horaires…")); return { host, legend, list: [] }; }
    if (c.pts.length < 2) { host.append(empty("Aucun cours disponible pour " + lbl + ".")); return { host, legend, list: [] }; }
    const el = Ch.el, P = c.pts, t0 = P[0][0], t1 = Math.max(P.at(-1)[0] + c.step, Date.now() - H);
    const W = Math.max(280, z.chartW || 900), HH = W < 640 ? 340 : 442, m = { l: 8, r: 58, t: 14, b: 146 };   // m.b : axe des dates puis trois couloirs d'événements
    const all = catalysts(S, key, t0, t1), list = all.filter((e) => L[e.layer]);
    let lo = Math.min(...P.map((p) => p[1])), hi = Math.max(...P.map((p) => p[1]));   // clôtures : une mèche de liquidation n'écrase pas la courbe
    const span = hi - lo || hi * 0.01; lo -= span * 0.05; hi += span * 0.05;
    const X = (t) => m.l + ((t - t0) / (t1 - t0 || 1)) * (W - m.l - m.r), Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (HH - m.t - m.b);
    const svg = el("svg", { class: "chart", viewBox: `0 0 ${W} ${HH}`, height: HH, role: "img", "aria-label": `Cours horaire de ${lbl} sur ${days} jours et ${list.length} catalyseurs` });
    const g = el("g", { class: "grid" });
    for (const v of d3.ticks(lo, hi, W < 640 ? 4 : 5)) g.append(el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }), el("text", { x: W - m.r + 7, y: Y(v) + 3 }, px(v)));
    const nT = W < 640 ? 3 : 6;
    for (let i = 0; i <= nT; i++) { const t = t0 + ((t1 - t0) * i) / nT; g.append(el("text", { x: X(t), y: HH - m.b + 16, "text-anchor": i === 0 ? "start" : i === nT ? "end" : "middle" }, days > 3 ? dday(t) : hhmm(t))); }
    svg.append(g);
    // curseur : prix et heure au survol (sous les repères, pour qu'ils restent cliquables)
    const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: HH - m.t - m.b, fill: "transparent" });
    const cross = el("line", { y1: m.t, y2: HH - m.b, stroke: "var(--muted)", opacity: 0, "pointer-events": "none" }), dot = el("circle", { r: 3.5, fill: "var(--fg)", opacity: 0, "pointer-events": "none" });
    hit.addEventListener("pointermove", (e) => {
      const rb = svg.getBoundingClientRect(), xx = ((e.clientX - rb.left) / rb.width) * W, t = t0 + ((xx - m.l) / (W - m.l - m.r)) * (t1 - t0);
      const p = P.reduce((a, q) => (Math.abs(q[0] - t) < Math.abs(a[0] - t) ? q : a), P[0]);
      cross.setAttribute("x1", X(p[0])); cross.setAttribute("x2", X(p[0])); cross.setAttribute("opacity", 0.4); dot.setAttribute("cx", X(p[0])); dot.setAttribute("cy", Y(p[1])); dot.setAttribute("opacity", 1);
      Ch.showTip(e, [el("b", {}, hhmm(p[0])), el("div", {}, `${lbl} ${px(p[1])}`)]);
    });
    hit.addEventListener("pointerleave", () => { cross.setAttribute("opacity", 0); dot.setAttribute("opacity", 0); Ch.hideTip(); });
    svg.append(hit);
    const tipOn = (node, e) => { const rows = () => tipRows(e, c, lbl); node.addEventListener("pointerenter", (ev) => Ch.showTip(ev, rows())); node.addEventListener("pointermove", (ev) => Ch.showTip(ev, rows())); node.addEventListener("pointerleave", Ch.hideTip);
      node.addEventListener("click", (ev) => { ev.stopPropagation(); select(e); }); marks.push({ t: e.t, id: e.id, node }); node.setAttribute("role", "button"); node.setAttribute("aria-label", `${LBL[e.layer]} : ${e.title}${others(e) ? ` (+ ${others(e)} source${others(e) > 1 ? "s" : ""})` : ""}`);
      node.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); select(e); } }); return node; };
    const LANE = { news: HH - 92, whales: HH - 52, macro: HH - 14 }, marks = [];   // ligne de base de chaque couloir
    for (const [k, l] of [["news", "Actualités"], ["whales", "Comptes"], ["macro", "Macro"]]) if (L[k]) g.append(el("line", { class: "ck-lane", x1: m.l, x2: W - m.r, y1: LANE[k] + 7, y2: LANE[k] + 7 }), ...(W < 640 ? [] : [el("text", { x: W - m.r + 7, y: LANE[k] + 3, class: "ck-lane-t" }, l)]));
    // Macro & CFTC : repères verticaux et carré dans leur couloir
    for (const e of list.filter((x) => x.layer === "macro")) {
      const x = X(e.t), on = z.sel === e.id, cftc = e.kind === "cftc";
      svg.append(tipOn(el("g", { class: "ck-mk" + (on ? " on" : "") }, el("line", { x1: x, x2: x, y1: m.t, y2: HH - m.b, stroke: COL.macro, "stroke-dasharray": cftc ? "1 4" : "3 4", opacity: on ? 0.95 : 0.4 }),
        el("rect", { x: x - 4, y: LANE.macro - 4, width: 8, height: 8, rx: cftc ? 4 : 1, fill: COL.macro, stroke: on ? "var(--fg)" : "none" })), e));
    }
    // SONAR : bascules confirmées de β̂ (repère vertical, triangle en haut du cadre)
    if (sonarOn()) for (const s of SonarCore.shifts(D.sonar, key, t0, t1)) {
      const x = X(s.t), col = s.dir < 0 ? Ch.C.down : Ch.C.up, y = m.t + 1, tri = s.dir < 0 ? `M${x - 5},${y} L${x + 5},${y} L${x},${y + 8} Z` : `M${x - 5},${y + 8} L${x + 5},${y + 8} L${x},${y} Z`;
      const node = el("g", { class: "ck-mk ck-sonar-mk", tabindex: "0", role: "img", "aria-label": `SONAR, ${hhmm(s.t)} : ${s.label}` },
        el("line", { x1: x, x2: x, y1: m.t, y2: HH - m.b, stroke: col, "stroke-dasharray": "6 3", opacity: 0.55 }), el("path", { d: tri, fill: col, stroke: "var(--panel)" }));
      const rows = () => [el("b", {}, "Tension de queue SONAR"), el("div", {}, `${hhmm(s.t)} · bascule confirmée : ${s.label}`),
        el("div", {}, `β̂ ${f2(s.beta)} · z ${f2(s.z)} · NIS ${f2(s.nis)} · ${s.rungs ?? "—"} barreaux`), el("div", { class: "muted" }, "deux relevés concordants hors de la bande NIS 9 : changement de pente retenu")];
      node.addEventListener("pointerenter", (ev) => Ch.showTip(ev, rows())); node.addEventListener("pointermove", (ev) => Ch.showTip(ev, rows())); node.addEventListener("pointerleave", Ch.hideTip);
      svg.append(node);
    }
    // cours
    const d = P.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" ");
    svg.append(el("path", { d: d + ` L${X(P.at(-1)[0]).toFixed(1)},${HH - m.b} L${X(P[0][0]).toFixed(1)},${HH - m.b} Z`, fill: "var(--fg)", opacity: 0.035, "pointer-events": "none" }),
      el("path", { d, fill: "none", stroke: "var(--fg)", "stroke-width": 1.5, "stroke-linejoin": "round", "pointer-events": "none" }));
    // Actualités et grands comptes : piles par tranche de 9 px, 3 repères visibles au plus, posées sur la base de leur couloir
    for (const layer of ["news", "whales"]) {
      const evs = list.filter((x) => x.layer === layer).sort((a, b) => a.t - b.t), piles = new Map(), more = [];
      for (const e of evs) { const k = Math.round(X(e.t) / 9); if (!piles.has(k)) piles.set(k, []); piles.get(k).push(e); }
      for (const pile of piles.values()) {
        const x = X(pile[0].t);
        pile.slice(0, 3).forEach((e, i) => {
          const y = LANE[layer] - i * 7.5, on = z.sel === e.id, r = layer === "whales" ? Math.min(4.6, 2.6 + Math.log10(Math.abs(e.delta || 1e6) / 1e6 + 1) * 1.8) : e.hot || others(e) ? 3.8 : 2.8;
          const shape = layer === "whales" ? el("path", { d: `M${x},${y - r} L${x + r},${y} L${x},${y + r} L${x - r},${y} Z`, fill: COL.whales, stroke: on ? "var(--fg)" : "none", "stroke-width": 1.6 })
            : el("circle", { cx: x, cy: y, r, fill: COL.news, stroke: on ? "var(--fg)" : "none", "stroke-width": 1.6 });
          svg.append(tipOn(el("g", { class: "ck-mk" + (on ? " on" : "") }, on ? el("line", { x1: x, x2: x, y1: m.t, y2: y, stroke: COL[layer], opacity: 0.7, "pointer-events": "none" }) : null, el("rect", { x: x - 4.5, y: y - 3.75, width: 9, height: 7.5, fill: "transparent" }), shape), e));
        });
        if (pile.length > 3) more.push([x, pile.length - 3]);
      }
      // compteurs voisins (moins de 28 px) réunis en un seul, pour rester lisibles
      const groups = []; for (const [x, n] of more.sort((a, b) => a[0] - b[0])) { const g0 = groups.at(-1); g0 && x - g0.to < 28 && x - g0.from < 60 ? (g0.to = x, g0.n += n) : groups.push({ from: x, to: x, n }); }
      for (const q of groups) { const x = (q.from + q.to) / 2; svg.append(el("text", { x, y: LANE[layer] - 22, fill: COL[layer], "text-anchor": x > W - m.r - 14 ? "end" : "middle", class: "ck-more" }, "+" + q.n)); }
    }
    // clavier : un seul arrêt de tabulation pour tous les repères, puis flèches gauche et droite dans l'ordre du temps
    marks.sort((a, b) => a.t - b.t).forEach((k, i) => k.node.setAttribute("tabindex", (z.sel ? k.id === z.sel : i === marks.length - 1) ? "0" : "-1"));
    svg.addEventListener("keydown", (ev) => { const i = marks.findIndex((k) => k.node === document.activeElement), n = marks[i + ({ ArrowLeft: -1, ArrowRight: 1 }[ev.key] || 0)]; if (i < 0 || !n || n === marks[i]) return; ev.preventDefault(); marks[i].node.setAttribute("tabindex", "-1"); n.node.setAttribute("tabindex", "0"); n.node.focus(); });
    svg.append(cross, dot);
    host.append(svg);
    legend.append(h("span", { class: "muted" }, c.src));
    if (sonarOn()) { const n = SonarCore.shifts(D.sonar, key, t0, t1).length; legend.append(h("span", {}, h("i", { class: "ck-sw", style: `background:${Ch.C.down}` }), `Tension de queue SONAR : ${n} bascule${n > 1 ? "s" : ""} confirmée${n > 1 ? "s" : ""}`)); }
    if (!Array.isArray(S?.catalysts)) legend.append(h("span", { class: "warn" }, "historique des catalyseurs pas encore publié par la collecte"));
    else { const old = S.catalysts.length ? Math.min(...S.catalysts.map((e) => e.t)) : null; if (old && old > t0 + DAY) legend.append(h("span", {}, `historique gardé depuis le ${dday(old)}`)); }
    const up = upcoming(S, key);
    if (up.length) legend.append(h("span", {}, "à venir : " + up.map((e) => `${e.title} (${hhmm(e.t)})`).join(" · ")));
    return { host, legend, list, c, lbl, count: Object.fromEntries(LAYERS.map(([k]) => [k, all.filter((e) => e.layer === k).length])) };
  }

  // détail d'un catalyseur choisi (clic sur un repère ou une ligne du fil)
  function select(e) { z.sel = z.sel === e.id ? null : e.id; render(); }
  function detail(R) {
    const e = R.list.find((x) => x.id === z.sel);
    if (!e) return null;
    const im = impact(R.c, e.t);
    return h("div", { class: "ck-detail", style: `border-left-color:${COL[e.layer]}` },
      h("div", { class: "ck-dh" }, h("span", { class: "chip neutral" }, LBL[e.layer]), h("span", { class: "muted mono" }, hhmm(e.t)), h("span", { class: "muted" }, e.src || ""),
        h("button", { type: "button", class: "btn", style: "margin-left:auto", onclick: () => { z.sel = null; render(); } }, "Fermer")),
      h("p", { class: "ck-dt" }, e.title), ...detailRows(e).map((t) => h("p", { class: "muted", style: "margin:2px 0" }, t)),
      others(e) ? h("div", { class: "ck-srcs" }, h("div", { class: "muted", style: "margin:6px 0 2px" }, `${e.sources.length} sources agrégées (même nouvelle à ±90 min, mêmes actifs) · variations calculées depuis la première, ${hhmm(e.t)}`),
        h("ul", { style: "margin:0;padding-left:18px" }, ...e.sources.map((x) => h("li", {}, h("span", { class: "mono muted" }, hhmm(x.t)), " · ", h("b", {}, x.src || "—"), " · ",
          x.url ? h("a", { href: x.url, target: "_blank", rel: "noopener noreferrer" }, x.title) : x.title)))) : null,
      h("div", { class: "ck-dimp" }, h("span", { class: "muted" }, `${R.lbl} ${im.base ? "à " + px(im.base) + " avant l'événement" : ""} → `), ...impTxt(im)),
      h("div", { class: "ck-dimp" }, h("span", { class: "muted" }, "Actifs indexés : "), ...e.assets.map((a) => { const A = ASSETS.find((x) => x[0] === a); return A ? h("button", { type: "button", class: "btn" + (a === ui.cockpit.asset ? " on" : ""), onclick: () => setUi({ asset: a }) }, A[2]) : null; }),
        e.url ? h("a", { href: e.url, target: "_blank", rel: "noopener noreferrer", style: "margin-left:auto" }, "Ouvrir la source ↗") : null));
  }
  // fil chronologique des catalyseurs de la fenêtre (le récit de la frise, du plus récent au plus ancien)
  function feed(R) {
    if (!R.list.length) return empty(Array.isArray(App.S?.catalysts) ? "Aucun catalyseur sur cet actif dans la fenêtre pour les calques affichés." : "La collecte n'a pas encore publié d'historique de catalyseurs.");
    const rows = [...R.list].sort((a, b) => b.t - a.t).slice(0, 60).map((e) => {
      const im = impact(R.c, e.t), cell = (v) => h("td", { class: "num " + (v == null ? "muted" : v > 0 ? "up" : v < 0 ? "down" : "") }, v === undefined ? "—" : v == null ? "à venir" : sp(v, 2));
      return h("tr", { class: "ck-row" + (z.sel === e.id ? " on" : ""), tabindex: "0", onclick: () => select(e), onkeydown: (ev) => { if (ev.key === "Enter") select(e); } },
        h("td", { class: "mono muted", style: "white-space:nowrap" }, hhmm(e.t)), h("td", {}, h("i", { class: "ck-sw", style: `background:${COL[e.layer]}` })),
        h("td", {}, h("span", { class: "ck-ft" }, e.title), h("span", { class: "sub2" }, [e.src, others(e) ? `+ ${others(e)} source(s)` : null, e.layer === "whales" && e.delta ? usd(Math.abs(e.delta)) : null].filter(Boolean).join(" · "))),
        cell(im.r4), cell(im.r24));
    });
    return h("div", { class: "scroll ck-feed" }, h("table", {}, h("thead", {}, h("tr", {}, ["Heure", "", "Catalyseur", "+4 h", "+24 h"].map((t, i) => h("th", { scope: "col", class: i > 2 ? "num" : null }, t)))), h("tbody", {}, rows)));
  }

  // calque SONAR : actif seulement si le fichier suit l'actif affiché (barrières basses BTC et ETH)
  const sonarAvail = () => typeof SonarCore !== "undefined" && SonarCore.tracks(D.sonar, asset()[0]);
  const sonarOn = () => !!ui.cockpit.sonar && sonarAvail();
  function sonarButton() {
    const ok = sonarAvail(), on = sonarOn();
    return h("button", { type: "button", class: "btn ck-sonar" + (on ? " on" : ""), "aria-pressed": String(on), disabled: ok ? null : true,
      title: ok ? "Bascules confirmées de la pente β̂ des barrières basses Polymarket (filtre OU-Kalman, double confirmation NIS)" : D.sonar ? "SONAR ne suit que les barrières basses de Bitcoin et d'Ether" : "Données SONAR pas encore publiées",
      onclick: () => { ui.cockpit.sonar = !ui.cockpit.sonar; save(); render(); } }, "Tension de queue SONAR");
  }
  function setUi(patch) { Object.assign(ui.cockpit, patch); save(); z.sel = null; LIVE.last = null; if (LIVE.feed) LIVE.feed.setCoin(asset()[1]); render(); loadCandles(asset()[1], ui.cockpit.days); }
  function tools(R) {
    const s = ui.cockpit, bar = h("div", { class: "ck-tools" });
    const sel = choice(ASSETS.map(([k, , l]) => [k, l]), { value: s.asset, label: "Actif", onchange: (v) => setUi({ asset: v }) });
    sel.classList.add("ck-assets");
    const nativeAsset=h("select",{class:"ck-asset-mobile","aria-label":"Actif du graphique",onchange:e=>setUi({asset:e.target.value})},...ASSETS.map(([k,,l])=>h("option",{value:k,selected:s.asset===k?true:null},l)));
    const labelShort={news:"Actu.",whales:"Comptes",macro:"Macro"};
    bar.append(sel,nativeAsset,
      h("div", { class: "seg ck-ranges",role:"group","aria-label":"Période du graphique" }, ...RANGES.map(([d, l]) => h("button", { type: "button", "aria-pressed": String(s.days === d), onclick: () => setUi({ days: d }) }, l))),
      h("div", { class: "seg ck-layers", role: "group", "aria-label": "Calques" }, ...LAYERS.map(([k, l, col]) => h("button", { type: "button", "aria-label":l, title:l, "aria-pressed": String(!!s.layers[k]),
        onclick: () => { s.layers = { ...s.layers, [k]: !s.layers[k] }; save(); render(); } }, h("i", { class: "ck-sw", style: `background:${col}` }), h("span",{class:"ck-layer-label"},l),h("span",{class:"ck-layer-short","aria-hidden":"true"},labelShort[k]), R.count ? h("b", {}, String(R.count[k])) : null))),
      h("span", { class: "ck-sonar-wrap" }, sonarButton(), Greek.omega("sonar_kalman")),
      h("button", { type: "button", class: "btn ck-live" + (LIVE.on ? " on" : ""), "aria-pressed": String(LIVE.on),
        title: "Cours et bougie en cours en direct par le WebSocket public d'Hyperliquid (désactivé par défaut)",
        onclick: () => { LIVE.on ? stopLive() : startLive(); render(); } }, LIVE.on ? "Flux live : actif" : "Flux live"));
    z.liveTag = h("span", { class: "ck-live-st", role: "status", "aria-live": "polite" }); paintLive();
    bar.append(z.liveTag);
    return bar;
  }

  function render() {
    if (!z.box) return;
    const S = App.S; z.seen = S?.updatedAt; z.drawn = Date.now();
    z.chartW = z.main.clientWidth ? z.main.clientWidth - 34 : z.chartW;
    const R = chart(S), [, , lbl] = asset();
    z.band.replaceChildren(band(S));
    z.main.replaceChildren(...[
      panel(["Cours et catalyseurs", Greek.omega("chart")], { sub: `${lbl} · ${ui.cockpit.days} jours · heure de Paris · survolez ou cliquez un repère`, tools: tools(R) }, R.host, R.legend, R.c ? detail(R) : null),
      R.c ? panel(["Fil des catalyseurs", Greek.omega("catalysts")], { sub: `${R.list.length} sur ${lbl} dans la fenêtre · variation du cours 4 h et 24 h après` }, feed(R)) : null].filter(Boolean));
  }
  return {
    title: () => ["Cockpit"],
    sub: "Régime de marché, état des carnets, positionnement et performance D3 ; cours annoté des actualités, des flux et des publications macroéconomiques.",
    init(box) {
      z.box = h("div", { class: "ck", style: "display:flex;flex-direction:column;gap:var(--gap)" }); z.band = h("div"); z.main = h("div", { class: "ck-col" }); z.box.append(h("div", { id: "ck-proofs" }), z.band, h("div", { class: "ck-grid" }, z.main, h("aside", { class: "ck-side", id: "ck-side", "aria-label": "État de la recherche" }))); box.append(z.box);
      let rt = 0; new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { const w = z.main.clientWidth - 34; if (Math.abs(w - (z.chartW || 0)) > 24 && App.cur === "cockpit") render(); }, 150); }).observe(z.main);
      render(); loadPaper(); loadCandles(asset()[1], ui.cockpit.days);
    },
    // le direct met l'état à jour toutes les quelques secondes : on ne redessine que si les analyses ont changé (ou chaque minute),
    // pour ne pas couper une infobulle ni une bulle Ω ouverte
    // fermeture propre du flux en quittant le Cockpit
    leave() { if (LIVE.on || LIVE.feed) { stopLive(); render(); } z.hover = false; },   // redessin : le bouton revient à « Flux live » pour le retour
    update(S) {
      if (Date.now() - D.at > 5 * 60e3) loadPaper(); loadCandles(asset()[1], ui.cockpit.days);
      if (S?.updatedAt !== z.seen || Date.now() - (z.drawn || 0) > 60e3) render();
    },
  };
})();
