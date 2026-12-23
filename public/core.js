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
function panel(title, { sub, tools, noteText } = {}, ...body) {
  const head = h("div", { class: "head" }, h("h2", {}, title), sub ? h("span", { class: "muted", title: typeof sub === "string" ? sub : null }, sub) : null, tools ? h("div", { class: "sp" }, tools) : null);
  return h("section", { class: "panel" }, head, h("div", { class: "body" }, body),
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
/* ---------- navigation : 3 onglets, toutes les pages visibles en pastilles sous l'onglet ----------
   Chaque route reste une section #v-<id> ; sp = onglet, s = libellé court de la pastille, arch = travaux exploratoires (rangés après).
   Les anciennes adresses (#xasset, #news, #calc…) sont redirigées par ALIAS, puis la page descend jusqu'au bloc visé. */
const SPACES = [
  { id: "cockpit", t: "Vue d'ensemble", k: "1", ic: "M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z" },
  { id: "baleines", t: "Signaux", k: "2", ic: "M3 12h4l3-8 4 16 3-8h4" },
  { id: "ligues", t: "Stratégies", k: "3", ic: "M4 20V10M10 20V4M16 20v-7M21 20H3" },
];
const ROUTES = [
  { id: "cockpit", t: "Vue d'ensemble", s: "Synthèse", sp: "cockpit" }, { id: "sent", t: "Boussole", s: "Positionnement", sp: "cockpit" },
  { id: "macro", t: "Liquidité & Macro", s: "Taux et macro", sp: "cockpit" }, { id: "xasset", t: "Marchés, Funding & Liquidations", s: "Prix et funding", sp: "cockpit" },
  { id: "cal", t: "Calendrier & Probabilités", s: "Calendrier", sp: "cockpit" }, { id: "globe", t: "Géopolitique", s: "Géopolitique", sp: "cockpit" },
  { id: "dirs", t: "Signaux", s: "Par actif", sp: "baleines" }, { id: "baleines", t: "Grands comptes et mouvements", s: "Comptes", sp: "baleines" }, { id: "flux", t: "Journal des flux", s: "Flux", sp: "baleines" },
  { id: "hl", t: "Hyperliquid en détail", s: "Hyperliquid", sp: "baleines" }, { id: "pm", t: "Polymarket en détail", s: "Polymarket", sp: "baleines" }, { id: "zephyr", t: "Zéphyr", s: "Météo", sp: "baleines" },
  { id: "chimera", t: "Chimera", s: "Écarts", sp: "baleines", arch: true }, { id: "labo", t: "Labo Alpha", s: "Microstructure", sp: "baleines", arch: true },
  { id: "ligues", t: "Ligues D1 → D3", s: "Suivi", sp: "ligues" }, { id: "juge", t: "Validation statistique", s: "Validation", sp: "ligues" }, { id: "alloc", t: "Allocation D3", s: "Allocation", sp: "ligues" },
  { id: "manuel", t: "Mon Portefeuille", s: "Portefeuille", sp: "ligues" }, { id: "fonds", t: "Fonds Alpha", s: "Fonds Alpha", sp: "ligues" }, { id: "shadowopt", t: "Shadow-Opt", s: "Paramètres", sp: "ligues" },
  { id: "xalpha", t: "X Alpha", s: "Veille", sp: "ligues", arch: true },
];
// anciennes pages : intégrées à une autre (fold) ou retirées (paper : livre « Paper trading LLM » retiré le 11/12/2026 → Ligues & Labo)
const ALIAS = { dash: "cockpit", funding: "xasset", histo: "sent", social: "flux", news: "flux", calc: "xasset", edge: "dirs", cot: "macro", opts: "xasset", liq: "xasset", odds: "cal", tape: "flux",
  portefeuille: "alloc", paper: "ligues" };
// nom en clair, à quoi sert la page, nom interne (celui des fichiers et du code)
const INFO = {
  cockpit: ["Vue d'ensemble", "Recherche systématique multi-marchés : état des stratégies, positionnement et événements de marché. Capital fictif, aucun ordre réel."],
  dirs: ["Signaux par actif", "Par actif : facteurs haussiers, facteurs baissiers et signal agrégé."],
  sent: ["Positionnement des grands comptes", "Exposition nette, acheteuse ou vendeuse, des principaux comptes Hyperliquid et Polymarket.", "Boussole"],
  juge: ["Validation statistique", "Significativité, tests multiples, alpha, coûts et longueur d'historique : cinq contrôles par stratégie."],
  ligues: ["Suivi des stratégies", "Du laboratoire synthétique (D1) à la simulation sur prix observés (D2), puis à la sélection (D3). Paramètres gelés, capital fictif.", "Ligues D1 → D3"],
  fonds: ["Études du Fonds Alpha", "Onze stratégies issues de la littérature académique, testées sur la période postérieure à leur publication."],
  shadowopt: ["Sensibilité aux paramètres", "Comparaison appariée entre chaque stratégie et sa version reparamétrée, à partir de la même date et du même capital.", "Shadow-Opt"],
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
const EXTRA = [["ledger.html", "Registre"], ["studio.html", "Studio"], ["agentic-trading.html", "Agentic Trading"], ["prop-lab.html", "Prop firms"]];   // pages annexes, onglet Stratégies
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
  const tabs = h("nav", { class: "tabs", id: "tabs", "aria-label": "Navigation principale" }, ...SPACES.map((s) => h("a", { class: "tab", id: "sp-" + s.id, href: "#" + ROUTES.find((r) => r.sp === s.id).id, title: `Touche ${s.k}` }, icon(s.ic), h("span", {}, s.t))));
  const badgeP = h("span", { class: "paper", title: "Argent fictif : aucun ordre réel n'est transmis" }, "PAPER");
  top.append(logo, tabs, h("div", { class: "topend" }, badgeP, h("div", { class: "refresh-age", id: "refreshAge" }),
    h("div", { class: "refresh-box" }, h("button", { class: "refresh", id: "refreshBtn", type: "button", onclick: () => App.requestRefresh && App.requestRefresh() }, icon("M20 12a8 8 0 11-2.6-5.9M20 4v5h-5"), h("span", { id: "refreshLbl" }, "Actualiser")))));
  // pages de l'onglet : toutes visibles, à la ligne si besoin
  const link = (r) => h("a", { class: "pill", href: "#" + r.id, id: "nav-" + r.id, title: nameOf(r.id) }, r.s, r.id === "flux" ? h("span", { class: "badge", id: "fluxBadge", hidden: "", title: "nouveaux mouvements" }) : null);
  const sub = h("div", { class: "subnav", id: "subnav" }, ...SPACES.map((s) => { const rs = ROUTES.filter((r) => r.sp === s.id);
    return h("nav", { class: "pills", id: "pages-" + s.id, "aria-label": "Pages : " + s.t, hidden: "" }, ...rs.map(link), ...(s.id === "ligues" ? [...EXTRA.map(([u, t]) => h("a", { class: "pill", href: u }, t, h("span", { class: "ext", "aria-hidden": "true" }, "↗"))),
      h("button", { class: "pill", id: "vaultPill", type: "button", onclick: () => typeof Vault !== "undefined" && Vault.toggle() }, "Quant Vault")] : [])); }));
  const stage = $("stage"); stage.prepend(sub);
  document.body.append(h("div", { class: "toast", id: "toast", role: "status", "aria-live": "polite" }), h("div", { class: "modal", id: "modal", hidden: "", role: "dialog", "aria-modal": "true", "aria-labelledby": "modalT" }));
  for (const r of ROUTES) stage.append(h("section", { class: "view", id: "v-" + r.id, hidden: "", "aria-labelledby": "h-" + r.id }));
  // état des sources : toujours visible en bas de page
  stage.append(h("footer", { class: "status" }, h("span", { class: "live" }, h("span", { class: "dot", id: "dot" }), h("span", { id: "liveTxt" }, "connexion…")), h("b", {}, "Fraîcheur des sources"), h("div", { id: "ages" }), h("span", {}, "Capital fictif, aucun ordre réel.")));
  stage.append(h("details", { class: "how", id: "erratum" }, h("summary", {}, "Correction du 23 décembre 2026 : contrats Polymarket mal lus"), h("p", {}, "Jusqu'au 23 décembre 2026, le robot, en argent fictif, lisait mal certains contrats Polymarket. “hit (LOW)” était pris pour une hausse, sur NVIDIA et aussi sur d'autres actifs comme l'or, l'argent ou le pétrole. Un chiffre d'affaires de NVIDIA était pris pour un cours. Sans date officielle, des contrats terminés pouvaient être reportés d'un an, et un contrat du type “December 21-27” était lu comme finissant le premier jour. Des signaux et des propositions d'achat ou de vente affichés avant cette date étaient donc faux. Les relevés et opérations passés sont conservés tels quels. Aucune opération retrouvée dans les ligues archivées ne portait directement sur les contrats “hit (LOW)” ou sur le chiffre d'affaires, mais au moins deux opérations fictives sur NVIDIA, les 15 et 22 décembre, ont été ouvertes à partir d'un signal lu à l'envers. L'effet complet sur les ligues, et l'effet sur le livre principal retiré le 11 décembre, n'ont pas été mesurés.")));
  // touches 1 à 3 : changer d'onglet (hors champs de saisie et hors Quant Vault)
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") || e.target?.isContentEditable || document.documentElement.classList.contains("vault-open")) return;
    const s = SPACES.find((x) => x.k === e.key); if (s) location.hash = lastIn[s.id] || ROUTES.find((r) => r.sp === s.id).id;
  });
}
App.refresh = () => { if (!App.S) return; const v = App.views[App.cur]; if (v) { App.keep(() => v.update(App.S)); } };
App.keep = (fn) => { const y = window.scrollY; fn(); window.scrollTo(0, y); };
function route() {
  const raw = location.hash.slice(1), want = ALIAS[raw] || raw, id = ROUTES.some((r) => r.id === want && App.views[r.id]) ? want : "cockpit";
  const prev = App.cur; if (prev && prev !== id && App.views[prev]?.leave) App.views[prev].leave();
  if (typeof Greek !== "undefined") Greek.close();
  App.cur = id; const sp = spaceOf(id); lastIn[sp] = id;
  for (const r of ROUTES) { $("v-" + r.id).hidden = r.id !== id; const n = $("nav-" + r.id); id === r.id ? n.setAttribute("aria-current", "page") : n.removeAttribute("aria-current"); }
  for (const s of SPACES) { const on = s.id === sp, t = $("sp-" + s.id); $("pages-" + s.id).hidden = !on; on ? t.setAttribute("aria-current", "true") : t.removeAttribute("aria-current"); if (on) t.href = "#" + id; }
  const v = App.views[id], box = $("v-" + id);
  if (v && !App.inited[id]) {
    const inf = INFO[id] || [], how = [v.sub, inf[2] ? `Nom interne du module : ${inf[2]}.` : null].filter(Boolean);
    box.append(h("div", { class: "pagehead" }, h("h1", { id: "h-" + id, tabindex: "-1" }, nameOf(id), ...v.title().filter((x) => x?.classList?.contains("greek"))), inf[1] ? h("p", {}, inf[1]) : null));
    if (typeof Brief !== "undefined") Brief.mount(id, box);
    if (how.length) box.append(h("details", { class: "how" }, h("summary", {}, "Méthodologie"), h("p", {}, how.join(" "))));
    v.init(box); App.inited[id] = true;
  }
  if (id === "flux") { App.seenEv = App.S?.events.length ? App.S.events[0].t : Date.now(); badge(0); }
  if (typeof Brief !== "undefined") Brief.refresh(id);
  if (App.S && v) v.update(App.S); window.scrollTo(0, 0);
  if (raw !== want) requestAnimationFrame(() => $("sub-" + raw)?.scrollIntoView({ block: "start", behavior: "auto" }));   // ancienne adresse : descendre jusqu'au bloc qui a repris la page
  if (App.routed) $("h-" + id)?.focus({ preventScroll: true }); App.routed = true;
  document.title = nameOf(id) + " · 0xHarpoon";
}
function badge(n) { const b = $("fluxBadge"); if (!b) return; b.hidden = !n; b.textContent = n > 99 ? "99+" : n; }

