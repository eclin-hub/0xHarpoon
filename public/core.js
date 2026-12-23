"use strict";
/* Noyau : état, routeur, formats, tableaux. Les vues s'enregistrent dans App.views. */
const h = Ch.el, $ = (id) => document.getElementById(id);
const App = { S: null, SNAP: window.__SNAPSHOT__ || null, views: {}, inited: {}, cur: null, seenEv: 0, firstState: true };
const ui = { sort: {}, open: new Set(), hlWin: "month", pmCat: "OVERALL", pmPer: "MONTH", pmMktCat: "all", sentGroup: "all", flux: { src: "all", min: 250000, sound: false, notif: false },
  liqCoin: "BTC", liqRange: 0.2, histRange: 6, histTopics: ["BTC", "ETH", "OIL", "GOLD"] };
try { const s = JSON.parse(localStorage.getItem("wc-ui2") || "{}"); for (const k of Object.keys(s)) if (k !== "open") ui[k] = typeof ui[k] === "object" && !Array.isArray(ui[k]) ? { ...ui[k], ...s[k] } : s[k]; } catch {}
const save = () => { try { localStorage.setItem("wc-ui2", JSON.stringify({ ...ui, open: [] })); } catch {} };

/* ---------- formats ---------- */
const usd = (n, d = 1) => usdRaw(n, d).replace(".", ",").replace(/ /g, "\u00a0");   // convention française : 119,5 M$
const usdRaw = (n, d = 1) => { const a = Math.abs(n), s = n < 0 ? "−" : ""; if (a >= 999500 && a < 1e6) return s + "1.0 M$"; return s + (a >= 1e12 ? (a / 1e12).toFixed(2) + " k Md$" : a >= 1e9 ? (a / 1e9).toFixed(d) + " Md$" : a >= 1e6 ? (a / 1e6).toFixed(d) + " M$" : a >= 1e3 ? (a / 1e3).toFixed(a >= 1e5 ? 0 : d) + " k$" : a.toFixed(0) + " $"); };
const signed = (n) => (n > 0 ? "+" : "") + usd(n);
const pct = (x, d = 0) => (x * 100).toFixed(d).replace(".", ",") + " %";
const spct = (x, d = 0) => (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x * 100).toFixed(d).replace(".", ",") + " %";
const sh = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const cls = (n) => (n > 0 ? "up" : n < 0 ? "down" : "muted");
const px = (v) => (v >= 1000 ? v.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) : v >= 1 ? v.toFixed(v >= 100 ? 2 : 3) : String(+v.toPrecision(4))).replace(".", ",");
const coinName = (c) => c.replace("xyz:", "");
const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + " s" : s < 3600 ? Math.round(s / 60) + " min" : Math.round(s / 3600) + " h"; };
const mkLink = (href, text, c) => h("a", { href, target: "_blank", rel: "noopener noreferrer", class: c, onclick: (e) => e.stopPropagation() }, text);
const hlLink = (a) => mkLink("https://hypurrscan.io/address/" + a, "↗");
const pmLink = (a) => mkLink("https://polymarket.com/profile/" + a, "↗");
// nom cliquable : ouvre la fiche du portefeuille (la flèche ↗ ouvre le site externe)
const who = (w, link) => { const src = link === pmLink ? "pm" : "hl", named = w.name && !/^0x/i.test(w.name);
  return h("span", {}, h("button", { type: "button", class: "lnk", title: "Voir le portefeuille", onclick: (e) => { e.stopPropagation(); Drawer.wallet(w.addr, src, w.name); } }, named ? h("span", { class: "name" }, w.name) : h("span", { class: "addr" }, sh(w.addr))), named ? h("span", { class: "addr" }, " " + sh(w.addr)) : null, " ", link(w.addr)); };
const label = (s) => (s >= 0.6 ? "Très haussier" : s >= 0.25 ? "Haussier" : s <= -0.6 ? "Très baissier" : s <= -0.25 ? "Baissier" : "Neutre");
const toneOf = (s) => (s >= 0.25 ? "up" : s <= -0.25 ? "down" : "muted");
const colOf = (s) => (s >= 0.25 ? Ch.C.up : s <= -0.25 ? Ch.C.down : Ch.C.amber);

/* ---------- briques ---------- */
function seg(el, items, cur, on) {
  el.replaceChildren(...items.map(([k, lab]) => h("button", { type: "button", "aria-pressed": String(k === cur), onclick: () => { on(k); save(); App.refresh(); } }, lab)));
}
/* choix en boutons (remplace les listes déroulantes) : se manipule comme un <select> (.value, événements input et change).
   items = [[valeur, libellé], …] ; un élément [null, titre] pose un intertitre. */
function choice(items, { value, label, onchange, list } = {}) {
  const el = h("div", { class: "seg choice" + (list ? " list" : ""), role: "group", "aria-label": label || null }); let cur = value == null ? null : String(value), its = [];
  const paint = () => { for (const b of el.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === cur)); };
  el.setItems = (x) => { its = x; if (!its.some(([k]) => k != null && String(k) === cur)) cur = String(its.find(([k]) => k != null)?.[0] ?? "");
    el.replaceChildren(...its.map(([k, l]) => k == null ? h("span", { class: "cap" }, l) : h("button", { type: "button", "data-v": String(k), onclick: () => { if (cur === String(k)) return; cur = String(k); paint(); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); } }, l))); paint(); };
  Object.defineProperty(el, "value", { get: () => cur, set: (v) => { cur = String(v); paint(); } });
  if (onchange) el.addEventListener("change", () => onchange(el.value));
  el.setItems(items); return el;
}
const labelled = (label, ctl) => h("div", { class: "fld" }, h("span", {}, label), ctl);
// bloc replié : l'état ouvert survit aux rafraîchissements
const foldOpen = new Set();
function foldCard(key, summary, cls, ...body) {
  const d = h("details", { class: "foldcard " + (cls || ""), open: foldOpen.has(key) || null }, h("summary", {}, summary), h("div", { class: "in" }, body));
  d.addEventListener("toggle", () => { d.open ? foldOpen.add(key) : foldOpen.delete(key); }); return d;
}
function bias(l, s) { const t = l + s || 1; return h("div", { class: "bias", title: `Long ${usd(l)} · Short ${usd(s)}` }, h("i", { class: "l", style: `width:${(l / t) * 100}%` }), h("i", { class: "s", style: `width:${(s / t) * 100}%` })); }
function dbar(name, sub, score, valueText, onclick, extra) {
  const w = Math.min(1, Math.abs(score)) * 50, c = score >= 0 ? "var(--mint)" : "var(--rose)";
  return h("button", { class: "dbar", type: "button", onclick, title: valueText },
    h("div", { class: "n" }, name, sub ? h("small", {}, sub) : null),
    h("div", { class: "t" }, h("i", { style: `left:${score >= 0 ? 50 : 50 - w}%;width:${w}%;background:${c}` })),
    h("div", { class: "mono " + toneOf(score) }, valueText), extra);
}
// Panneau : titre, sous-titre sur une ligne (texte complet au survol), outils à droite ; la note de méthode est un tiroir fermé.
function panel(title, { sub, tools, noteText, id } = {}, ...body) {
  const head = h("div", { class: "head" }, h("h2", {}, title), sub ? h("span", { class: "muted", title: typeof sub === "string" ? sub : null }, sub) : null, tools ? h("div", { class: "sp" }, tools) : null);
  return h("section", { class: "panel", id: id || null }, head, h("div", { class: "body" }, body),
    noteText ? h("details", { class: "note" }, h("summary", {}, "Méthode et précisions"), h("div", {}, noteText)) : null);
}
// Badges communs à toutes les pages : sens, division, flux, source, statut
const TAG = { long: ["LONG", "up"], short: ["SHORT", "down"], D1: ["D1", "neutral"], D2: ["D2", "cyan"], D3: ["D3", "cyan"], eps: ["ε", "cyan"], inf: ["∞", "violet"],
  x: ["X", "neutral"], arxiv: ["arXiv", "violet"], rss: ["RSS", "warn"], reddit: ["Reddit", "warn"], github: ["GitHub", "cyan"], substack: ["Substack", "warn"], hn: ["HN", "warn"], medium: ["Medium", "warn"], vault: ["Quant Vault", "neutral"], mutation: ["Gen-2", "violet"], hl: ["Hyperliquid", "cyan"], pm: ["Polymarket", "violet"] };
