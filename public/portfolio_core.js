"use strict";
/* Moteur du portefeuille manuel (onglet « Mon Portefeuille ») : 10 000 $ virtuels, aucune règle forcée.
   Script autonome, sans dépendance : chargé par la page (globalThis.ManualBook) et importable par les tests Node.
   Modèle :
   - marge isolée par position : marge engagée (en $ ou en % de l'équité) × levier (1× à 20×) = notionnel ; quantité =
     notionnel / prix d'entrée ; frais taker Hyperliquid 0,035 % par côté (Polymarket : 0) ;
   - Polymarket : cote d'une issue entre 0 et 1, levier 1× (pas de levier sur la plateforme), pas de liquidation ;
   - liquidation (Hyperliquid) quand la perte atteint 90 % de la marge : position fermée au prix de liquidation, perte
     plafonnée à la marge (marge isolée) ;
   - stop-loss / take-profit facultatifs, vérifiés à chaque relevé de prix (ouverture de l'onglet, toutes les 15 min,
     bouton « Actualiser ») : exécution au niveau du stop ou de l'objectif ;
   - journal des trades clos : PnL $, PnL % (sur la marge), durée, drawdown maximal subi (pire PnL latent / marge).
   Comparaison : séries de rendement, drawdown maximal, rendement pendant les phases de baisse de BTC (crashTable). */