/* ---------- mise en ordre automatique de la vue affichée (toutes les pages) ----------
   Après chaque rendu : colonnes numériques alignées à droite (chiffres tabulaires), cellules longues coupées sur une ligne
   avec le texte complet en infobulle, tableaux réduits aux colonnes essentielles (le reste au clic), tableaux et listes au-delà de 15 entrées repliés derrière « Voir plus », sous-titre de
   page sur une ligne (clic pour le déplier). L'état « Voir plus » survit aux rafraîchissements en direct. */
const Tidy = (() => {
  const NUM = /^[−+\-]?\s?[$€]?\s?[−+\-]?\d[\d\s\u202f\u00a0.,]*\s?(%|×|x|k|M|Md|\$|R|¢|pts?|h|j|min|s|bp|pb)?(\s?·.*)?$|^—$|^–$/;
  const LIMIT = 10, expanded = new Set();
  // colonnes gardées à l'écran, par en-tête de tableau ; les autres passent dans le détail de la ligne (clic) ou « Toutes les colonnes »
  const KEEP = {
    "#|Compte|PnL mois|ROI mois|Capital|Biais|Plus grosses positions|Dernier mouvement": [1, 2, 4, 5], "Compte|Capital|PnL mois|ROI mois|Biais|Plus grosses positions": [0, 1, 2, 4], "#|Compte|PnL $|ROI|Capital|Volume": [1, 2, 3, 4], "#|Compte|PnL $|Volume": [1, 2, 3],
    "Événement|Scénario principal|Probabilité|24 h|Volume 24 h": [0, 1, 2, 3], "Actif|Température|T|τ 24 h|Hurst H|Phase": [0, 1, 5], "Heure|Compte|Marché ou actif|Sens|Prix|Montant": [0, 2, 3, 5],
    "Stratégie|Statut|Historique|Rendement excédentaire|Alpha annualisé|Statistique z (−4 à +4)": [0, 1, 3, 5], "Stratégie|Statut|Opérations|Rendement net|Statistique z (−4 à +4)|Commentaire": [0, 1, 3, 4],
    "Stratégie|Trades|Réussite|PF|Sortino|Calmar / RF|PSR|Espérance / trade|Max DD|Rendement|Verdict après coûts": [0, 1, 9, 10], "Actif|Micro − mid|Écart|Niveau 1|5 niveaux (1/k)|Pente de liquidité|MPS|Lecture": [0, 1, 6, 7],
    "Actif|Sens / pari|Entrée → sortie|PnL réalisé|Motif|Clôture": [0, 1, 3, 4], "Actif|Sens / pari|Entrée|Dernier prix|PnL latent|Taille virtuelle": [0, 1, 4, 5], "Stratégie|Trades|PF|PSR|Max DD|Vers D3": [0, 1, 2, 5],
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
    "Actif|Sens / pari|Entrée|Dernier prix|PnL latent|Taille virtuelle": 5, "Stratégie|Trades|PF|PSR|Max DD|Vers D3": 1, "Stratégie|Source|Trades|Rendement net|Max DD|Barres disponibles": 2, "Blueprint|Trades|PF|Max DD|Survie stress|Verdict": 1,
    "Marché|Net||4 sem.|Centile 3 ans": 2, "Série|Dernier|1 mois|1 an|Tendance": 2, "Portefeuille|Rendement|Drawdown max|Phases BTC|En baisse (moy.)|Pire phase": 5, "Actif|Top 20|Foule|Écart|Lecture": 1, "Échéance|Vol. implicite|Écart put − call|Puts / calls|Max pain|Open interest": 5,
    "Indicateur|Dernier|1 mois|1 an|Tendance": 4, "Actif|24 h|Funding / an|Open interest|Grands comptes|Lecture": 3, "Contrat|Stratégie|P météo|Ask|Edge|Profondeur|Ticket": 1, "Sujet|Vues hier|vs moyenne|45 jours": 1, "Marché|Comptes|Côté majoritaire|Total": 1, "Poche|Gain net|Coûts|Verdict": 2, "Heure||Catalyseur|+4 h|+24 h": 3,
    "Actif|Volume 24 h|Participation|Coût A/R|dont impact|Saut p99|Ratio net / saut|Saut ex-ante|Asym. signée|Funding": 1,
  };
  const wide = new Set(), rowOpen = new Set(), clean = (t) => t.replace(/\s*[▲▼]\s*$/, "").replace(/^Ticket \(.*/, "Ticket").trim();
  const heads = (t) => [...(t.tHead?.rows[0]?.cells || [])].map((c) => clean(c.textContent));
  function compact(t, key) {
    if (!t.dataset.compact) {
      const H = heads(t), keep = KEEP[H.join("|")]; t.dataset.compact = keep ? "1" : "0"; if (!keep) return;
      H.forEach((_, i) => keep.includes(i) || t.classList.add("hc" + (i + 1)));
      const nar = NARROW[H.join("|")]; if (nar != null) t.classList.add("nc" + (nar + 1)); if (keep.length === H.length) t.classList.add("full");
      t.classList.add("compactable"); if (wide.has(key)) t.classList.add("allcols");
      const btn = h("button", { type: "button", class: "linkbtn", "aria-pressed": String(wide.has(key)), onclick: () => { const on = t.classList.toggle("allcols"); on ? wide.add(key) : wide.delete(key); btn.setAttribute("aria-pressed", String(on)); btn.textContent = on ? "Colonnes essentielles" : "Toutes les colonnes"; } }, wide.has(key) ? "Colonnes essentielles" : "Toutes les colonnes");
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
    if (rows.length > LIMIT + 5 && !expanded.has(key)) {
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
  const schedule = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; run(document.querySelector(".view:not([hidden])")); }); };
  return { run, start() { new MutationObserver(schedule).observe($("stage"), { childList: true, subtree: true }); schedule(); } };
})();
