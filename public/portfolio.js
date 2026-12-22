"use strict";
/* Onglet « Mon Portefeuille » (#manuel) : trading manuel sur 10 000 $ virtuels, sans règle forcée, comparé au livre
   Paper (consensus IA) et aux stratégies D2 / D3 (formules). Moteur : portfolio_core.js (ManualBook) ; marché :
   markets.js (tout Hyperliquid, dex HIP-3 compris, et Polymarket). Prix relus à l'ouverture, toutes les 15 min et au
   bouton « Actualiser les prix ».
   Persistance : localStorage (automatique), export / import JSON, et synchronisation facultative sur GitHub : fichier
   data/paper/manual_portfolio.json de la branche « manual » du dépôt (jeton personnel saisi dans les réglages, gardé dans
   ce navigateur seulement). Branche dédiée : un envoi sur main relancerait « Mise à jour des données », et la branche
   state est réécrite en entier par les workflows. */
App.views.manuel = (() => {
  const MB = globalThis.ManualBook, KEY = "0xh.manual.v1", SKEY = "0xh.manual.sync", REFRESH_MS = 15 * 60e3;
  const z = {}, ui = { q: "", venue: "all", sel: null, side: "long", lev: 3, amount: 1000, unit: "usd", stop: "", tp: "", notes: "", edit: null, msg: null };
  let book = null, marks = {}, bench = null, timer = null, pushT = null, sync = { status: null };
  const usd = (x, d = 2) => (x == null || !Number.isFinite(x) ? "—" : `${x < 0 ? "−" : ""}${Math.abs(x).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d })} $`);
  const pct = (x, d = 2) => (x == null || !Number.isFinite(x) ? "—" : `${x > 0 ? "+" : ""}${(x * 100).toFixed(d)} %`);
  const px = (x) => (x == null || !Number.isFinite(x) ? "—" : x >= 1000 ? x.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) : x >= 1 ? x.toFixed(3) : x.toFixed(4));
  const when = (t) => (t ? new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
  // Polymarket : pari OUI / NON (issue achetée) au lieu de LONG / SHORT ; prix en probabilité de l'issue pariée
  const betChip = (key, side) => { const b = MB.pmBet(key, side); return h("span", { class: "chip " + (b.bet === "Oui" ? "up" : b.bet === "Non" ? "down" : "neutral"), title: "Pari Polymarket : issue achetée" }, b.bet === "Oui" || b.bet === "Non" ? b.bet.toUpperCase() : b.bet); };
  const prob = (key, side, p) => { const v = MB.pmBet(key, side).conv(p); return v == null ? "—" : `${(v * 100).toFixed(1)} %`; };
  const say = (msg, kind = "ok") => { ui.msg = { msg, kind }; if (typeof toast === "function") toast(msg, kind === "err" ? "err" : ""); };

  /* ---------- persistance ---------- */
  const cfg = () => { try { return { repo: defaultRepo(), branch: "manual", path: "data/paper/manual_portfolio.json", token: "", auto: true, ...JSON.parse(localStorage.getItem(SKEY) || "{}") }; } catch { return { repo: defaultRepo(), branch: "manual", path: "data/paper/manual_portfolio.json", token: "", auto: true }; } };
  function defaultRepo() { const hst = location.hostname, seg = location.pathname.split("/").filter(Boolean)[0]; return hst.endsWith(".github.io") && seg ? `${hst.split(".")[0]}/${seg}` : "eclin-hub/0xHarpoon"; }
  function load() { try { const b = JSON.parse(localStorage.getItem(KEY) || "null"); return MB.validate(b) ? b : MB.newBook(); } catch { return MB.newBook(); } }
  function save({ push = true } = {}) {
    localStorage.setItem(KEY, JSON.stringify(book));
    const c = cfg();
    if (push && c.token && c.auto) { clearTimeout(pushT); pushT = setTimeout(() => ghPush().catch((e) => { sync.status = "échec de l'envoi : " + e.message; render(); }), 4000); }
  }
  const b64e = (s) => { const u = new TextEncoder().encode(s); let bin = ""; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(bin); };
  const b64d = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
  async function gh(method, path, body) {
    const c = cfg();
    const r = await fetch(`https://api.github.com/repos/${c.repo}/${path}`, { method, headers: { authorization: `Bearer ${c.token}`, accept: "application/vnd.github+json", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
    return r.json();
  }
  async function ghPull() {
    const c = cfg(); if (!c.token) throw new Error("jeton GitHub absent");
    const f = await gh("GET", `contents/${c.path}?ref=${encodeURIComponent(c.branch)}`);
    if (!f) return null;
    const remote = JSON.parse(b64d(f.content));
    return MB.validate(remote) ? remote : null;
  }
  async function ghPush() {
    const c = cfg(); if (!c.token) throw new Error("jeton GitHub absent");
    if (!(await gh("GET", `git/ref/heads/${encodeURIComponent(c.branch)}`))) {   // branche dédiée créée depuis la branche par défaut
      const repo = await gh("GET", ""), base = await gh("GET", `git/ref/heads/${encodeURIComponent(repo.default_branch)}`);
      await gh("POST", "git/refs", { ref: `refs/heads/${c.branch}`, sha: base.object.sha });
    }
    const cur = await gh("GET", `contents/${c.path}?ref=${encodeURIComponent(c.branch)}`);
    await gh("PUT", `contents/${c.path}`, { message: `portefeuille manuel ${new Date().toISOString().slice(0, 16)}Z`, content: b64e(JSON.stringify(book, null, 1)), branch: c.branch, ...(cur?.sha ? { sha: cur.sha } : {}) });
    sync.status = `envoyé sur ${c.repo}@${c.branch} (${when(Date.now())})`; render();
  }
  async function syncNow() {
    try {
      sync.status = "synchronisation…"; render();
      const remote = await ghPull(), win = MB.newest(book, remote);
      if (remote && win === remote) { book = remote; save({ push: false }); sync.status = `état distant plus récent repris (${when(remote.updatedAt)})`; await refresh(); }
      else { await ghPush(); }
    } catch (e) { sync.status = "échec : " + e.message; }
    render();
  }

  /* ---------- prix ---------- */
  async function refresh() {
    try {
      marks = await Markets.marks(book.positions.map((p) => ({ key: p.key, venue: p.venue, meta: p.meta })));
      if (ui.sel) { const list = await Markets.all(); const s = list.find((x) => x.key === ui.sel.key); if (s) ui.sel = s; }
      const r = MB.markAll(book, marks, Date.now());
      for (const c of r.closed) say(`Position clôturée automatiquement (${c.reason})`, c.reason === "liquidation" ? "err" : "ok");
      save({ push: r.closed.length > 0 });
    } catch (e) { say("Prix indisponibles : " + e.message, "err"); }
    render();
  }
  async function loadBench() {
    const base = App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/";
    if (!base) return;
    try {
      const get = (f) => fetch(base + f + (App.PAGES ? "?t=" + Date.now() : ""), { cache: "no-store" });
      const [re, rl] = await Promise.all([get("equity_curve.jsonl"), get("leagues.json")]);
      const eq = re.ok ? (await re.text()).split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
      bench = { eq, lg: rl.ok ? await rl.json() : null };
    } catch { bench = { eq: [], lg: null }; }
    render();
  }

  /* ---------- rendu ---------- */
  const st = () => MB.stats(book, marks);
  function head() {
    const s = st();
    return h("div", { class: "kpis" },
      kpi("Équité", usd(s.equity), `départ ${usd(book.capital, 0)} · ${pct(s.totalReturn)}`, cls(s.totalReturn)),
      kpi("Liquidités", usd(s.cash), `exposition ${usd(s.exposure, 0)}`),
      kpi("PnL réalisé / latent", `${usd(s.realized)}`, `latent ${usd(s.unrealized)}`, cls(s.realized + s.unrealized)),
      kpi("Trades clos", String(s.trades), s.winRate == null ? "—" : `réussite ${pct(s.winRate, 0).replace("+", "")} · DD max ${pct(-s.maxDrawdown)}`),
      kpi("Prix", book.markedAt ? when(book.markedAt) : "jamais relevés", "toutes les 15 min", ""));
  }

  function ticket() {
    const results = h("div", { class: "mresults" });
    const input = h("input", { type: "search", placeholder: "BTC, HYPE, xyz:NVDA, pétrole, élection…", value: ui.q, "aria-label": "Chercher un actif" });
    const fill = async () => {
      const list = await Markets.all(), rows = Markets.search(list, ui.q, { venue: ui.venue, limit: 12 });
      results.replaceChildren(...(ui.q ? rows.map((x) => h("button", { type: "button", class: "mrow", onclick: () => { ui.sel = x; ui.q = ""; ui.lev = x.venue === "pm" ? 1 : Math.min(ui.lev, x.maxLev || 20); render(); } },
        h("span", {}, tag(x.venue === "pm" ? "pm" : "hl", x.venue === "pm" ? "PM" : x.dex ? `HIP-3 ${x.dex}` : "HL")), " ", h("b", {}, x.venue === "pm" ? `${x.name} · ${x.outcome}` : x.name),
        h("span", { class: "muted mono", style: "margin-left:auto" }, px(x.mark), " ", h("span", { class: cls(x.chg) }, pct(x.chg, 1))))) : []),
        ui.q && !rows.length ? h("div", { class: "muted", style: "padding:6px" }, Markets.errors().length ? Markets.errors().join(" · ") : "Aucun actif trouvé.") : "");
    };
    input.addEventListener("input", () => { ui.q = input.value; fill(); });
    const venue = h("div", { class: "seg", role: "group", "aria-label": "Marché" }, [["all", "Tous"], ["hl", "Hyperliquid"], ["hip3", "HIP-3"], ["pm", "Polymarket"]].map(([k, l]) =>
      h("button", { type: "button", "aria-pressed": String(ui.venue === k), onclick: () => { ui.venue = k; render(); } }, l)));
    if (ui.q) fill();
    const s = ui.sel, isPm = s?.venue === "pm", maxLev = isPm ? 1 : Math.min(MB.MAX_LEV, s?.maxLev || MB.MAX_LEV);
    const margin = ui.unit === "pct" ? (MB.equityOf(book, marks) * (Number(ui.amount) || 0)) / 100 : Number(ui.amount) || 0, lev = isPm ? 1 : Math.min(ui.lev, maxLev);
    const liq = s && !isPm ? s.mark * (1 - (ui.side === "short" ? -1 : 1) * MB.LIQ_LOSS / lev) : null;
    const field = (label, el) => h("div", { class: "field" }, h("label", {}, label), el);
    const num = (k, ph) => { const e = h("input", { type: "number", step: "any", min: "0", value: ui[k], placeholder: ph }); e.addEventListener("input", () => { ui[k] = e.value; }); e.addEventListener("change", render); return e; };
    const levIn = h("input", { type: "range", min: "1", max: String(maxLev), value: String(lev), disabled: isPm ? "" : null, "aria-label": "Levier" });
    levIn.addEventListener("input", () => { ui.lev = Number(levIn.value); levOut.textContent = `${ui.lev}×`; });
    levIn.addEventListener("change", render);
    const levOut = h("b", { class: "mono" }, `${lev}×`);
    const notes = h("textarea", { rows: "2", placeholder: "Thèse, catalyseur, horizon (facultatif)", style: "width:100%;resize:vertical" }, ui.notes);
    notes.addEventListener("input", () => { ui.notes = notes.value; });
    const go = () => {
      if (!s) return say("Choisis d'abord un actif.", "err");
      const r = MB.open(book, { key: s.key, venue: s.venue, name: isPm ? `${s.name} · ${s.outcome}` : s.name, side: isPm ? "long" : ui.side, lev, amount: Number(ui.amount), unit: ui.unit,
        stop: Number(ui.stop) || null, tp: Number(ui.tp) || null, notes: ui.notes, meta: isPm ? { id: s.id, idx: s.idx, token: s.token } : { dex: s.dex } }, s.mark, Date.now());
      if (!r.ok) return say(r.error, "err");
      marks[s.key] = s.mark; Object.assign(ui, { stop: "", tp: "", notes: "" });
      save(); say(isPm ? `Pari ${MB.pmBet(s.key, "long").bet.toUpperCase()} ouvert : ${s.name} à ${(s.mark * 100).toFixed(1)} %` : `${ui.side === "long" ? "LONG" : "SHORT"} ${r.position.name} ouvert à ${px(s.mark)}`); render();
    };
    return panel("Passer un ordre", { sub: "tout Hyperliquid (dex HIP-3 compris) et Polymarket · prix live · aucune règle imposée", tools: venue,
      noteText: "Marge isolée : la marge engagée × levier donne le notionnel ; frais taker 0,035 % par côté sur Hyperliquid. Liquidation quand la perte atteint 90 % de la marge (perte plafonnée à la marge). Polymarket : on achète la cote d'une issue (0 à 1), sans levier ni liquidation ; SHORT = pari contre la hausse de la cote. Stop-loss et take-profit facultatifs, vérifiés à chaque relevé de prix (ouverture de l'onglet, toutes les 15 min, bouton Actualiser)." },
      h("div", { style: "position:relative" }, input, results),
      h("p", { class: "muted", style: "font-size:.72rem;margin:4px 0 0" }, `Polymarket : ${Markets.pmSource() || "chargement…"}`,
        Markets.pmSource()?.startsWith("relais") ? " · depuis la France, Polymarket est bloqué par l'ANJ : les cotes viennent du runner GitHub Actions (toutes les 10 min environ)" : ""),
      s ? h("div", { class: "msel" }, tag(isPm ? "pm" : "hl", isPm ? "Polymarket" : s.dex ? `HIP-3 ${s.dex}` : "Hyperliquid"), " ", h("b", {}, isPm ? `${s.name} · ${s.outcome}` : s.name),
        h("span", { class: "mono" }, ` ${px(s.mark)} `), h("span", { class: cls(s.chg) }, pct(s.chg, 1) + " 24 h"), isPm ? null : h("span", { class: "muted" }, ` · levier max ${s.maxLev}× · funding ${(s.funding * 100).toFixed(4)} %/h`))
        : h("p", { class: "muted", style: "margin:8px 0" }, "Cherche un actif ci-dessus (tous les contrats, au-delà des 8 tickers suivis par l'agent)."),
      h("div", { class: "form", style: "margin-top:10px" },
        isPm ? field("Pari", h("div", { style: "display:flex;gap:8px;align-items:center;min-height:34px" }, betChip(s.key, "long"), h("span", { class: "muted", style: "font-size:.74rem" }, `achat de « ${s.outcome} » à ${(s.mark * 100).toFixed(1)} % ; pour l'autre issue, choisis-la dans la liste`)))
          : field("Sens", h("div", { class: "seg" }, ["long", "short"].map((k) => h("button", { type: "button", "aria-pressed": String(ui.side === k), onclick: () => { ui.side = k; render(); } }, k === "long" ? "LONG" : "SHORT")))),
        field(isPm ? "Levier (Polymarket : 1×)" : "Levier", h("div", { style: "display:flex;gap:8px;align-items:center" }, levIn, levOut)),
        field("Montant engagé", h("div", { style: "display:flex;gap:6px" }, num("amount", "1000"), (() => { const sl = h("select", { "aria-label": "Unité" }, h("option", { value: "usd", selected: ui.unit === "usd" ? "" : null }, "$"), h("option", { value: "pct", selected: ui.unit === "pct" ? "" : null }, "% équité")); sl.addEventListener("change", () => { ui.unit = sl.value; render(); }); return sl; })())),
        field("Stop-loss (prix, facultatif)", num("stop", "aucun")), field("Take-profit (prix, facultatif)", num("tp", "aucun"))),
      h("div", { style: "margin-top:10px" }, notes),
      h("div", { class: "toolbar", style: "margin-top:10px" }, h("button", { type: "button", class: "btn on", onclick: go }, "Ouvrir la position"),
        h("span", { class: "muted mono", style: "font-size:.8rem" }, s ? `marge ${usd(margin)} → notionnel ${usd(margin * lev)}${liq ? ` · liquidation ≈ ${px(liq)}` : ""}` : "")));
  }

  function positions() {
    if (!book.positions.length) return panel("Positions ouvertes", {}, empty("Aucune position ouverte."));
    const rows = book.positions.flatMap((p) => {
      const m = marks[p.key] ?? p.lastMark ?? p.entry, u = MB.upnl(p, m), lp = MB.liqPrice(p);
      const act = (label, fn, c = "") => h("button", { type: "button", class: "btn " + c, style: "padding:3px 9px;font-size:.72rem", onclick: fn }, label);
      const red = (f) => () => { const r = MB.reduce(book, p.id, f, m, Date.now(), f >= 1 ? "clôture manuelle" : "réduction manuelle"); if (!r.ok) return say(r.error, "err"); save(); say(`${f >= 1 ? "Clôturée" : `Réduite de ${f * 100} %`} : ${u >= 0 ? "" : ""}${usd(r.pnl)}`); render(); };
      const tr = h("tr", {},
        h("td", { title: p.notes || null }, h("b", {}, p.name), h("span", { class: "sub2" }, `${p.venue === "pm" ? "Polymarket" : p.meta?.dex ? `HIP-3 ${p.meta.dex}` : "Hyperliquid"} · ouverte ${when(p.openedAt)}${p.notes ? " · 📝" : ""}`)),
        h("td", {}, p.venue === "pm" ? betChip(p.key, p.side) : tag(p.side), h("span", { class: "sub2" }, p.venue === "pm" ? "pari" : `${p.lev}×`)),
        h("td", { class: "num" }, p.venue === "pm" ? prob(p.key, p.side, p.entry) : px(p.entry)), h("td", { class: "num" }, p.venue === "pm" ? prob(p.key, p.side, m) : px(m)),
        h("td", { class: "num " + cls(u) }, usd(u), h("span", { class: "sub2" }, pct(u / p.margin))), h("td", { class: "num" }, usd(p.margin, 0), h("span", { class: "sub2" }, `notionnel ${usd(p.qty * m, 0)}`)),
        h("td", { class: "num muted" }, `${p.stop ? px(p.stop) : "—"} / ${p.tp ? px(p.tp) : "—"}`, h("span", { class: "sub2" }, lp ? `liq. ${px(lp)}` : "sans liquidation")),
        h("td", {}, h("div", { style: "display:flex;gap:4px;flex-wrap:wrap" }, act("Gérer", () => { ui.edit = ui.edit === p.id ? null : p.id; render(); }), act("−25 %", red(0.25)), act("−50 %", red(0.5)), act("Clôturer", red(1), "hot"))));
      if (ui.edit !== p.id) return [tr];
      const f = (label, value, ph) => { const e = h("input", { type: "number", step: "any", min: "0", value: value ?? "", placeholder: ph }); return [h("div", { class: "field" }, h("label", {}, label), e), e]; };
      const [fa, ia] = f("Renforcer de ($ de marge)", "", "0"), [fs, is] = f("Stop-loss", p.stop, "aucun"), [ft, it] = f("Take-profit", p.tp, "aucun");
      const nt = h("textarea", { rows: "2", style: "width:100%" }, p.notes || "");
      const apply = () => {
        if (Number(ia.value) > 0) { const r = MB.add(book, p.id, Number(ia.value), m, Date.now()); if (!r.ok) return say(r.error, "err"); }
        const r2 = MB.setStops(book, p.id, { stop: Number(is.value) || null, tp: Number(it.value) || null }, Date.now()); if (!r2.ok) return say(r2.error, "err");
        MB.setNotes(book, p.id, nt.value, Date.now()); ui.edit = null; save(); say("Position mise à jour"); render();
      };
      return [tr, h("tr", { class: "detail" }, h("td", { colspan: "8", style: "white-space:normal" }, h("div", { class: "form" }, fa, fs, ft), h("div", { style: "margin-top:8px" }, nt),
        h("div", { class: "toolbar", style: "margin-top:8px" }, h("button", { type: "button", class: "btn on", onclick: apply }, "Enregistrer"), h("span", { class: "muted", style: "font-size:.76rem" }, `Pire PnL subi ${pct(p.worst)} · meilleur ${pct(p.best)} (sur la marge)`))))];
    });
    return panel("Positions ouvertes", { sub: `${book.positions.length} position(s) · clic « Gérer » : renfort, stops, notes` },
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Actif", "Sens", "Entrée", "Prix", "PnL latent", "Marge", "Stop / objectif", ""].map((x) => h("th", { scope: "col" }, x)))), h("tbody", {}, rows))));
  }

  function closed() {
    if (!book.closed.length) return panel("Journal des trades clos", {}, empty("Aucun trade clos pour l'instant."));
    return panel("Journal des trades clos", { sub: `${book.closed.length} trade(s) · PnL % sur la marge engagée` },
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Actif", "Sens", "Entrée → sortie", "PnL", "Durée", "DD max subi", "Motif", "Clôture"].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, book.closed.map((c) => h("tr", { title: c.notes || null }, h("td", {}, h("b", {}, c.name), c.partial ? h("span", { class: "sub2" }, "clôture partielle") : null),
          h("td", {}, c.venue === "pm" ? betChip(c.key, c.side) : tag(c.side), h("span", { class: "sub2" }, c.venue === "pm" ? "pari" : `${c.lev}×`)),
          h("td", { class: "num" }, c.venue === "pm" ? `${prob(c.key, c.side, c.entry)} → ${prob(c.key, c.side, c.exit)}` : `${px(c.entry)} → ${px(c.exit)}`),
          h("td", { class: "num " + cls(c.pnl) }, usd(c.pnl), h("span", { class: "sub2" }, pct(c.pnlPct))), h("td", { class: "num" }, c.durationH < 48 ? `${c.durationH} h` : `${(c.durationH / 24).toFixed(1)} j`),
          h("td", { class: "num down" }, pct(c.maxDD)), h("td", { class: "muted" }, c.reason), h("td", { class: "num muted" }, when(c.closedAt))))))));
  }

  // Manuel contre Paper (consensus IA) et D2 / D3 (formules), base 0 % à la création du portefeuille manuel
  function benchmark() {
    const t0 = Date.parse(book.createdAt), eqNow = MB.equityOf(book, marks);
    const manual = [...book.curve.filter(([t]) => t >= t0), [Date.now(), eqNow]];
    const eq = (bench?.eq || []).filter((p) => Date.parse(p.at) >= t0 - 3600e3);
    const series = [{ name: "Mon Portefeuille (manuel)", color: "var(--fg)", w: 2.8, pts: manual }];
    if (eq.length > 1) series.push({ name: "Paper (consensus IA)", color: Ch.C.cyan, w: 2.2, pts: eq.map((p) => [Date.parse(p.at), p.equity]) });
    for (const e of (bench?.lg?.entries || []).filter((x) => (x.division === "D2" || x.division === "D3") && x.d2?.book?.curve?.length)) {
      const pts = e.d2.book.curve.filter(([t]) => t >= t0 - 3600e3);
      if (pts.length > 1) series.push({ name: `${e.name} (${e.division})`, color: null, w: 1.2, pts });
    }
    const btc = eq.map((p) => [Date.parse(p.at), p.bench?.BTC]).filter(([, v]) => v > 0);
    const PAL = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--s7)", "var(--s8)"];
    series.forEach((s, k) => { s.color ??= PAL[k % PAL.length]; });
    const ret = series.map((s) => ({ ...s, pts: MB.returnsOf(s.pts) }));
    const ct = MB.crashTable(series, btc);
    const host = h("div", {});
    const enough = ret.some((s) => s.pts.length > 2) && Date.now() - t0 > 3600e3;
    if (enough) requestAnimationFrame(() => { const vs = ret.flatMap((s) => s.pts.map((p) => p[1])), lo = Math.min(0, ...vs), hi = Math.max(0, ...vs), pad = Math.max(0.005, (hi - lo) * 0.15);
      Ch.line(host, ret.filter((s) => s.pts.length > 1), { height: 260, min: lo - pad, max: hi + pad, fmt: (v) => (v >= 0 ? "+" : "") + (v * 100).toFixed(1) + " %", timeFmt: (x) => new Date(x).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit" }) }); });
    return panel("Benchmark : moi contre les IA et les formules", { sub: `depuis la création du portefeuille (${when(book.createdAt)}), base 0 %`,
      noteText: "Paper = livre principal piloté par le consensus des LLM ; D2 / D3 = stratégies mathématiques de la compétition (10 000 $ virtuels chacune). Phases de baisse : chaque recul de BTC d'au moins 3 % du sommet au creux depuis la création du portefeuille ; « en baisse » = rendement moyen de chaque courbe sur ces phases (qui résiste le mieux aux crashs ?)." },
      bench ? null : h("p", { class: "muted" }, "Chargement des courbes Paper et D2…"),
      enough ? host : h("p", { class: "muted" }, "Courbe comparative affichée après une heure d'historique (les prix sont relevés toutes les 15 min tant que l'onglet est ouvert)."),
      enough ? h("div", { class: "legend", style: "margin-top:8px" }, ret.map((s) => h("span", {}, h("i", { style: `background:${s.color}` }), s.name))) : null,
      h("div", { class: "scroll", style: "margin-top:10px" }, h("table", {}, h("thead", {}, h("tr", {}, ["Portefeuille", "Rendement", "Drawdown max", "Phases BTC", "En baisse (moy.)", "Pire phase"].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, ct.rows.map((r) => h("tr", {}, h("td", {}, h("b", {}, r.name)), h("td", { class: "num " + cls(r.total) }, pct(r.total)), h("td", { class: "num down" }, pct(-r.maxDD)),
          h("td", { class: "num" }, String(r.phases)), h("td", { class: "num " + cls(r.avgPhase ?? 0) }, pct(r.avgPhase)), h("td", { class: "num " + cls(r.worstPhase ?? 0) }, pct(r.worstPhase))))))),
      ct.phases.length ? null : h("p", { class: "muted", style: "font-size:.78rem;margin-top:6px" }, "Aucune baisse de BTC d'au moins 3 % depuis la création du portefeuille : la colonne « En baisse » se remplira au premier recul."));
  }

  function settings() {
    const c = cfg();
    const inp = (k, ph, type = "text") => { const e = h("input", { type, value: c[k] ?? "", placeholder: ph, autocomplete: "off" }); e.addEventListener("change", () => { const x = cfg(); x[k] = e.value.trim(); localStorage.setItem(SKEY, JSON.stringify(x)); render(); }); return e; };
    const file = h("input", { type: "file", accept: "application/json,.json", hidden: "" });
    file.addEventListener("change", async () => { try { const b = JSON.parse(await file.files[0].text()); if (!MB.validate(b)) throw new Error("fichier invalide"); book = b; save(); say("Portefeuille importé"); await refresh(); } catch (e) { say("Import impossible : " + e.message, "err"); } });
    const exp = () => { const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(book, null, 1)], { type: "application/json" })), download: `manual_portfolio_${new Date().toISOString().slice(0, 10)}.json` }); document.body.append(a); a.click(); a.remove(); };
    const reset = () => { if (!confirm("Remettre le portefeuille à 10 000 $ ? Positions et journal seront effacés de ce navigateur (exporte-les d'abord si besoin).")) return; book = MB.newBook(); marks = {}; save(); say("Portefeuille remis à zéro"); render(); };
    return drawer("Sauvegarde, export et synchronisation multi-appareils",
      h("div", { class: "toolbar" }, h("button", { type: "button", class: "btn", onclick: exp }, "Exporter (JSON)"), h("button", { type: "button", class: "btn", onclick: () => file.click() }, "Importer (JSON)"), file,
        h("button", { type: "button", class: "btn hot", onclick: reset }, "Remettre à zéro")),
      h("p", { class: "muted", style: "font-size:.78rem;margin:10px 0 6px" }, "Synchronisation GitHub (facultative) : le portefeuille est écrit dans le fichier indiqué, sur une branche dédiée (créée au premier envoi), pour le retrouver sur un autre appareil. Jeton personnel « fine-grained » limité à ce dépôt, permission Contents : lecture et écriture. Il reste dans ce navigateur et n'est envoyé qu'à api.github.com."),
      h("div", { class: "form" }, h("div", { class: "field" }, h("label", {}, "Dépôt (propriétaire/nom)"), inp("repo", "eclin-hub/0xHarpoon")), h("div", { class: "field" }, h("label", {}, "Branche"), inp("branch", "manual")),
        h("div", { class: "field" }, h("label", {}, "Fichier"), inp("path", "data/paper/manual_portfolio.json")), h("div", { class: "field" }, h("label", {}, "Jeton GitHub"), inp("token", "github_pat_…", "password"))),
      h("div", { class: "toolbar", style: "margin-top:8px" }, h("button", { type: "button", class: "btn", disabled: c.token ? null : "", onclick: syncNow }, "Synchroniser maintenant"),
        h("span", { class: "muted", style: "font-size:.78rem" }, c.token ? sync.status || "envoi automatique 4 s après chaque modification ; à l'ouverture, l'état le plus récent est repris" : "sans jeton : sauvegarde dans ce navigateur seulement")));
  }

  function render() {
    if (!z.box) return;
    z.box.replaceChildren(head(),
      h("div", { class: "toolbar" }, h("button", { type: "button", class: "btn", onclick: refresh }, "Actualiser les prix"), h("span", { class: "muted", style: "font-size:.78rem" }, `dernier relevé ${book.markedAt ? when(book.markedAt) : "—"} · automatique toutes les 15 min`)),
      ticket(), positions(), closed(), benchmark(), settings(),
      h("p", { class: "disclaimer" }, "Argent virtuel, à des fins de comparaison uniquement. Les prix viennent des API publiques d'Hyperliquid et de Polymarket ; aucun ordre réel n'est passé."));
  }

  return {
    title: () => ["Mon Portefeuille ", h("em", {}, "(manuel)")],
    sub: "10 000 $ virtuels, levier libre, tout le marché : mes décisions contre le consensus IA et les formules de la D2.",
    async init(box) {
      book = load();
      z.box = h("div", { style: "display:flex;flex-direction:column;gap:22px" }); box.append(z.box); render();
      const c = cfg();
      if (c.token) { try { const remote = await ghPull(); if (remote && MB.newest(book, remote) === remote) { book = remote; save({ push: false }); sync.status = `état distant repris (${when(remote.updatedAt)})`; } } catch (e) { sync.status = "lecture GitHub impossible : " + e.message; } }
      refresh(); loadBench();
      timer = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
    },
    update() {},
  };
})();
