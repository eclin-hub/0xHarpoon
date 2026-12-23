"use strict";
/* Baleines & Flux · vue synthétique : qui sont les meilleurs comptes (classement smart money Hyperliquid + Polymarket) et ce
   qu'ils viennent de faire (fil des mouvements des comptes suivis + transferts on-chain ≥ 1 M$ de Whale Alert), sur un même écran.
   Les vues complètes (#hl, #pm) restent accessibles dans « Détails ». Rien n'est inventé : chaque ligne vient de l'état publié. */
App.views.baleines = (() => {
  const z = {};
  ui.bal = { venue: "hl", min: 1e5, src: "all", ...(ui.bal || {}) };
  const lastMove = (S) => { const m = new Map(); for (const e of S.events || []) if (!m.has(e.addr)) m.set(e.addr, e); return m; };
  const DAY = 86400e3;

  function band(S) {
    const accts = S.hl.accounts.filter((a) => !a.error), L = accts.reduce((s, a) => s + a.longN, 0), Sh = accts.reduce((s, a) => s + a.shortN, 0);
    const ev24 = (S.events || []).filter((e) => Date.now() - e.t < DAY && Math.abs(e.delta || 0) >= 1e6);
    const netFlow = ev24.reduce((s, e) => s + (e.src === "hl" ? (e.side === "long" ? 1 : -1) * (e.delta || 0) : 0), 0);
    const oc = (S.catalysts || []).filter((c) => c.kind === "onchain" && Date.now() - c.t < DAY), ocSum = oc.reduce((s, c) => s + Math.abs(c.delta || 0), 0);
    const pmExp = S.pm.whales.reduce((s, w) => s + (w.total || 0), 0), net = L + Sh ? (L - Sh) / (L + Sh) : 0;
    const t = (label, k, v, sub, tone) => h("div", { class: "ck-tile" }, h("div", { class: "l" }, label, Greek.omega(k)), h("div", { class: "v " + (tone || "") + (/\d|^[—–]$/.test(String(v)) ? "" : " txt") }, v), h("div", { class: "s" }, sub));
    return h("div", { class: "ck-band bal-band" },
      t("Biais net Hyperliquid", "bias", spct(net), `long ${usd(L)} · short ${usd(Sh)} · ${accts.length} comptes`, net > 0.15 ? "up" : net < -0.15 ? "down" : ""),
      t("Mouvements ≥ 1 M$ (24 h)", "whalemove", String(ev24.length), ev24.length ? `flux net HL ${signed(netFlow)} (achats − ventes)` : "aucun gros mouvement des comptes suivis", netFlow > 0 ? "up" : netFlow < 0 ? "down" : ""),
      t("On-chain ≥ 1 M$ (24 h)", "onchain", oc.length ? usd(ocSum) : "—", oc.length ? `${oc.length} transfert(s) Whale Alert` : "aucun transfert relevé", ""),
      t("Exposition Polymarket", "pmsmart", usd(pmExp), `${S.pm.whales.length} comptes suivis · ${(S.pm.crowded || []).length} marchés concentrés`, ""));
  }

  // classement unifié : échantillon de référence HL (trié par PnL du mois) ou baleines Polymarket (PnL du mois)
  function board(S) {
    const lm = lastMove(S), v = ui.bal.venue;
    const segEl = h("div", { class: "seg" }); seg(segEl, [["hl", "Hyperliquid"], ["pm", "Polymarket"]], v, (k) => (ui.bal.venue = k));
    const lastCell = (a) => { const e = lm.get(a); return e ? h("span", { class: "mono muted", title: new Date(e.t).toLocaleString("fr-FR") }, `${{ open: "ouvert", add: "renforcé", reduce: "réduit", close: "fermé" }[e.kind] || e.kind} il y a ${ago(e.t)}`) : h("span", { class: "dim" }, "—"); };
    const tbl = v === "hl"
      ? sortableTable("balhl", [{ t: "#", cls: "rank", cell: (_, i) => i + 1 }, { t: "Compte", cell: (r) => who(r, hlLink) },
        { t: "PnL mois", cls: "r", sort: (r) => r.month?.pnl ?? 0, cell: (r) => h("span", { class: "mono " + cls(r.month?.pnl) }, r.month ? signed(r.month.pnl) : "–") },
        { t: "ROI mois", cls: "r", sort: (r) => r.month?.roi ?? 0, cell: (r) => h("span", { class: "mono " + cls(r.month?.roi) }, r.month ? spct(r.month.roi) : "–") },
        { t: "Capital", cls: "r", sort: (r) => r.equity, cell: (r) => h("span", { class: "mono" }, usd(r.equity)) },
        { t: "Biais", sort: (r) => (r.longN - r.shortN) / (r.longN + r.shortN || 1), cell: (r) => bias(r.longN, r.shortN) },
        { t: "Plus grosses positions", cell: (r) => h("div", { class: "chips" }, r.positions.slice(0, 2).map((p) => h("span", { class: "chip " + (p.side === "long" ? "up" : "down") }, `${coinName(p.coin)} ${p.side === "long" ? "L" : "S"} ${usd(p.notional)}`))) },
        { t: "Dernier mouvement", cell: (r) => lastCell(r.addr) }],
        S.hl.accounts.filter((a) => !a.error), { rowKey: (r) => "bal:" + r.addr, defaultSort: { k: "PnL mois", dir: "desc" }, detail: (r) => hlPositions(r.positions) })
      : sortableTable("balpm", [{ t: "#", cls: "rank", cell: (_, i) => i + 1 }, { t: "Compte", cell: (w) => who(w, pmLink) },
        { t: "PnL mois", cls: "r", sort: (w) => w.pnlMonth, cell: (w) => h("span", { class: "mono " + cls(w.pnlMonth) }, signed(w.pnlMonth)) },
        { t: "Exposition", cls: "r", sort: (w) => w.total, cell: (w) => h("span", { class: "mono" }, usd(w.total)) },
        { t: "Catégories", cell: (w) => h("div", { class: "chips" }, (w.cats || []).slice(0, 3).map((c) => h("span", { class: "chip neutral" }, c))) },
        { t: "Dernier mouvement", cell: (w) => lastCell(w.addr) }],
        S.pm.whales, { rowKey: (w) => "balp:" + w.addr, defaultSort: { k: "PnL mois", dir: "desc" }, detail: (w) => pmPositions(w.positions) });
    return panel(["Classement smart money", Greek.omega(v === "hl" ? "hlsmart" : "pmsmart")], { sub: v === "hl" ? "échantillon de référence Hyperliquid, trié par PnL du mois" : "comptes Polymarket suivis (top 35 du mois par catégorie)", tools: segEl },
      h("div", { class: "scroll limited" }, tbl));
  }

  // fil des mouvements : comptes suivis (HL / PM) et Whale Alert, du plus récent au plus ancien
  function feed(S) {
    const f = ui.bal, segMin = h("div", { class: "seg" }), segSrc = h("div", { class: "seg" });
    seg(segMin, [[1e5, "≥ 100 k$"], [1e6, "≥ 1 M$"]], f.min, (k) => (ui.bal.min = +k));
    seg(segSrc, [["all", "Tout"], ["hl", "HL"], ["pm", "PM"], ["onchain", "On-chain"]], f.src, (k) => (ui.bal.src = k));
    const ev = (S.events || []).filter((e) => Math.abs(e.delta || 0) >= f.min && (f.src === "all" || f.src === e.src)).map((e) => ({ t: e.t, node: evRow(e, false, true) }));
    const oc = f.src === "all" || f.src === "onchain" ? (S.catalysts || []).filter((c) => c.kind === "onchain").map((c) => ({ t: c.t,
      node: h("div", { class: "ev compact" }, h("div", { class: "ic neutral", style: "color:var(--violet)", title: "transfert on-chain" }, "◆"), h("div", { class: "tx" }, h("b", {}, c.title), " ", h("span", { class: "chip neutral" }, "Whale Alert"), " ", h("span", { class: "muted" }, c.flow || "")), stamp(c.t)) })) : [];
    const all = [...ev, ...oc].sort((a, b) => b.t - a.t).slice(0, 80);
    return panel(["Fil des mouvements", Greek.omega("whalemove")], { sub: "comptes suivis et transferts on-chain, du plus récent au plus ancien", tools: h("div", { class: "toolbar" }, segMin, segSrc) },
      h("div", { class: "bal-feed" }, all.length ? all.map((x) => x.node) : empty("Aucun mouvement au-dessus de ce seuil.")));
  }

  function exposure(S) {
    const maxG = Math.max(1, ...S.hl.coins.slice(0, 12).map((c) => c.gross));
    const crowd = (S.pm.crowded || []).slice().sort((a, b) => b.total - a.total).slice(0, 8);
    return h("div", { class: "grid g2" },
      panel(["Exposition par actif (Hyperliquid)", Greek.omega("bias")], { sub: "notionnel long (vert) contre short (rouge) de l'échantillon" },
        ...S.hl.coins.slice(0, 12).map((c) => h("div", { class: "coinrow", title: `${c.nLong} comptes long · ${c.nShort} short` }, h("div", { class: "mono" }, coinName(c.coin)), h("div", { style: `width:${Math.max(8, (c.gross / maxG) * 100)}%` }, bias(c.longN, c.shortN)), h("div", { class: "mono " + cls(c.net), style: "text-align:right" }, signed(c.net))))),
      panel(["Concentration des comptes Polymarket", Greek.omega("pmsmart")], { sub: "au moins 3 comptes, triés par montant" },
        crowd.length ? h("div", { class: "scroll" }, h("table", { class: "compact" }, h("tbody", {}, crowd.map((m) => h("tr", {}, h("td", {}, mkLink("https://polymarket.com/event/" + m.slug, m.title)), h("td", { class: "num mono" }, m.whales + " bal."),
          h("td", {}, h("span", { class: "chip " + (/^(yes|up|over)/i.test(m.top) ? "up" : /^(no|down|under)/i.test(m.top) ? "down" : "neutral") }, m.top), " ", h("span", { class: "mono muted" }, pct(m.topShare))), h("td", { class: "num mono" }, usd(m.total)))))))
          : empty("Aucun marché ne rassemble assez de comptes suivis.")));
  }

  return {
    title: () => ["Grands comptes ", h("em", {}, "& mouvements")],
    sub: "Qui sont les comptes les plus rentables, ce qu'ils détiennent, et ce qu'ils viennent de faire : classement et fil des mouvements sur un même écran.",
    init(box) { z.box = h("div", { style: "display:flex;flex-direction:column;gap:var(--gap)" }); box.append(z.box); },
    update(S) {
      if (!S?.hl) return z.box.replaceChildren(empty("Chargement des comptes…"));
      z.box.replaceChildren(band(S), h("div", { class: "bal-main" }, board(S), feed(S)), exposure(S));
    },
  };
})();