const tag = (k, text, title) => { const [t, c] = TAG[k] || [k, "neutral"]; return h("span", { class: "chip " + c, title: title || null }, text || t); };
// Tiroir fermé par défaut (détails techniques, JSON, journaux)
const drawer = (summary, ...body) => h("details", { class: "fold" }, h("summary", {}, summary), h("div", { class: "in" }, ...body));
function kpi(l, v, s, tone) { const e = h("div", { class: "v " + (tone || "") + (typeof v === "string" && !/\d|^[—–-]$/.test(v) ? " txt" : "") }, v); return h("div", { class: "kpi" }, h("div", { class: "l" }, l), e, s ? h("div", { class: "s" }, s) : null); }
function empty(msg) { return h("div", { class: "empty" }, msg); }
// Bandeau du régime macro (regime_agent.mjs, publié dans metrics.json et x_alpha.json) : régime actif, prochain événement
// critique du calendrier avec compte à rebours, familles de stratégies autorisées et coupées. Une ligne, pas un indicateur.
const REGIME_TONE = { TREND_RISK_ON: "up", SQUEEZE_CROWDED: "warn", MACRO_EVENT_STRESS: "down", RANGE_COMPRESSION: "cyan", RISK_OFF_CRASH: "down" };
const REGIME_LBL = { TREND_RISK_ON: "Risk-on, tendance haussière", SQUEEZE_CROWDED: "Positionnement encombré", MACRO_EVENT_STRESS: "Risque d'événement macro", RANGE_COMPRESSION: "Range, volatilité comprimée", RISK_OFF_CRASH: "Risk-off" };
const FAMILY_LBL = { trend_breakout: "Tendance", mean_reversion: "Retour à la moyenne", stat_arb_leadlag: "Arbitrage / lead-lag", volatility_squeeze: "Squeeze de volatilité", defensive_hedge: "Couverture" };
function regimeBand(r) {
  if (!r?.regime) return null;
  const left = (iso) => { const m = Math.round((Date.parse(iso) - Date.now()) / 60e3); return m >= 0 ? `dans ${m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`}` : `il y a ${-m} min`; };
  const ev = r.calendar?.inWindow?.[0] || r.calendar?.next;
  const fam = (r.policy?.families || []).map((f) => h("span", { class: "chip " + (f.weight === 0 ? "warn" : f.weight > 1 ? "cyan" : f.weight < 1 || f.cond ? "warn" : "neutral"),
    title: `${f.status}${f.weight !== 1 && f.weight !== 0 ? ` (× ${f.weight})` : ""}${f.cond ? ` · ${f.cond}` : ""}` }, (f.weight === 0 ? "✕ " : "") + (FAMILY_LBL[f.family] || f.family)));
  const why = [...(r.reasons || []), r.llm?.rationale ? `${r.llm.model} : ${r.llm.rationale}` : null].filter(Boolean).join(" · ");
  return h("div", { class: "regime-band", title: why },
    h("span", { class: "l" }, "Marché"), h("b", { title: r.regime }, REGIME_LBL[r.regime] || r.regime),
    r.risk?.minConviction ? h("span", { class: "chip warn", title: "Nouvelles ouvertures : taille × " + r.risk.sizeMult + ", conviction minimale " + r.risk.minConviction }, `risque × ${r.risk.sizeMult} · conviction ≥ ${r.risk.minConviction}`) : null,
    h("span", { class: "sep" }), h("span", { class: "l" }, "Prochain événement"),
    ev ? h("span", { class: "mono" + (r.calendar?.inWindow?.length ? " warn" : ""), title: new Date(ev.t).toLocaleString("fr-FR") }, `${ev.cur} ${ev.title} · ${left(ev.t)}`) : h("span", { class: "muted" }, "aucun événement critique cette semaine"),
    h("span", { class: "sep" }), h("span", { class: "chips" }, fam));
}

/* tableau triable : cols = [{t, cls, sort:(row)=>valeur, cell:(row)=>noeud}] ; clé de tri stockée dans ui.sort[id] */
function sortableTable(id, cols, rows, { rowKey, detail, colspan, defaultSort } = {}) {
  const st = ui.sort[id] || defaultSort || null, data = [...rows];
  if (st) { const c = cols.find((x) => x.t === st.k); if (c?.sort) data.sort((a, b) => (c.sort(a) - c.sort(b)) * (st.dir === "asc" ? 1 : -1)); }
  const head = h("thead", {}, h("tr", {}, cols.map((c) => h("th", { class: (c.cls || "") + (c.sort ? " sortable" : ""), scope: "col", "aria-sort": st?.k === c.t ? (st.dir === "asc" ? "ascending" : "descending") : null,
    onclick: c.sort ? () => { const cur = ui.sort[id] || defaultSort; ui.sort[id] = { k: c.t, dir: cur?.k === c.t && cur.dir === "desc" ? "asc" : "desc" }; save(); App.refresh(); } : null }, c.t + (st?.k === c.t ? (st.dir === "asc" ? " ▲" : " ▼") : "")))));
  const body = h("tbody", {});
  data.forEach((r, i) => {
    const tds = cols.map((c) => h("td", { class: c.cls || "" }, c.cell(r, i)));
    if (!detail) return body.append(h("tr", {}, tds));
    const key = rowKey(r), open = ui.open.has(key);
    const tr = h("tr", { class: "row" + (open ? " open" : ""), tabindex: "0", "aria-expanded": String(open),
      onclick: () => { open ? ui.open.delete(key) : ui.open.add(key); App.refresh(); }, onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tr.click(); } } }, tds);
    body.append(tr); if (open) body.append(h("tr", { class: "detail" }, h("td", { colspan: colspan || cols.length }, h("div", { class: "detail-in" }, detail(r)))));
  });
  return h("table", {}, head, body);
}

/* ---------- données dérivées partagées ---------- */
const marketMap = () => Object.fromEntries((App.S?.hl.markets || []).map((m) => [m.coin, m]));
const fundingAnn = (m) => m.funding * 24 * 365;   // taux annualisé
function historyAt(msAgo) {
  const hs = App.S?.history || []; if (hs.length < 2) return null;
  const target = Date.now() - msAgo, first = hs[0].t; if (first > target + 120000) return null;
  let best = hs[0]; for (const p of hs) if (Math.abs(p.t - target) < Math.abs(best.t - target)) best = p; return best;
}
function buildSetups(S) {
  const mk = marketMap(), out = [];
  for (const s of S.sentiment) {
    const n = (s.hl ? s.hl.nLong + s.hl.nShort : 0) + (s.pm ? s.pm.nBull + s.pm.nBear : 0), m = s.coin && mk[s.coin];
    if (n < 6 || Math.abs(s.score) < 0.3) continue;
    const dir = s.score > 0 ? 1 : -1, facts = [], flags = []; let pips = 1;
    if (s.agree === "aligned") { pips++; facts.push("Hyperliquid et Polymarket pointent dans le même sens."); } else if (s.agree === "diverge") flags.push("Hyperliquid et Polymarket divergent.");
    if (s.elite && s.elite.nLong + s.elite.nShort >= 4) {
      if (Math.sign(s.elite.score) === dir && Math.abs(s.elite.score) >= 0.3) { pips++; facts.push(`Les 20 premiers comptes (ROI du mois) confirment : ${spct(s.elite.score)}.`); } else flags.push(`Les meilleurs comptes sont à ${spct(s.elite.score)} : pas de confirmation.`);
    }
    if (m) {
      const f = fundingAnn(m);
      if (dir * f <= 0.1) { pips++; facts.push(`Funding ${spct(f, 1)}/an : ${dir > 0 ? "les longs ne paient pas cher" : "les shorts sont payés ou presque"}.`); } else flags.push(`Funding ${spct(f, 1)}/an : ${dir > 0 ? "longs encombrés" : "shorts encombrés"}, risque de squeeze inverse.`);
      if (Math.sign(m.chg) === dir) facts.push(`Prix ${spct(m.chg, 1)} sur 24 h, dans le sens du biais.`); else flags.push(`Prix ${spct(m.chg, 1)} sur 24 h, à contre-courant.`);
    }
    out.push({ s, dir, pips: Math.min(4, pips), facts, flags, m });
  }
  return out.sort((a, b) => b.pips - a.pips || b.s.conviction - a.s.conviction).slice(0, 4);
}

/* ---------- événements : textes ---------- */
const KIND = { open: "a ouvert", add: "a renforcé", reduce: "a réduit", close: "a fermé" };
function evText(e) {
  const nm = Drawer.walletBtn({ addr: e.addr, name: e.name }, e.src);
  if (e.src === "hl") return h("span", {}, h("b", {}, nm), ` ${KIND[e.kind]} un `, h("span", { class: "chip " + (e.side === "long" ? "up" : "down") }, e.side === "long" ? "LONG" : "SHORT"), " ", h("b", {}, Drawer.assetBtn(e.coin)), " ", h("span", { class: "mono" }, usd(Math.abs(e.delta)), e.kind === "open" || e.kind === "close" ? "" : ` (total ${usd(e.notional)})`));
  return h("span", {}, h("b", {}, nm), ` ${KIND[e.kind]} `, h("span", { class: "chip neutral" }, e.outcome), " sur « ", Drawer.marketBtn(e), " » ", h("span", { class: "mono" }, usd(Math.abs(e.delta)), ` à ${(e.price * 100).toFixed(0)}¢`));
}
function evIcon(e) {
  const dirUp = e.src === "hl" ? (e.side === "long") : (e.view ? e.view > 0 : null);
  const grow = e.kind === "open" || e.kind === "add", sym = e.kind === "open" ? "＋" : e.kind === "add" ? "↑" : e.kind === "reduce" ? "↓" : "✕";
  const tone = !grow ? "neutral" : dirUp == null ? "neutral" : dirUp ? "up" : "down";
  return h("div", { class: "ic " + tone, title: e.kind }, sym);
}
// horodatage honnête : l'heure à laquelle la collecte a vu l'événement (pas celle de l'exécution), et l'âge en infobulle
const stamp = (t, verb = "vu par la collecte le") => h("div", { class: "tm", title: `${verb} ${new Date(t).toLocaleString("fr-FR")} (il y a ${ago(t)})` },
  new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }), h("small", {}, Date.now() - t > 86400e3 ? new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) : ago(t)));
function evRow(e, fresh, compact) {
  const tags = [h("span", { class: "chip neutral" }, e.src === "hl" ? "HL" : "PM"), e.since ? h("span", { class: "chip cyan", title: "Détecté à l'ouverture de la page, en comparant avec la dernière collecte" }, "depuis la dernière collecte") : null];
  return h("div", { class: "ev" + (fresh ? " fresh" : "") + (compact ? " compact" : "") }, evIcon(e), h("div", { class: "tx" }, evText(e), " ", ...tags), stamp(e.t));
}

/* ---------- actualités : ligne commune ---------- */
const ASSET_LBL = { US_EQ: "Actions US", NDX: "Nasdaq", OIL: "Pétrole", GOLD: "Or", NATGAS: "Gaz", USD: "Dollar", BTC: "BTC", ETH: "ETH", NVDA: "Nvidia", SILVER: "Argent" };
function newsRow(n, { net } = {}) {
  return h("div", { class: "nrow" + (n.hot ? " hot" : "") }, stamp(n.t, "publié le"), h("div", { class: "tx" }, n.url ? mkLink(n.url, n.title) : n.title,
    h("div", { class: "meta" }, net && n.net ? h("span", { class: "chip cyan" }, n.net) : null, h("span", { class: "dim" }, n.src || ""), n.hot ? h("span", { class: "chip warn" }, "urgent") : null, (n.assets || []).map((a) => h("span", { class: "chip neutral" }, ASSET_LBL[a] || a)))));
}
const X = () => App.S?.x || {};

/* ---------- routeur ---------- */
/* ---------- navigation : cinq espaces métier, raccourcis et codes de route historiques ---------- */
const SPACES = [
  { id: "cockpit", t: "Cockpit", short: "Cockpit", k: "1", ic: "M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z" },
  { id: "ligues", t: "Ligues & Labo", short: "Ligues", k: "2", ic: "M4 20V10M10 20V4M16 20v-7M21 20H3" },
  { id: "baleines", t: "Baleines & Flux", short: "Flux", k: "3", ic: "M3 12h4l3-8 4 16 3-8h4" },
  { id: "macro", t: "Macro & Marchés", short: "Macro", k: "4", ic: "M3 18h18M4 15l5-5 4 3 6-7M15 6h4v4" },
  { id: "portefeuille", t: "Portefeuille", short: "Alloc.", k: "5", ic: "M4 7h16v13H4zM8 7V4h8v3M4 12h16M10 12v3h4v-3" },
];
const ROUTES = [
  { id: "cockpit", t: "Vue d'ensemble", s: "Synthèse", sp: "cockpit" }, { id: "dirs", t: "Signaux", s: "Signaux par actif", sp: "cockpit" }, { id: "sent", t: "Boussole", s: "Boussole · positionnement", sp: "cockpit" },
  { id: "ligues", t: "Ligues D1 → D3", s: "Ligues D1 → D3", sp: "ligues" }, { id: "juge", t: "Validation statistique", s: "Validation", sp: "ligues" }, { id: "fonds", t: "Fonds Alpha", s: "Fonds Alpha", sp: "ligues" }, { id: "shadowopt", t: "Shadow-Opt", s: "Shadow-Opt", sp: "ligues" }, { id: "zephyr", t: "Zéphyr", s: "Zéphyr · météo", sp: "ligues", archiveOnly: true }, { id: "ligues-match", t: "Match expérimental D2", s: "Match 6×6", sp: "ligues", archiveOnly: true },
  { id: "chimera", t: "Chimera", s: "Chimera · écarts", sp: "ligues", arch: true }, { id: "labo", t: "Labo Alpha", s: "Labo · microstructure", sp: "ligues", arch: true }, { id: "xalpha", t: "X Alpha", s: "X Alpha · veille", sp: "ligues", arch: true },
  { id: "baleines", t: "Grands comptes et mouvements", s: "Grands comptes", sp: "baleines" }, { id: "flux", t: "Journal des flux", s: "Journal des flux", sp: "baleines" }, { id: "hl", t: "Hyperliquid en détail", s: "Hyperliquid", sp: "baleines" }, { id: "pm", t: "Polymarket en détail", s: "Polymarket", sp: "baleines" },
  { id: "macro", t: "Liquidité & Macro", s: "Liquidité et taux", sp: "macro" }, { id: "xasset", t: "Marchés, Funding & Liquidations", s: "Prix et funding", sp: "macro" }, { id: "cal", t: "Calendrier & Probabilités", s: "Calendrier", sp: "macro" }, { id: "globe", t: "Géopolitique", s: "Géopolitique", sp: "macro" },
  { id: "alloc", t: "Allocation D3", s: "Allocation D3", sp: "portefeuille" }, { id: "manuel", t: "Mon Portefeuille", s: "Mon portefeuille", sp: "portefeuille" },
];
// Les raccourcis sont des ancres partageables ; le livre et les divisions restent inchangés.
const LEAGUE_JUMPS = { "ligues-d1": "league-d1", "ligues-d2": "league-d2", "ligues-d3": "league-d3" };
let pendingSection = null;
function scrollTarget(target, focus = false) {
  if (!target) return;
  const sticky = $("subnav")?.offsetHeight || 0;
  if (focus) { const heading = target.querySelector("h2,summary") || target; heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - ($("rail")?.offsetHeight || 0) - sticky - 12), behavior: "instant" });
}
function finishPendingSection() {
  if (!pendingSection || App.cur !== "ligues") return;
  const target = $(pendingSection);
  if (!target) return;     // attendre l'arrivée du carnet, sans en inventer
  pendingSection = null;
  scrollTarget(target, true);
}
// anciennes pages : intégrées à une autre (fold) ou retirées (paper : livre « Paper trading LLM » retiré le 11/12/2026 → Ligues & Labo)
const ALIAS = { dash: "cockpit", funding: "xasset", histo: "sent", social: "flux", news: "flux", calc: "xasset", edge: "dirs", cot: "macro", opts: "xasset", liq: "xasset", odds: "cal", tape: "flux",
  portefeuille: "alloc", paper: "ligues", ...Object.fromEntries(Object.keys(LEAGUE_JUMPS).map((id) => [id, "ligues"])) };
// nom en clair, à quoi sert la page, nom interne (celui des fichiers et du code)
const INFO = {
  cockpit: ["Vue d'ensemble", "Recherche systématique multi-marchés : état des stratégies, positionnement et événements de marché. Capital fictif, aucun ordre réel."],
  dirs: ["Signaux par actif", "Par actif : facteurs haussiers, facteurs baissiers et signal agrégé."],
  sent: ["Positionnement des grands comptes", "Exposition nette, acheteuse ou vendeuse, des principaux comptes Hyperliquid et Polymarket.", "Boussole"],
  juge: ["Validation statistique", "Significativité, tests multiples, alpha, coûts et longueur d'historique : cinq contrôles par stratégie."],
  ligues: ["Suivi des stratégies", "Du laboratoire synthétique (D1) à la simulation sur prix observés (D2), puis à la sélection (D3). Paramètres gelés, capital fictif.", "Ligues D1 → D3"],
  fonds: ["Études du Fonds Alpha", "Onze stratégies issues de la littérature académique, testées sur la période postérieure à leur publication."],
  shadowopt: ["Sensibilité aux paramètres", "Comparaison appariée entre chaque stratégie et sa version reparamétrée, à partir de la même date et du même capital.", "Shadow-Opt"],
  "ligues-match": ["Match expérimental D2", "Consultation secondaire des cohortes simulées : hors navigation principale, aucun changement des carnets ou des calculs."],
  zephyr: ["Marchés météo", "Prix des contrats de température comparés aux prévisions d'ensemble des centres météorologiques.", "Zephyr"],
  chimera: ["Écarts entre plateformes", "Écarts de valorisation et relations d'avance-retard entre Polymarket et Hyperliquid.", "Chimera"],
  labo: ["Lead-lag et microstructure", "Relations d'avance-retard entre actifs et lecture des carnets d'ordres.", "Labo Alpha"],
  xalpha: ["Veille de recherche", "Stratégies recensées sur arXiv, SSRN, GitHub, X et des blogs, traduites en règles testables.", "X Alpha"],
  baleines: ["Principaux comptes", "Performance, positions et derniers mouvements des comptes suivis."],
  flux: ["Journal des flux", "Mouvements significatifs, du plus récent au plus ancien."],
  hl: ["Hyperliquid", "Comptes suivis sur Hyperliquid et exposition par actif."],
  pm: ["Polymarket", "Comptes suivis sur Polymarket et exposition par marché."],
  macro: ["Liquidité et taux", "Conditions de liquidité, courbe des taux, crédit et positionnement CFTC."],
  xasset: ["Prix et liquidations", "Performance, corrélations, funding, options et niveaux de liquidation."],
  cal: ["Calendrier et probabilités", "Calendrier macroéconomique et probabilités implicites des marchés prédictifs."],
  globe: ["Géopolitique", "Foyers de tension, actualité par pays et actifs exposés."],
  alloc: ["Allocation du capital", "Dimensionnement par stratégie et performance nette de coûts.", "Allocation D3"],
  manuel: ["Portefeuille discrétionnaire", "Décisions manuelles en capital fictif, comparées aux stratégies systématiques."],
};
const EXTRA = [["ledger.html", "Registre"], ["studio.html", "Studio"], ["prop-lab.html", "Prop firms"]];   // pages annexes, onglet Stratégies
const nameOf = (id) => INFO[id]?.[0] || ROUTES.find((r) => r.id === id)?.t || id;
const spaceOf = (id) => ROUTES.find((r) => r.id === id)?.sp || "cockpit";
const lastIn = {};   // dernier sous-onglet visité par espace (mémoire de la session, rien n'est persisté)
// intègre une vue dans une autre, sous un intertitre
function fold(parent, child, title, sub) {
  const P = App.views[parent], C = App.views[child]; if (!P || !C) return;
  const init = P.init.bind(P), upd = P.update.bind(P), lv = P.leave?.bind(P);
  P.init = (box) => { init(box); const sec = h("div", { class: "view sub", id: "sub-" + child }, h("div", { class: "sechead" }, h("h2", {}, title), sub ? h("p", {}, sub) : null)); box.append(sec); C.init(sec); };
  P.update = (S) => { upd(S); C.update(S); };
  if (C.leave) P.leave = () => { lv?.(); C.leave(); };
  delete App.views[child];
}

function buildChrome() {
  for (let i = ROUTES.length - 1; i >= 0; i--) if (!App.views[ROUTES[i].id]) ROUTES.splice(i, 1);   // page sans vue chargée : masquée
  const top = $("rail"); document.body.prepend(h("a", { class: "skip", href: "#stage", onclick: (e) => { e.preventDefault(); $("stage").focus(); } }, "Aller au contenu"));
  const logo = h("a", { class: "logo", href: "#cockpit" }, h("svg", { width: 22, height: 22, viewBox: "0 0 32 32", "aria-hidden": "true" },
    h("circle", { cx: 16, cy: 16, r: 13, fill: "none", stroke: "currentColor", "stroke-width": 1.6 }), h("path", { d: "M16 5l3.2 9.2L16 16l-3.2-1.8z", fill: "var(--accent)" }), h("path", { d: "M16 27l-3.2-9.2L16 16l3.2 1.8z", fill: "currentColor" })), h("b", {}, "0xHarpoon"));
  const icon = (d) => h("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, h("path", { d }));
  // onglets : en haut sur ordinateur, barre fixe en bas sur téléphone (app.css) ; un onglet rouvre la dernière page vue
  const tabs = h("nav", { class: "tabs", id: "tabs", "aria-label": "Navigation principale" }, ...SPACES.map((s) => h("a", { class: "tab", id: "sp-" + s.id, href: "#" + ROUTES.find((r) => r.sp === s.id).id, title: `${s.t} · touche ${s.k}`, "aria-label": s.t }, icon(s.ic), h("span", { class: "tab-name" }, s.t), h("span", { class: "tab-short", "aria-hidden": "true" }, s.short))),
    // page à part, pas une ligue : décisions de l'agent et collecte réelle
    h("a", { class: "tab", id: "sp-agentic", href: "agentic-trading.html", title: "Trading agentique", "aria-label": "Trading agentique" }, icon("M12 3v3M7 6h10a2 2 0 012 2v8a2 2 0 01-2 2H7a2 2 0 01-2-2V8a2 2 0 012-2zM9 11v2M15 11v2M9 21h6"), h("span", { class: "tab-name" }, "Trading agentique"), h("span", { class: "tab-short", "aria-hidden": "true" }, "Agent")));
  const badgeP = h("span", { class: "paper", title: "Argent fictif : aucun ordre réel n'est transmis" }, "PAPER");
  top.append(logo, tabs, h("div", { class: "topend" }, badgeP, h("div", { class: "refresh-age", id: "refreshAge" }),
    h("div", { class: "refresh-box" }, h("button", { class: "refresh", id: "refreshBtn", type: "button", onclick: () => App.requestRefresh && App.requestRefresh() }, icon("M20 12a8 8 0 11-2.6-5.9M20 4v5h-5"), h("span", { id: "refreshLbl" }, "Actualiser")))));
  // Pages par espace : accès direct aux divisions et séparation explicite des expériences.
  const link = (r) => h("a", { class: "pill", href: "#" + r.id, id: "nav-" + r.id, title: r.t }, r.s, r.id === "flux" ? h("span", { class: "badge", id: "fluxBadge", hidden: "", title: "nouveaux mouvements" }) : null);
  const jump = (id, label) => h("a", { class: "pill jump-pill", id: "jump-" + id, href: "#" + id, onclick: (e) => {
    if (location.hash === "#" + id) { e.preventDefault(); pendingSection = LEAGUE_JUMPS[id]; finishPendingSection(); }
  } }, label);
  const sub = h("div", { class: "subnav", id: "subnav" }, ...SPACES.map((s) => {
    const rs = ROUTES.filter((r) => r.sp === s.id), main = rs.filter((r) => !r.arch && !r.archiveOnly), arch = rs.filter((r) => r.arch), retired = rs.filter((r) => r.archiveOnly);
    return h("div", { id: "pages-" + s.id, hidden: "" },
      h("nav", { class: "pills", "aria-label": "Pages : " + s.t }, ...main.map(link),
        ...(s.id === "ligues" ? [h("span", { class: "nav-group" }, "Recherche"),
          ...EXTRA.map(([u, t]) => h("a", { class: "pill", href: u }, t, h("span", { class: "ext", "aria-hidden": "true" }, "↗"))),
          h("button", { class: "pill", id: "vaultPill", type: "button", onclick: () => typeof Vault !== "undefined" && Vault.toggle() }, "Quant Vault")] : []),
        ...(arch.length ? [h("span", { class: "nav-group" }, "Expériences"), ...arch.map(link)] : [])),
      s.id === "ligues" ? h("nav", { class: "league-jumps", "aria-label": "Accès direct aux divisions" },
        h("span", { class: "nav-group" }, "Accès direct"), jump("ligues-d1", "D1 · Labo"), jump("ligues-d2", "D2 · Simulation"), jump("ligues-d3", "D3 · Sélection"),
        h("details", { class: "archive-nav", id: "archive-nav" }, h("summary", {}, "Expériences retirées de l’accueil"), h("nav", { class: "archive-links", "aria-label": "Expériences retirées de l’accueil" }, ...retired.map(link)))) : null);
  }));
  // Téléphone : un menu déroulant liste toutes les pages, groupées par espace. Partout : raccourcis vers les blocs de la page ouverte.
  const menu = h("details", { class: "pagemenu", id: "pageMenu" }, h("summary", { "aria-label": "Choisir une page" }, h("span", { id: "pageMenuT" }, "Pages")),
    h("div", { class: "pagemenu-in" }, ...SPACES.map((s) => h("nav", { "aria-label": s.t }, h("b", {}, s.t),
      ...ROUTES.filter((r) => r.sp === s.id && !r.archiveOnly).map((r) => h("a", { href: "#" + r.id, "data-page": r.id }, r.s)),
      ...(s.id === "ligues" ? [...EXTRA.map(([u, t]) => h("a", { href: u }, t)), h("button", { type: "button", onclick: () => { $("pageMenu").open = false; typeof Vault !== "undefined" && Vault.toggle(); } }, "Quant Vault"),
        ...ROUTES.filter((r) => r.archiveOnly).map((r) => h("a", { href: "#" + r.id, "data-page": r.id, class: "retired" }, r.s))] : []))),
      h("nav", { "aria-label": "Trading agentique" }, h("b", {}, "Trading agentique"), h("a", { href: "agentic-trading.html" }, "Décisions, sources et comparatif"))));
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) menu.open = false; });
  menu.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary").focus(); e.stopPropagation(); } });
  document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  sub.append(h("div", { class: "quickbar" }, menu, h("nav", { class: "sections", id: "sections", "aria-label": "Sections de cette page", hidden: "" })));
  const erratum = h("button", { class: "erratum-link", type: "button", onclick: () => {
    const correction = $("erratum"); correction.open = true; scrollTarget(correction, true);
  } }, "⚠ Simulation : erratum Polymarket du 23/12 · lire la correction");
  const stage = $("stage"); stage.prepend(sub, erratum);
  document.body.append(h("div", { class: "toast", id: "toast", role: "status", "aria-live": "polite" }), h("div", { class: "modal", id: "modal", hidden: "", role: "dialog", "aria-modal": "true", "aria-labelledby": "modalT" }));
  for (const r of ROUTES) stage.append(h("section", { class: "view", id: "v-" + r.id, hidden: "", "aria-labelledby": "h-" + r.id }));
  // état des sources : toujours visible en bas de page
  stage.append(h("footer", { class: "status" }, h("span", { class: "live" }, h("span", { class: "dot", id: "dot" }), h("span", { id: "liveTxt" }, "connexion…")), h("b", {}, "Fraîcheur des sources"), h("div", { id: "ages" }), h("span", {}, "Capital fictif, aucun ordre réel.")));
  stage.append(h("details", { class: "how", id: "erratum" }, h("summary", {}, "Correction du 23 décembre 2026 : contrats Polymarket mal lus"), h("p", {}, "Jusqu'au 23 décembre 2026, le robot, en argent fictif, lisait mal certains contrats Polymarket. “hit (LOW)” était pris pour une hausse, sur NVIDIA et aussi sur d'autres actifs comme l'or, l'argent ou le pétrole. Un chiffre d'affaires de NVIDIA était pris pour un cours. Sans date officielle, des contrats terminés pouvaient être reportés d'un an, et un contrat du type “December 21-27” était lu comme finissant le premier jour. Des signaux et des propositions d'achat ou de vente affichés avant cette date étaient donc faux. Les relevés et opérations passés sont conservés tels quels. Aucune opération retrouvée dans les ligues archivées ne portait directement sur les contrats “hit (LOW)” ou sur le chiffre d'affaires, mais au moins deux opérations fictives sur NVIDIA, les 15 et 22 décembre, ont été ouvertes à partir d'un signal lu à l'envers. L'effet complet sur les ligues, et l'effet sur le livre principal retiré le 11 décembre, n'ont pas été mesurés.")));
  // touches 1 à 5 : changer d'onglet (hors champs de saisie et hors Quant Vault)
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") || e.target?.isContentEditable || document.documentElement.classList.contains("vault-open")) return;
    const s = SPACES.find((x) => x.k === e.key); if (s) location.hash = lastIn[s.id] || ROUTES.find((r) => r.sp === s.id).id;
  });
}
App.refresh = () => { if (!App.S) return; const v = App.views[App.cur]; if (v) { App.keep(() => v.update(App.S)); } };
App.keep = (fn) => { const y = window.scrollY; fn(); window.scrollTo({ top: y, behavior: "instant" }); };
function route() {
  const raw = location.hash.slice(1), want = ALIAS[raw] || raw, id = ROUTES.some((r) => r.id === want && App.views[r.id]) ? want : "cockpit";
  const prev = App.cur; if (prev && prev !== id && App.views[prev]?.leave) App.views[prev].leave();
  if (typeof Greek !== "undefined") Greek.close();
  App.cur = id; const sp = spaceOf(id); if (!ROUTES.find((r) => r.id === id)?.archiveOnly) lastIn[sp] = id;
  const archived = ROUTES.find((r) => r.id === id)?.archiveOnly;
  if (archived && $("archive-nav")) $("archive-nav").open = true;
  pendingSection = LEAGUE_JUMPS[raw] || null;
  for (const jump of Object.keys(LEAGUE_JUMPS)) { const a = $("jump-" + jump); if (a) raw === jump ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current"); }
  for (const r of ROUTES) { $("v-" + r.id).hidden = r.id !== id; const n = $("nav-" + r.id); id === r.id ? n.setAttribute("aria-current", "page") : n.removeAttribute("aria-current"); }
  for (const s of SPACES) { const on = s.id === sp, t = $("sp-" + s.id); $("pages-" + s.id).hidden = !on; on ? t.setAttribute("aria-current", "true") : t.removeAttribute("aria-current"); if (on) t.href = "#" + (archived ? (lastIn[sp] || sp) : id); }
  const v = App.views[id], box = $("v-" + id);
  if (v && !App.inited[id]) {
    const inf = INFO[id] || [], how = [v.sub, inf[2] ? `Nom interne du module : ${inf[2]}.` : null].filter(Boolean);
    box.append(h("div", { class: "pagehead" }, h("h1", { id: "h-" + id, tabindex: "-1" }, nameOf(id), ...v.title().filter((x) => x?.classList?.contains("greek"))), inf[1] ? h("p", {}, inf[1]) : null));
    if (typeof Brief !== "undefined" && id !== "cockpit") Brief.mount(id, box);
    if (how.length) box.append(h("details", { class: "how" }, h("summary", {}, "Méthodologie"), h("p", {}, how.join(" "))));
    v.init(box); App.inited[id] = true;
    if (id === "cockpit" && typeof Brief !== "undefined") {
      Brief.mount(id, box);   // priorité à la frise des cours, puis la synthèse de recherche
      const summary = box.querySelector(".brief"), folded = $("sub-dash");
      if (summary && folded?.parentNode === box) box.insertBefore(summary, folded);
    }
  }
  if (id === "flux") { App.seenEv = App.S?.events.length ? App.S.events[0].t : Date.now(); badge(0); }
  if (typeof Brief !== "undefined") Brief.refresh(id);
  if (App.S && v) v.update(App.S); window.scrollTo(0, 0);
  if (pendingSection) requestAnimationFrame(finishPendingSection);
  else if (raw !== want) requestAnimationFrame(() => scrollTarget($("sub-" + raw)));   // ancienne adresse : bloc repris
  if (App.routed) $("h-" + id)?.focus({ preventScroll: true }); App.routed = true;
  document.title = nameOf(id) + " · 0xHarpoon";
  $("pageMenuT").textContent = ROUTES.find((r) => r.id === id).s; $("pageMenu").open = false;
  document.querySelectorAll("#pageMenu [data-page]").forEach((a) => (a.dataset.page === id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
}
function badge(n) { const b = $("fluxBadge"); if (!b) return; b.hidden = !n; b.textContent = n > 99 ? "99+" : n; }

/* ---------- mise en ordre automatique de la vue affichée (toutes les pages) ----------
   Après chaque rendu : colonnes numériques alignées à droite (chiffres tabulaires), cellules longues coupées sur une ligne
   avec le texte complet en infobulle, tableaux réduits aux colonnes essentielles (le reste au clic), tableaux et listes au-delà de 15 entrées repliés derrière « Voir plus », sous-titre de
   page sur une ligne (clic pour le déplier). L'état « Voir plus » survit aux rafraîchissements en direct. */
/* ---------- raccourcis vers les blocs de la page ; sur téléphone, un bloc long est replié avec « Tout afficher » ---------- */
const Sections = (() => {
  const narrow = window.matchMedia("(max-width: 760px)"), opened = new Set(), FOLD = 420; let last = "";
  const title = (t) => { const c = t.cloneNode(true); c.querySelectorAll("button, .greek").forEach((x) => x.remove()); return c.textContent.trim().replace(/\s+/g, " "); };
  const label = (t) => { const s = title(t).split(/ [:(]|, /)[0]; return s.length > 34 ? s.slice(0, 33).trimEnd() + "…" : s; };
  const open = (p, key) => { opened.add(key); p.classList.remove("clip"); p.querySelector(":scope > .unclip")?.remove(); };
  function fold(v) {
    for (const p of v.querySelectorAll(".panel")) {
      const body = p.querySelector(":scope > .body"), t = p.querySelector(":scope > .head h2"); if (!body || !t || p.parentElement.closest(".panel")) continue;
      const key = v.id + "|" + title(t), long = narrow.matches && !opened.has(key) && body.scrollHeight > FOLD * 1.6;
      if (long === p.classList.contains("clip")) continue;
      if (!long) { p.classList.remove("clip"); p.querySelector(":scope > .unclip")?.remove(); continue; }
      p.classList.add("clip"); body.after(h("button", { class: "unclip", type: "button", "aria-label": "Tout afficher : " + title(t), onclick: () => { open(p, key); t.tabIndex = -1; t.focus({ preventScroll: true }); } }, "Tout afficher"));
      body.addEventListener("focusin", () => p.classList.contains("clip") && open(p, key));   // au clavier, rien ne reste caché
    }
  }
  function run(v) {
    const bar = $("sections"); if (!v || !bar) return; fold(v);
    const L = [...v.querySelectorAll(".panel > .head h2, .sechead h2")].filter((t) => t.getClientRects().length && title(t)), key = v.id + "|" + L.map(label).join("|");
    if (key === last && L.every((t, i) => bar.children[i]?._t === t)) return;
    last = key; bar.hidden = L.length < 3;
    bar.replaceChildren(...L.map((t) => { const b = h("button", { type: "button", title: title(t), onclick: () => { const p = t.closest(".panel") || t.closest(".view.sub") || t; if (p.classList.contains("clip")) open(p, v.id + "|" + title(t)); scrollTarget(p, true); mark(b); } }, label(t)); b._t = t; return b; })); bar.scrollLeft = 0; spy();
  }
  const mark = (b) => { for (const x of $("sections").children) x === b ? x.setAttribute("aria-current", "location") : x.removeAttribute("aria-current"); };
  let wait = false;
  function spy() { wait = false; const bar = $("sections"); if (!bar || bar.hidden) return; const y = ($("rail")?.offsetHeight || 0) + ($("subnav")?.offsetHeight || 0) + 40, on = [...bar.children].findLast((b) => b._t.getBoundingClientRect().top <= y) || null;
    if (on?.getAttribute("aria-current") === "location") return; mark(on); if (on) bar.scrollTo({ left: on.offsetLeft - bar.offsetLeft - 24 }); }
  window.addEventListener("scroll", () => { if (!wait) { wait = true; requestAnimationFrame(spy); } }, { passive: true });
  narrow.addEventListener("change", () => { last = ""; run(document.querySelector(".view:not([hidden])")); });
  return { run };
})();
const Tidy = (() => {
  const NUM = /^[−+\-]?\s?[$€]?\s?[−+\-]?\d[\d\s\u202f\u00a0.,]*\s?(%|×|x|k|M|Md|\$|R|¢|pts?|h|j|min|s|bp|pb)?(\s?·.*)?$|^—$|^–$/;
  const LIMIT = 15, expanded = new Set();
  // colonnes gardées à l'écran, par en-tête de tableau ; les autres passent dans le détail de la ligne (clic) ou « Toutes les colonnes »
  const KEEP = {
    "#|Compte|PnL mois|ROI mois|Capital|Biais|Plus grosses positions|Dernier mouvement": [1, 2, 4, 5], "Compte|Capital|PnL mois|ROI mois|Biais|Plus grosses positions": [0, 1, 2, 4], "#|Compte|PnL $|ROI|Capital|Volume": [1, 2, 3, 4], "#|Compte|PnL $|Volume": [1, 2, 3],
    "Événement|Scénario principal|Probabilité|24 h|Volume 24 h": [0, 1, 2, 3], "Actif|Température|T|τ 24 h|Hurst H|Phase": [0, 1, 5], "Heure|Compte|Marché ou actif|Sens|Prix|Montant": [0, 2, 3, 5],
    "Stratégie|Statut|Historique|Rendement excédentaire|Alpha annualisé|Statistique z (−4 à +4)": [0, 1, 3, 5], "Stratégie|Statut|Opérations|Rendement net|Statistique z (−4 à +4)|Commentaire": [0, 1, 3, 4],
    "Stratégie|Trades|Réussite|PF|Sortino|Calmar / RF|PSR|Espérance / trade|Max DD|Rendement|Verdict après coûts": [0, 1, 9, 10], "Actif|Micro − mid|Écart|Niveau 1|5 niveaux (1/k)|Pente de liquidité|MPS|Lecture": [0, 1, 6, 7],
    "Actif|Sens / pari|Entrée → sortie|PnL réalisé|Motif|Clôture": [0, 1, 3, 4], "Actif|Sens / pari|Entrée|Dernier prix|PnL latent|Taille virtuelle": [0, 1, 4, 5], "Stratégie|Trades|PF|PSR|Max DD|Rendement net|Vers D3": [0, 4, 5],
    "Actif|Volume 24 h|Participation|Coût A/R|dont impact|Saut p99|Ratio net / saut|Saut ex-ante|Asym. signée|Funding": [0, 1, 3, 6], "Stratégie|Source|Trades|Rendement net|Max DD|Barres disponibles": [0, 2, 3, 4], "Blueprint|Trades|PF|Max DD|Survie stress|Verdict": [0, 1, 2, 5],
    "Marché|Net||4 sem.|Centile 3 ans": [0, 1, 2, 4], "Indicateur|Dernier|1 mois|1 an|Tendance": [0, 1, 2, 4], "Série|Dernier|1 mois|1 an|Tendance": [0, 1, 2, 4], "Taux|Dernier|1 mois|1 an|": [0, 1, 2, 4],
    "Portefeuille|Rendement|Drawdown max|Phases BTC|En baisse (moy.)|Pire phase": [0, 1, 2, 5], "Compte|Catégories|PnL mois|Exposition|Positions actives": [0, 2, 3], "Actif|Top 20|Foule|Écart|Lecture": [0, 1, 3, 4], "Blueprint|Source|Statut|Intérêt|Compilé": [0, 2, 3],
    "Échéance|Vol. implicite|Écart put − call|Puts / calls|Max pain|Open interest": [0, 1, 4, 5], "Actif|Prix|7 j|30 j|Volatilité 30 j|60 jours": [0, 1, 3, 5], "Actif|24 h|Funding / an|Open interest|Grands comptes|Lecture": [0, 2, 3, 5],
    "Contrat|Stratégie|P météo|Ask|Edge|Profondeur|Ticket": [0, 1, 4, 6], "Tranche|Cote (ask)|P météo|Edge|Profondeur": [0, 1, 2, 3],
    "Sujet|Vues hier|vs moyenne|45 jours": [0, 1, 2, 3], "Marché|Comptes|Côté majoritaire|Total": [0, 1, 2, 3], "Poche|Gain net|Coûts|Verdict": [0, 1, 2, 3], "Heure||Catalyseur|+4 h|+24 h": [0, 1, 2, 3, 4],
  };
  // téléphone : une colonne de moins dans les tableaux les plus larges (elle rejoint le détail de la ligne)
  const NARROW = {
    "#|Compte|PnL mois|ROI mois|Capital|Biais|Plus grosses positions|Dernier mouvement": 4, "Compte|Capital|PnL mois|ROI mois|Biais|Plus grosses positions": 1, "#|Compte|PnL $|ROI|Capital|Volume": 4, "Événement|Scénario principal|Probabilité|24 h|Volume 24 h": 3,
    "Stratégie|Statut|Historique|Rendement excédentaire|Alpha annualisé|Statistique z (−4 à +4)": 5, "Stratégie|Statut|Opérations|Rendement net|Statistique z (−4 à +4)|Commentaire": 4, "Heure|Compte|Marché ou actif|Sens|Prix|Montant": 0,
    "Stratégie|Trades|Réussite|PF|Sortino|Calmar / RF|PSR|Espérance / trade|Max DD|Rendement|Verdict après coûts": 1, "Actif|Micro − mid|Écart|Niveau 1|5 niveaux (1/k)|Pente de liquidité|MPS|Lecture": 1, "Actif|Sens / pari|Entrée → sortie|PnL réalisé|Motif|Clôture": 4,
    "Actif|Sens / pari|Entrée|Dernier prix|PnL latent|Taille virtuelle": 5, "Stratégie|Trades|PF|PSR|Max DD|Rendement net|Vers D3": 2, "Stratégie|Source|Trades|Rendement net|Max DD|Barres disponibles": 2, "Blueprint|Trades|PF|Max DD|Survie stress|Verdict": 1,
    "Marché|Net||4 sem.|Centile 3 ans": 2, "Série|Dernier|1 mois|1 an|Tendance": 2, "Portefeuille|Rendement|Drawdown max|Phases BTC|En baisse (moy.)|Pire phase": 5, "Actif|Top 20|Foule|Écart|Lecture": 1, "Échéance|Vol. implicite|Écart put − call|Puts / calls|Max pain|Open interest": 5,
    "Indicateur|Dernier|1 mois|1 an|Tendance": 4, "Actif|24 h|Funding / an|Open interest|Grands comptes|Lecture": 3, "Contrat|Stratégie|P météo|Ask|Edge|Profondeur|Ticket": 1, "Sujet|Vues hier|vs moyenne|45 jours": 1, "Marché|Comptes|Côté majoritaire|Total": 1, "Poche|Gain net|Coûts|Verdict": 2, "Heure||Catalyseur|+4 h|+24 h": 3,
    "Actif|Volume 24 h|Participation|Coût A/R|dont impact|Saut p99|Ratio net / saut|Saut ex-ante|Asym. signée|Funding": 1,
  };
  // Tables de décision : toutes les métriques par défaut sur ordinateur ; mode compact sur téléphone.
  const expert = /^(Stratégie|Blueprint)\|/;
  const wide = new Map(), desktop = window.matchMedia("(min-width: 1024px)"), rowOpen = new Set(), clean = (t) => t.replace(/\s*[▲▼]\s*$/, "").replace(/^Ticket \(.*/, "Ticket").trim();
  const heads = (t) => [...(t.tHead?.rows[0]?.cells || [])].map((c) => clean(c.textContent));
  function setColumns(t) {
    const key = t.dataset.compactKey;
    const on = wide.has(key) ? wide.get(key) : t.dataset.expert === "1" && desktop.matches;
    t.classList.toggle("allcols", on);
    if (t._columnsBtn) { t._columnsBtn.setAttribute("aria-pressed", String(on)); t._columnsBtn.textContent = on ? "Colonnes essentielles" : "Toutes les colonnes"; }
  }
  desktop.addEventListener("change", () => document.querySelectorAll('table[data-compact="1"]').forEach(setColumns));
  function compact(t, key) {
    if (!t.dataset.compact) {
      const H = heads(t), keep = KEEP[H.join("|")]; t.dataset.compact = keep ? "1" : "0"; if (!keep) return;
      H.forEach((_, i) => keep.includes(i) || t.classList.add("hc" + (i + 1)));
      const nar = NARROW[H.join("|")]; if (nar != null) t.classList.add("nc" + (nar + 1)); if (keep.length === H.length) t.classList.add("full");
      t.classList.add("compactable"); t.dataset.compactKey = key; t.dataset.expert = expert.test(H.join("|")) ? "1" : "0";
      const btn = h("button", { type: "button", class: "linkbtn", onclick: () => { wide.set(key, !t.classList.contains("allcols")); setColumns(t); } });
      t._columnsBtn = btn; setColumns(t);
      const bar = h("div", { class: "xbar" }, h("span", {}, "Cliquez une ligne pour le détail"), btn); bar._t = t; (t.closest(".scroll") || t).after(bar);
      const act = (e) => { if (e.target.closest("a, button, input, summary")) return; const tr = e.target.closest("tr[data-x]"); if (!tr) return; if (e.type === "keydown") { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); }
        const k = key + tr.cells[0].textContent; tr.nextElementSibling?.classList.contains("xrow") ? (tr.nextElementSibling.remove(), rowOpen.delete(k), tr.setAttribute("aria-expanded", "false")) : (rowOpen.add(k), openRow(t, tr)); };
      t.addEventListener("click", act); t.addEventListener("keydown", act);
    }
    if (t.dataset.compact !== "1") return;
    for (const tr of t.tBodies[0]?.rows || []) {
      if (tr.dataset.x != null || tr.classList.contains("xrow") || tr.classList.contains("detail") || tr.cells.length < 3) continue;
      const det = tr.nextElementSibling?.classList.contains("detail") ? tr.nextElementSibling : null;
      if (det) { if (!det.querySelector(".xrow")) det.cells[0].prepend(extras(t, tr)); continue; }
      if (tr.classList.contains("row") || tr.classList.contains("ck-row")) continue;   // la ligne a déjà son propre détail, complété à l'ouverture
      tr.dataset.x = ""; tr.tabIndex = 0; tr.setAttribute("aria-expanded", "false"); if (rowOpen.has(key + tr.cells[0].textContent)) openRow(t, tr);
    }
  }
  // copie des cellules masquées ; les boutons copiés renvoient vers l'original
  function extras(t, tr) {
    const H = heads(t);
    return h("dl", { class: "xrow xlist" }, ...H.map((l, i) => { const c = tr.cells[i]; if (!c || getComputedStyle(c).display !== "none" && c.scrollWidth <= c.clientWidth + 1) return null; const v = h("dd", {}, ...[...c.childNodes].map((n) => n.cloneNode(true)));
      if (!v.textContent.trim() && !v.querySelector("svg")) return null; const o = c.querySelectorAll("button"); v.querySelectorAll("button").forEach((b, j) => { b.onclick = (e) => { e.stopPropagation(); o[j]?.click(); }; }); return h("div", {}, h("dt", {}, l || "Tendance"), v); }).filter(Boolean));
  }
  function openRow(t, tr) { tr.setAttribute("aria-expanded", "true"); tr.after(h("tr", { class: "xrow" }, h("td", { colspan: tr.cells.length }, extras(t, tr)))); }
  const isNum = (td) => { const t = td.textContent.trim(); return t !== "" && NUM.test(t) && !td.querySelector("button, a[href^='http']"); };
  function table(t, key) {
    if (t.dataset.tidy) return;
    t.dataset.tidy = "1";
    const host0 = t.closest(".scroll") || t; for (let n = host0.nextElementSibling; n?.matches(".xbar, .more-btn"); ) { const x = n; n = n.nextElementSibling; if (!x._t?.isConnected) x.remove(); }   // barres du tableau précédent
    const head = [...(t.tHead?.rows[0]?.cells || [])], rows = [...(t.tBodies[0]?.rows || [])].filter((r) => !r.classList.contains("detail") && !r.classList.contains("xrow"));
    const ncol = Math.max(head.length, ...rows.slice(0, 30).map((r) => r.cells.length));
    for (let c = 0; c < ncol; c++) {
      const cells = rows.map((r) => r.cells[c]).filter((x) => x && x.colSpan === 1 && x.textContent.trim() !== "" && x.textContent.trim() !== "—");
      if (cells.length && cells.filter(isNum).length / cells.length >= 0.7) { head[c]?.classList.add("num"); rows.forEach((r) => r.cells[c]?.colSpan === 1 && r.cells[c].classList.add("num")); }
    }
    for (const r of rows) for (const td of r.cells) { const s = td.textContent.trim(); if (s.length > 34 && !td.title) td.title = s; }
    if (t.dataset.noFold !== "1" && rows.length > LIMIT + 5 && !expanded.has(key)) {
      rows.slice(LIMIT).forEach((r) => { r.classList.add("tidy-hidden"); const n = r.nextElementSibling; if (n?.classList.contains("detail")) n.classList.add("tidy-hidden"); });
      const host = t.closest(".scroll") || t;
      const more = h("button", { type: "button", class: "more-btn", onclick: (e) => { expanded.add(key); t.querySelectorAll(".tidy-hidden").forEach((x) => x.classList.remove("tidy-hidden")); e.currentTarget.remove(); } }, `Voir plus (${rows.length - LIMIT})`); more._t = t; host.after(more);
    }
  }
  function list(box, key) {
    if (box.dataset.tidy) return;
    box.dataset.tidy = "1";
    const items = [...box.children].filter((x) => x.matches(".ev, .nrow, .orow, .card, li"));
    if (items.length <= LIMIT + 5 || expanded.has(key)) return;
    items.slice(LIMIT).forEach((x) => x.classList.add("tidy-hidden"));
    const more = h("button", { type: "button", class: "more-btn", onclick: (e) => { expanded.add(key); items.forEach((x) => x.classList.remove("tidy-hidden")); e.currentTarget.remove(); } }, `Voir plus (${items.length - LIMIT})`); more._t = box; for (let n = box.nextElementSibling; n?.matches(".more-btn") && !n._t?.isConnected; n = box.nextElementSibling) n.remove(); box.after(more);
  }
  function run(view) {
    if (!view || view.hidden) return;
    const id = view.id;
    view.querySelectorAll("table").forEach((t, i) => { const key = `${id}:t${i}:${t.tHead?.textContent.slice(0, 40) || ""}`; table(t, key); compact(t, key); });
    view.querySelectorAll(".feed, .nlist, .evlist, ul.log").forEach((b, i) => list(b, `${id}:l${i}`));
    const p = view.querySelector(".pagehead p");
    if (p && !p.dataset.tidy) { p.dataset.tidy = "1"; p.title = "Cliquer pour lire la présentation complète"; p.onclick = () => p.classList.toggle("open"); }
  }
  let pending = false;
  const schedule = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; const v = document.querySelector(".view:not([hidden])"); run(v); Sections.run(v); finishPendingSection(); }); };
  return { run, start() { new MutationObserver(schedule).observe($("stage"), { childList: true, subtree: true }); schedule(); } };
})();