(function (root) {
  const FEE = { hl: 0.00035, pm: 0 }, LIQ_LOSS = 0.9, MAX_LEV = 20, CURVE_GAP = 10 * 60e3, CURVE_MAX = 3000, VERSION = 1;
  const iso = (t) => new Date(t).toISOString();
  const r2 = (x) => Math.round(x * 100) / 100;
  const dirOf = (side) => (side === "short" ? -1 : 1);
  const upnl = (p, mark) => dirOf(p.side) * p.qty * ((mark ?? p.lastMark ?? p.entry) - p.entry);
  let seq = 0;
  const uid = (now) => `m${Number(now).toString(36)}${(seq++).toString(36)}`;

  function newBook(capital = 10_000, now = Date.now()) {
    return { version: VERSION, capital, cash: capital, positions: [], closed: [], log: [], curve: [[now, capital]], createdAt: iso(now), updatedAt: iso(now) };
  }
  const equityOf = (b, marks = {}) => b.cash + b.positions.reduce((a, p) => a + p.margin + upnl(p, marks[p.key]), 0);
  const liqPrice = (p) => (p.venue === "pm" ? null : p.entry * (1 - dirOf(p.side) * LIQ_LOSS / p.lev));
  const note = (b, now, msg) => { b.log.unshift({ at: iso(now), msg }); b.log = b.log.slice(0, 200); };
  const touch = (b, now) => { b.updatedAt = iso(now); };
  const fail = (error) => ({ ok: false, error });

  // req : { key, venue: "hl" | "pm", name, side: "long" | "short", lev, amount, unit: "usd" | "pct", stop?, tp?, notes?, meta? }
  function open(b, req, mark, now = Date.now()) {
    const venue = req.venue === "pm" ? "pm" : "hl", side = req.side === "short" ? "short" : "long";
    const lev = venue === "pm" ? 1 : Math.round(Number(req.lev) || 1);
    if (!(mark > 0)) return fail("prix indisponible");
    if (lev < 1 || lev > MAX_LEV) return fail(`levier de 1× à ${MAX_LEV}×`);
    const eq = equityOf(b, { [req.key]: mark }), amt = Number(req.amount);
    const margin = req.unit === "pct" ? (eq * amt) / 100 : amt;
    if (!(margin > 0)) return fail("montant à engager > 0");
    const notional = margin * lev, fee = notional * FEE[venue];
    if (margin + fee > b.cash + 1e-9) return fail(`liquidités insuffisantes (${r2(b.cash)} $ disponibles)`);
    const stop = req.stop > 0 ? Number(req.stop) : null, tp = req.tp > 0 ? Number(req.tp) : null;
    if (stop != null && (side === "long" ? stop >= mark : stop <= mark)) return fail("stop du mauvais côté du prix");
    if (tp != null && (side === "long" ? tp <= mark : tp >= mark)) return fail("objectif du mauvais côté du prix");
    const p = { id: uid(now), key: req.key, venue, name: req.name || req.key, side, lev, entry: mark, qty: notional / mark, margin, fee, stop, tp, notes: req.notes || "",
      openedAt: iso(now), lastMark: mark, worst: 0, best: 0, meta: req.meta || null, adds: 0 };
    b.cash -= margin + fee; b.positions.push(p);
    note(b, now, `ouverture ${side.toUpperCase()} ${p.name} ${lev}× : marge ${r2(margin)} $, notionnel ${r2(notional)} $ à ${mark}`);
    touch(b, now);
    return { ok: true, position: p };
  }

  // renfort : marge supplémentaire au même levier, prix d'entrée moyen pondéré
  function add(b, id, amountUsd, mark, now = Date.now()) {
    const p = b.positions.find((x) => x.id === id);
    if (!p) return fail("position introuvable");
    const m = Number(amountUsd);
    if (!(m > 0) || !(mark > 0)) return fail("montant et prix > 0");
    const q = (m * p.lev) / mark, fee = q * mark * FEE[p.venue];
    if (m + fee > b.cash + 1e-9) return fail(`liquidités insuffisantes (${r2(b.cash)} $ disponibles)`);
    p.entry = (p.entry * p.qty + mark * q) / (p.qty + q); p.qty += q; p.margin += m; p.fee += fee; p.adds++; p.lastMark = mark;
    b.cash -= m + fee;
    note(b, now, `renfort ${p.name} : +${r2(m)} $ de marge à ${mark}, entrée moyenne ${r2(p.entry)}`);
    touch(b, now);
    return { ok: true, position: p };
  }

  // clôture partielle (fraction 0 à 1) ou totale au prix px
  function reduce(b, id, fraction, px, now = Date.now(), reason = "manuelle") {
    const p = b.positions.find((x) => x.id === id);
    if (!p) return fail("position introuvable");
    const f = Math.min(1, Math.max(0, Number(fraction)));
    if (!(f > 0) || !(px > 0)) return fail("fraction et prix > 0");
    const q = p.qty * f, gross = dirOf(p.side) * q * (px - p.entry), feeOut = q * px * FEE[p.venue], feeIn = p.fee * f, m = p.margin * f;
    // marge isolée : la perte ne dépasse jamais la marge engagée
    const realized = Math.max(-m, gross) - feeOut;
    b.cash += m + realized;
    const pnl = realized - feeIn, openedAt = Date.parse(p.openedAt);
    b.closed.unshift({ id: `${p.id}-${b.closed.length + 1}`, posId: p.id, key: p.key, venue: p.venue, name: p.name, side: p.side, lev: p.lev, entry: p.entry, exit: px, qty: q, margin: m,
      pnl: r2(pnl), pnlPct: m > 0 ? pnl / m : 0, openedAt: p.openedAt, closedAt: iso(now), durationH: Math.round(((now - openedAt) / 3600e3) * 10) / 10, maxDD: p.worst, reason, partial: f < 0.9999, notes: p.notes });
    if (f >= 0.9999) b.positions = b.positions.filter((x) => x.id !== id);
    else { p.qty -= q; p.margin -= m; p.fee -= feeIn; }
    note(b, now, `${f >= 0.9999 ? "clôture" : `réduction ${Math.round(f * 100)} %`} ${p.name} à ${px} (${reason}) : ${pnl >= 0 ? "+" : ""}${r2(pnl)} $`);
    touch(b, now);
    return { ok: true, pnl };
  }

  function setStops(b, id, { stop = null, tp = null } = {}, now = Date.now()) {
    const p = b.positions.find((x) => x.id === id);
    if (!p) return fail("position introuvable");
    const s = stop > 0 ? Number(stop) : null, t = tp > 0 ? Number(tp) : null, m = p.lastMark ?? p.entry;
    if (s != null && (p.side === "long" ? s >= m : s <= m)) return fail("stop du mauvais côté du prix");
    if (t != null && (p.side === "long" ? t <= m : t >= m)) return fail("objectif du mauvais côté du prix");
    p.stop = s; p.tp = t; touch(b, now);
    return { ok: true };
  }
  function setNotes(b, id, notes, now = Date.now()) {
    const p = b.positions.find((x) => x.id === id);
    if (!p) return fail("position introuvable");
    p.notes = String(notes || "").slice(0, 2000); touch(b, now);
    return { ok: true };
  }

  // Relevé de prix : PnL latent, pire / meilleur PnL subi, liquidation, stops et objectifs ; point de courbe (10 min).
  // marks : { clé → prix }. → { closed: [motifs] }
  function markAll(b, marks = {}, now = Date.now()) {
    const out = [];
    for (const p of [...b.positions]) {
      const m = marks[p.key];
      if (!(m > 0)) continue;
      p.lastMark = m;
      const u = upnl(p, m) / p.margin;
      p.worst = Math.min(p.worst, u); p.best = Math.max(p.best, u);
      const lp = liqPrice(p), d = dirOf(p.side);
      if (lp != null && (d > 0 ? m <= lp : m >= lp)) { reduce(b, p.id, 1, lp, now, "liquidation"); out.push({ id: p.id, reason: "liquidation" }); continue; }
      if (p.stop != null && (d > 0 ? m <= p.stop : m >= p.stop)) { reduce(b, p.id, 1, p.stop, now, "stop-loss"); out.push({ id: p.id, reason: "stop-loss" }); continue; }
      if (p.tp != null && (d > 0 ? m >= p.tp : m <= p.tp)) { reduce(b, p.id, 1, p.tp, now, "take-profit"); out.push({ id: p.id, reason: "take-profit" }); }
    }
    const eq = equityOf(b, marks), last = b.curve.at(-1);
    if (!last || now - last[0] >= CURVE_GAP || out.length) b.curve.push([now, r2(eq)]); else last[1] = r2(eq);
    if (b.curve.length > CURVE_MAX) b.curve.splice(0, b.curve.length - CURVE_MAX);
    b.markedAt = iso(now);
    return { closed: out, equity: eq };
  }

  /* ---------- statistiques et comparaison ---------- */
  const returnsOf = (pts) => { const e0 = pts[0]?.[1]; return e0 > 0 ? pts.map(([t, v]) => [t, v / e0 - 1]) : []; };
  function maxDrawdown(pts) { let peak = -Infinity, dd = 0; for (const [, v] of pts) { peak = Math.max(peak, v); if (peak > 0) dd = Math.max(dd, 1 - v / peak); } return dd; }
  function stats(b, marks = {}) {
    const eq = equityOf(b, marks), wins = b.closed.filter((x) => x.pnl > 0).length;
    return { equity: r2(eq), totalReturn: eq / b.capital - 1, cash: r2(b.cash), realized: r2(b.closed.reduce((a, x) => a + x.pnl, 0)), unrealized: r2(b.positions.reduce((a, p) => a + upnl(p, marks[p.key]), 0)),
      exposure: r2(b.positions.reduce((a, p) => a + p.qty * (marks[p.key] ?? p.lastMark ?? p.entry), 0)), open: b.positions.length, trades: b.closed.length,
      winRate: b.closed.length ? wins / b.closed.length : null, maxDrawdown: maxDrawdown([...b.curve, [Date.now(), eq]]) };
  }
  // phases de baisse de BTC : du sommet au creux, baisse ≥ minDrop ; pts : [[t, prix]]
  function downPhases(pts, minDrop = 0.03) {
    const out = [];
    let peak = null, trough = null;
    for (const [t, v] of pts) {
      if (!(v > 0)) continue;
      if (!peak || v >= peak[1]) { if (peak && trough && 1 - trough[1] / peak[1] >= minDrop) out.push({ from: peak[0], to: trough[0], drop: 1 - trough[1] / peak[1] }); peak = [t, v]; trough = null; continue; }
      if (!trough || v < trough[1]) trough = [t, v];
    }
    if (peak && trough && 1 - trough[1] / peak[1] >= minDrop) out.push({ from: peak[0], to: trough[0], drop: 1 - trough[1] / peak[1] });
    return out;
  }
  const valueAt = (pts, t) => { let v = null; for (const [x, y] of pts) { if (x > t) break; v = y; } return v ?? pts[0]?.[1] ?? null; };
  // series : [{ name, pts: [[t, équité]] }] ; btc : [[t, prix]] → lignes { name, total, maxDD, phases, avgPhase, worstPhase }
  function crashTable(series, btc, minDrop = 0.03) {
    const phases = downPhases(btc, minDrop);
    return { phases, rows: series.filter((s) => s.pts?.length > 1).map((s) => {
      const inside = phases.map((ph) => { if (s.pts[0][0] > ph.from || s.pts.at(-1)[0] < ph.to) return null; const a = valueAt(s.pts, ph.from), z = valueAt(s.pts, ph.to); return a > 0 && z > 0 ? z / a - 1 : null; }).filter((x) => x != null);
      return { name: s.name, total: s.pts.at(-1)[1] / s.pts[0][1] - 1, maxDD: maxDrawdown(s.pts), phases: inside.length,
        avgPhase: inside.length ? inside.reduce((a, x) => a + x, 0) / inside.length : null, worstPhase: inside.length ? Math.min(...inside) : null };
    }) };
  }
  // fusion de deux états (synchronisation multi-appareils) : le plus récent gagne
  const newest = (a, b) => (!a ? b : !b ? a : Date.parse(b.updatedAt || 0) > Date.parse(a.updatedAt || 0) ? b : a);
  function validate(obj) {
    return !!obj && typeof obj === "object" && Number.isFinite(obj.cash) && Array.isArray(obj.positions) && Array.isArray(obj.closed) && Array.isArray(obj.curve);
  }

  // Pari Polymarket lisible (même règle que lib/paper/universe.pmBet) : LONG = acheter l'issue de la clé ; SHORT = parier
  // contre elle (l'autre issue d'un marché Oui / Non) ; conv(p) : prix dans la probabilité de l'issue pariée
  function pmBet(key, side) {
    const outcome = String(key).match(/^PM:[^|]+\|(.+)$/i)?.[1] ?? "", o = outcome.toLowerCase(), long = side !== "short", FR = { yes: "Oui", no: "Non" };
    const yesNo = o === "yes" || o === "no";
    return { bet: yesNo ? FR[long ? o : o === "yes" ? "no" : "yes"] : long ? outcome : `Contre « ${outcome} »`, yesNo, outcome, conv: (p) => (p == null || !Number.isFinite(p) ? null : long ? p : 1 - p) };
  }

  root.ManualBook = { pmBet, FEE, LIQ_LOSS, MAX_LEV, VERSION, newBook, equityOf, liqPrice, open, add, reduce, setStops, setNotes, markAll, stats, returnsOf, maxDrawdown, downPhases, crashTable, newest, validate, upnl };
})(typeof globalThis !== "undefined" ? globalThis : window);
