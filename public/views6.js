"use strict";
/* X Alpha (ε / ∞) : ce que l'agent de paper trading lit sur X.
   Flux ε : signaux courts par ticker (vélocité des mentions, biais du récit, alerte de squeeze), durée de vie 4 h, injectés
   dans le dossier des LLM votants. Flux ∞ : stratégies et modèles partagés sur X, traduits en Blueprints JSON déclaratifs.
   Fichier lu : data/paper/x_alpha.json (serveur local : /api/paper/x_alpha.json, GitHub Pages : paper/x_alpha.json). */
// Deux vues sur les mêmes fichiers : mode "x" (X Alpha, archives) et mode "ligues" (Ligues D1 → D3, espace Ligues & Labo).
// filtres du laboratoire : verdict, famille, nom (gardés tant que la page est ouverte)
const D1F = { ok: "", fam: "", q: "" };
function D1Filter(table) {
  table.querySelector("table").dataset.noFold = "1"; // les filtres doivent voir toutes les lignes, pas seulement la première page
  const rows = [...table.querySelectorAll("tbody tr")], n = h("span", { class: "muted", role: "status" });
  const apply = () => { let k = 0; for (const r of rows) { const ok = (!D1F.ok || r.dataset.ok === D1F.ok) && (!D1F.fam || r.dataset.fam === D1F.fam) && r.textContent.toLowerCase().includes(D1F.q.toLowerCase()); r.classList.toggle("off", !ok); k += ok; } n.textContent = `${k} sur ${rows.length}`; };
  const sel = (key, label, opts) => labelled(label, choice(opts, { value: D1F[key], label, onchange: (v) => { D1F[key] = v; apply(); } }));
  const bar = h("div", { class: "filters" }, sel("ok", "Examen", [["", "Tous"], ["1", "Reçues"], ["0", "Recalées"]]),
    sel("fam", "Famille", [["", "Toutes"], ...Object.entries(FAMILY_LBL)]), h("label", {}, "Nom", h("input", { type: "search", value: D1F.q, oninput: (e) => { D1F.q = e.target.value; apply(); } })), n);
  apply(); return h("div", { class: "nolimit" }, bar, table);
}
function makeXAlpha(mode) { return (() => {
  const z = {}, D = { at: 0, x: null, err: null };
  const base = () => (App.PAGES ? "paper/" : App.SNAP ? null : "/api/paper/");
  const STATUS = { "En attente D1": "neutral", "En test": "cyan", "Promu": "cyan", "Éliminé D1": "neutral", "Éliminé D2": "neutral" };
  const when = (iso) => (iso ? new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
  // source d'un post : X (@compte), presse (RSS) ou article arXiv
  const SRC = { x: "X", rss: "RSS", arxiv: "arXiv", reddit: "Reddit", github: "GitHub", substack: "Substack", hn: "HackerNews", medium: "Medium / TDS", vault: "Quant Vault" };
  const who = (src, author) => (src === "github" ? `${author} (GitHub)` : src === "reddit" ? `u/${author} (Reddit)` : src && src !== "x" ? `${author} (${SRC[src] || src})` : "@" + (author || "?"));
  // badge d'origine : X · Builder, Reddit · Quant, GitHub, arXiv (texte complet en infobulle)
  const srcBadge = (src, badge) => tag(src || "x", SRC[src] || src || "X", badge || null);
  const f2 = (x) => (x == null || !Number.isFinite(x) ? "—" : x.toFixed(2).replace(".", ","));
  const ttl = (iso) => {
    const ms = Date.parse(iso) - Date.now();
    if (!(ms > 0)) return h("span", { class: "chip neutral" }, "expiré");
    const m = Math.floor(ms / 60e3);
    return h("span", { class: "chip " + (m < 30 ? "warn" : m < 120 ? "neutral" : "cyan"), title: "Durée de vie restante du signal (4 h après le dernier post)" }, `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`);
  };
  // barre de biais : -1 (baissier, à gauche) → +1 (haussier, à droite)
  const biasBar = (b) => {
    const x = Math.max(-1, Math.min(1, b || 0)), w = Math.abs(x) * 50;
    return h("div", { style: "position:relative;height:6px;border-radius:3px;background:var(--line);margin:6px 0 2px", title: `biais net ${f2(x)}` },
      h("div", { style: `position:absolute;top:0;bottom:0;${x >= 0 ? "left:50%" : `left:${50 - w}%`};width:${w}%;border-radius:3px;background:${x >= 0 ? "var(--up)" : "var(--down)"}` }),
      h("div", { style: "position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:currentColor;opacity:.35" }));
  };

  async function load() {
    const b = base(); if (!b) return;
    try {
      const get = (f) => fetch(b + f + (App.PAGES ? "?t=" + Date.now() : ""), { cache: "no-store" });
      if (mode === "match") {
        const [rd2, rd1] = await Promise.all([get("d2_challengers_v2.json").catch(() => null), get("d2_challengers.json").catch(() => null)]);
        const arena = rd2?.ok ? await rd2.json().catch(() => null) : null;
        const arenaLegacy = rd1?.ok ? await rd1.json().catch(() => null) : null;
        Object.assign(D, { arena, arenaLegacy, at: Date.now() });
        render(); return;
      }
      const [r, rl, re] = await Promise.all([get("x_alpha.json"), get("leagues.json"), get("equity_curve.jsonl")]);
      const eq = re.ok ? (await re.text()).split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
      Object.assign(D, { x: r.ok ? await r.json() : null, lg: rl.ok ? await rl.json() : null, eq, err: r.ok ? null : "Aucune donnée X : l'agent n'a pas encore fait de collecte X.", at: Date.now() });
    } catch (e) { Object.assign(D, { arena: null, arenaLegacy: null, err: "Lecture impossible : " + e.message, at: Date.now() }); }
    render();
  }

  // 4 indicateurs ; l'état détaillé de la collecte (statut, sources gratuites, tri) est dans un tiroir
  function head() {
    const x = D.x, s = x.stats || {}, active = Object.values(x.epsilon?.tickers || {}).filter((e) => e.active && Date.parse(e.expiresAt) > Date.now());
    const src = x.source || (x.free?.rss || x.free?.arxiv ? "secours RSS / arXiv" : "neutre");
    return h("div", { style: "display:flex;flex-direction:column;gap:10px" },
      h("div", { class: "kpis" },
        kpi("Source", src, `collecte ${when(x.at)}`, x.source ? "" : "warn"),
        kpi("Signaux ε actifs", String(active.length), `${active.filter((e) => e.squeezeWarning).length} alerte(s) de squeeze`, active.some((e) => e.squeezeWarning) ? "down" : ""),
        kpi("Blueprints ∞", String(x.infinity?.blueprints?.length ?? 0), `${x.infinity?.pending ?? 0} en attente de traduction`),
        kpi("Stratégies D3", String((D.lg?.entries || []).filter((e) => e.division === "D3").length) + " / 3", D.lg?.meta?.d3 != null ? `${pctv(D.lg.meta.d3, 0)} du poids des décisions` : "sélection systématique")),
      drawer("État de la collecte", h("p", { class: "muted", style: "margin:0 0 6px;font-size:.8rem" }, x.status),
        h("div", { class: "muted", style: "font-size:.78rem" }, `${s.raw ?? 0} éléments lus · ${s.spam ?? 0} spams · ${s.dup ?? 0} doublons · ${s.epsilon ?? 0} ε · ${s.infinity ?? 0} ∞`,
          x.free ? ` · sources gratuites : ${x.free.rss} articles RSS, ${x.free.arxiv} arXiv` : "", ` · traducteur ${x.infinity?.translator || "—"}`),
        x.builders?.counts ? h("div", { class: "muted", style: "font-size:.78rem;margin-top:4px" }, `Alpha & Builders (Google News, Hacker News, GitHub) : ${x.builders.counts.x ?? 0} X, ${x.builders.counts.substack ?? 0} Substack, ${x.builders.counts.reddit ?? 0} Reddit, ${x.builders.counts.hn ?? 0} HN, ${x.builders.counts.github ?? 0} GitHub`
          + ` → filtre : ${x.builders.filter?.promo ?? 0} promo, ${x.builders.filter?.short ?? 0} trop courts, ${x.builders.filter?.noMech ?? 0} sans règle mécanique, ${x.builders.filter?.dup ?? 0} doublons, ${x.builders.filter?.kept ?? 0} retenus`
          + (x.builders.compile ? ` · notation : ${x.builders.compile.scored} notés, ${x.builders.compile.compiled} compilés (≥ 6/10)${x.builders.compile.model ? ` par ${x.builders.compile.model}` : ""}` : "") + ` · ${x.builders.queued ?? 0} en file`) : null,
        compileLine(x.compile),
        (x.notes || []).length ? h("ul", { class: "muted", style: "font-size:.76rem;margin:6px 0 0 18px" }, x.notes.map((n) => h("li", {}, n))) : null));
  }
  // Bilan de compilation du dernier cycle : compilés / en attente, modèle effectif, erreurs de la chaîne de repli
  function compileLine(c) {
    if (!c) return h("div", { class: "muted", style: "font-size:.78rem;margin-top:4px" }, "Compilation : pas encore de bilan (publié au prochain cycle).");
    const models = Object.entries(c.models || {}).map(([m, n]) => `${m} ×${n}`).join(", ");
    const wait = (c.pending?.posts ?? 0) + (c.pending?.builders ?? 0);
    return h("div", { style: "font-size:.78rem;margin-top:6px;display:flex;flex-direction:column;gap:3px" },
      h("div", {}, h("span", { class: "chip " + (c.made ? "cyan" : c.errors?.length ? "warn" : "neutral") }, `${c.made} compilé(s)`), " ",
        h("span", { class: "muted" }, `au cycle de ${when(c.at)} (quota ${c.quota}) : ${c.builders} Builders + ${c.posts} posts ∞ · en attente dans le cache : ${wait} (${c.pending?.builders ?? 0} Builders, ${c.pending?.posts ?? 0} posts ∞ au seuil)`)),
      h("div", { class: "muted" }, `X · Builder : ${D.x?.builders?.counts?.x ?? 0} post(s) X collecté(s) au dernier relevé · ${c.x?.compiled ?? 0} compilé(s) au dernier cycle · ${c.x?.pending ?? 0} en file (prioritaires en D1)`),
      h("div", { class: "muted" }, `Modèle effectif : ${models || (c.available?.posts || c.available?.builders ? "aucun (rien compilé)" : "aucun disponible (clés DeepSeek / Groq absentes)")}`),
      c.errors?.length ? h("ul", { class: "warn", style: "font-size:.74rem;margin:2px 0 0 18px" }, c.errors.map((e) => h("li", {}, e))) : null);
  }

  // (bloc « Flux ε par actif » des 8 tickers retiré le 30/11/2026 : remplacé par le bandeau Flash Macro / Alpha)

  function blockText(b) {
    const p = Object.entries(b.params || {}).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join("/") : v}`).join(", ");
    return `${b.type}${p ? ` (${p})` : ""} × ${b.weight}`;
  }
  // une ligne par Blueprint ; règles, JSON et extrait du post d'origine se déplient au clic
  function ssrnInbox() {
    const s = D.x?.ssrn;
    if (!s) return null;
    const records = Array.isArray(s.records) ? s.records : [];
    const items = records.slice(0, 100).map((paper) => {
      const match = /^ssrn:10\.2139\/ssrn\.(\d+)$/i.exec(paper.id);
      if (!match) return null;
      const link = "https://doi.org/10.2139/ssrn." + match[1];
      return h("li", { style: "padding:.25rem 0" }, h("a", { href: link, target: "_blank", rel: "noopener noreferrer" }, paper.title),
        h("span", { class: "muted sub2" }, [paper.author, paper.publishedAt ? when(paper.publishedAt) : null].filter(Boolean).join(" · ")));
    }).filter(Boolean);
    return panel("SSRN · Veille pour la D1", {
      sub: "Métadonnées Crossref. Les papiers restent à répliquer ; aucun résultat n’est déduit d’un titre.",
      noteText: "Un papier sur un challenge prop firm peut servir à tester une limite de drawdown sans donner de règle d’entrée. Seules les règles réplicables peuvent ensuite passer le même filtre D1."
    }, h("p", { class: "muted" }, `${s.recordCount ?? records.length} référence(s) dans le catalogue${s.status === "cached" ? " · cache" : s.status === "partial" ? " · collecte partielle" : s.status === "unavailable" ? " · source momentanément indisponible" : ""}`),
      items.length ? drawer(`Voir les ${items.length} dernières références`, h("ol", {}, ...items)) : empty("Aucun papier reçu sur les thèmes couverts."));
  }
  function d2Match() {
    const current = D.arena?.version === 2 ? D.arena : null;
    const legacy = D.arenaLegacy?.version === 1 ? D.arenaLegacy : null;
    const sub = "Paper uniquement : deux équipes, six comptes neufs chacune. Les carnets de la D2 officielle ne changent pas.";
    const count = v => Number.isInteger(v) && v >= 0 ? String(v) : "—";
    const renderCohort = (a, archived) => {
      const provenance = archived ? "Archive figée · d2_challengers.json · v1" : "Source actuelle · d2_challengers_v2.json · v2";
      if (!a) return empty(archived ? "Archive v1 indisponible." : "En attente d’initialisation ou de publication de la cohorte v2. Aucun résultat actuel disponible.");
      if (a.status !== "observing") return h("div", {}, h("p", { class: "muted" }, provenance), empty(a.status === "waiting-roster"
        ? `Sélection en cours : ${count(a.available?.a)}/6 titulaires et ${count(a.available?.b)}/6 challengers admissibles. Aucun score avant six de chaque côté.`
        : "Statut de cohorte non reconnu. Aucun résultat affiché."));
      const rows = Array.isArray(a.accounts) ? a.accounts : [];
      // Champs v2 : trades d'après l'amorçage seulement ; absents (archive v1) : affichage inchangé.
      const known = row => Number.isInteger(row.scoredTrades), warming = row => known(row) && row.scoredTrades === 0;
      const arms = ["A", "B"].map(key => {
        const roster = rows.filter(row => row.arm === key);
        const comparable = roster.length === 6 && roster.every(row => Number.isFinite(row.totalReturn) && row.marketFrames > 0 && !warming(row)) && Number.isFinite(a.lastT);
        const net = comparable ? roster.reduce((sum, row) => sum + row.totalReturn, 0) / 6 : null;
        return h("div", {},
          h("h3", {}, key === "A" ? "A · Réplique des titulaires" : "B · Challengers D1"),
          h("p", { class: "muted" }, net == null ? (roster.some(warming) ? "Amorçage en cours : aucun score d'équipe tant que chaque compte n'a pas de trade postérieur." : "Couverture des prix encore insuffisante pour un score.") : `${archived ? "Rendement historique figé" : "Rendement net indicatif"} depuis le départ commun : ${pctv(net, 2)}. Aucun vainqueur confirmé.`),
          tbl(["Stratégie", "Source", "Trades", "Rendement net", "Max DD", "Barres disponibles", ...(archived ? [] : ["Séries prêtes"])], roster.map(row => h("tr", {},
            h("td", { title: row.strategyId || "" }, `${row.slot} · ${row.name}`), h("td", { class: "muted" }, row.source === "SSRN" ? "SSRN" : row.source === "D1 registry" ? (key === "A" ? "D2 officielle" : "Qualifiée D1") : row.source || "—"),
            h("td", { class: "num", title: known(row) ? "Trades retenus dans le bilan / tous les trades. Les trades ouverts pendant l'amorçage ne comptent pas." : null }, known(row) ? `${row.scoredTrades} / ${count(row.trades)}` : count(row.trades)),
            h("td", { class: "num", title: known(row) && row.scoredTrades < row.trades ? "Le rendement du carnet comprend aussi les trades d'amorçage." : null }, warming(row) ? "amorçage" : row.marketFrames > 0 && Number.isFinite(row.totalReturn) ? pctv(row.totalReturn, 2) : "—"),
            h("td", { class: "num" }, row.marketFrames > 0 && Number.isFinite(row.maxDrawdown) ? pctv(row.maxDrawdown, 2) : "—"),
            h("td", { class: "num" }, `${count(row.marketFrames)}/${Number.isInteger(row.marketFrames) && Number.isInteger(row.waitingFrames) ? count(row.marketFrames + row.waitingFrames) : "—"}`),
            archived ? null : h("td", { class: "num", title: row.warmup ? `Une série est prête après ${count(row.warmup.bars)} relevés frais.` : null }, row.warmup ? `${count(row.warmup.ready)}/${count(row.warmup.series)}` : "—")))));
      });
      return h("div", {}, h("p", { class: "muted" }, provenance),
        h("p", { class: "muted" }, `Départ commun : ${when(a.since)} · Dernier relevé : ${when(a.lastT)} · ${Number.isFinite(a.capital) ? a.capital.toLocaleString("fr-FR") : "—"} $ virtuels par stratégie.`),
        h("p", { class: "muted" }, archived ? "Ancien protocole : résultats conservés à titre historique, non comparables directement avec v2." : "V2 : cotes causales, frontières non exécutables, règlement explicite. PnL ouvert potentiellement périmé sans nouvelle observation ; qualification D1 synthétique."), ...arms);
    };
    return panel("D2 · Match 6 contre 6", { id: "league-match", sub, noteText: "V2 repart de zéro avec les règles corrigées. Pas de transfert du PnL ancien, pas de promotion automatique, aucun ordre réel." },
      h("h3", {}, "V2 · Cohorte actuelle"), renderCohort(current, false),
      drawer("V1 · Archive gelée (non actuelle)", h("div", {}, renderCohort(legacy, true),
        Array.isArray(current?.history) && current.history.length ? h("ul", { class: "muted" }, ...current.history.map(x => h("li", {}, `${x.scope} · ${x.status} : ${(x.defects || []).join(" ; ")}.`))) : null)));
  }
  function infinity() {
    const inf = D.x.infinity || {}, bps = inf.blueprints || [];
    const rows = bps.flatMap((x) => {
      const bp = x.blueprint, sk = x.source?.src || "x";
      const d = h("tr", { class: "detail", hidden: "" }, h("td", { colspan: 5 },
        h("p", { style: "margin:0 0 6px" }, bp.thesis),
        h("div", { class: "mono muted", style: "font-size:.74rem;margin-bottom:8px" }, `entrée si score > ${bp.entry.score_above} · `, bp.blocks.map(blockText).join(" + "),
          ` · stop ${bp.exit.stop_atr} ATR${bp.exit.take_profit_atr ? ` · objectif ${bp.exit.take_profit_atr} ATR` : ""} · ${bp.exit.max_hold_hours} h max`),
        drawer("Blueprint JSON", h("pre", { class: "json" }, JSON.stringify(bp, null, 2))),
        x.source?.excerpt ? h("p", { class: "muted", style: "font-size:.76rem;margin:8px 0 0" }, "Source : ", x.source.url ? h("a", { href: x.source.url, target: "_blank", rel: "noopener noreferrer" }, who(sk, x.source.author)) : who(sk, x.source.author), ` · ${x.source.excerpt}`) : null));
      const r = h("tr", { class: "row", style: "cursor:pointer", onclick: () => { d.hidden = !d.hidden; } },
        h("td", {}, h("b", {}, x.name), h("span", { class: "sub2" }, `${bp.side} · ${bp.universe.join(", ")} · ${bp.horizon_hours} h`)), h("td", {}, srcBadge(sk, x.source?.badge)),
        h("td", {}, h("span", { class: "chip " + (STATUS[x.status] || "neutral") }, x.status)), h("td", { class: "num" }, x.interest), h("td", { class: "muted" }, when(x.createdAt)));
      return [r, d];
    });
    return panel("Bibliothèque de stratégies", { sub: "threads quant X d'intérêt ≥ " + (inf.interestMin ?? 75) + "/100 et articles arXiv ≥ " + (inf.interestMinArxiv ?? inf.interestMin ?? 60) + "/100, traduits en Blueprints déclaratifs · clic pour le détail",
      noteText: "Aucun code n'est exécuté : un Blueprint est un assemblage de blocs connus (momentum, RSI, z-score de Bollinger, cassure ATR, régime de volatilité, biais X, avance Polymarket, score linéaire) aux paramètres bornés. Statuts : En attente D1, En test (D1 réussie ou D2), Promu (D3), Éliminé." },
      rows.length ? tbl(["Blueprint", "Source", "Statut", "Intérêt", "Compilé"], rows) : empty("Aucun Blueprint pour l'instant."),
      inf.errors?.length ? h("div", { style: "margin-top:10px" }, drawer(`${inf.errors.length} traduction(s) en échec au dernier cycle`, h("ul", { class: "muted", style: "font-size:.76rem;margin:0 0 0 18px" }, inf.errors.map((e) => h("li", {}, e))))) : null);
  }

  /* ---------- 3-League Strategy Arena (data/paper/leagues.json, league_engine.mjs) ---------- */
  const DIV = { D1: "D1 · Labo synthétique", D2: "D2 · Ligue supérieure live", D3: "D3 · Ensemble actif" };
  const pctv = (x, d = 1) => (x == null || !Number.isFinite(x) ? "—" : (x * 100).toFixed(d).replace(".", ",") + " %");
  const srcOf = (e) => (e.src === "mutation" ? `mutation (${(e.parentSrc || []).map((s) => SRC[s] || s).join(" + ")})` : e.badge || SRC[e.src] || e.src);
  const gauge = (x, title) => h("div", { title, style: "width:90px;height:7px;border-radius:4px;background:var(--line);overflow:hidden" },
    h("div", { style: `width:${Math.round(Math.max(0, Math.min(1, x || 0)) * 100)}%;height:100%;background:${(x || 0) >= 1 ? "var(--up)" : "var(--cyan)"}` }));
  // extrait du post / dépôt d'origine, lien vers la source (tableau D1)
  const excerptLine = (e) => (e.excerpt ? h("span", { class: "sub2 clamp2", title: e.excerpt, style: "white-space:normal;max-width:46ch" },
    e.url ? h("a", { href: e.url, target: "_blank", rel: "noopener noreferrer", class: "muted" }, "« " + e.excerpt.slice(0, 140) + (e.excerpt.length > 140 ? "… »" : " »")) : "« " + e.excerpt.slice(0, 140) + " »") : null);
  // statistiques D1 figées (d1Stats), d1 pour les états plus anciens
  const d1s = (e) => e.d1Stats || e.d1 || null;
  const d1Line = (e) => { const x = d1s(e); return x ? `Labo D1 : PF ${f2(x.profitFactor)} · DD ${pctv(x.maxDrawdown)} · Stress ${pctv(x.stressSurvivalRate, 0)}` : null; };
  // withD1 : sous-ligne discrète rappelant le score de montée (tableaux D2 et D3)
  const nameCell = (e, withD1 = false, withExcerpt = false) => h("td", { title: e.outReason || null }, e.url ? h("a", { href: e.url, target: "_blank", rel: "noopener noreferrer", style: "color:inherit;font-weight:600" }, e.name) : h("b", {}, e.name),
    " ", e.src && e.src !== "mutation" ? srcBadge(e.src, e.badge) : null, typeof LeagueView !== "undefined" ? LeagueView.badges(e) : null,
    h("span", { class: "sub2" }, `${e.gen} · ${srcOf(e)}${e.testability != null ? ` · testabilité ${e.testability}/10` : ""}`), withD1 && d1Line(e) ? h("span", { class: "sub2", title: "score obtenu au labo synthétique pour monter en D2" }, d1Line(e)) : null,
    withExcerpt ? excerptLine(e) : null,
    e.recalib?.length ? h("span", { class: "sub2 warn", title: e.recalib.map((r) => `${when(r.at)} : ${r.changes.join(", ")}`).join(" · ") }, `recalibrée ×${e.recalib.length} (${e.recalib.at(-1).changes.join(", ")})`)
      : e.diagnostic && (e.d2?.metrics?.trades ?? 0) === 0 ? h("span", { class: "sub2 warn" }, `0 trade : ${e.diagnostic.cause}`) : null);
  // Tiroir d'une stratégie D2 / D3 (x_alpha.json → leagues) : positions ouvertes et derniers trades clos
  const spc = (x, d = 2) => (x == null || !Number.isFinite(x) ? "—" : (x > 0 ? "+" : "") + (x * 100).toFixed(d).replace(".", ",") + " %");
  const pxv = (x) => (x == null ? "—" : x >= 1000 ? x.toLocaleString("fr-FR", { maximumFractionDigits: 0 }) : x >= 1 ? x.toFixed(2) : x.toFixed(4));
  const sideTag = (sd) => h("span", { class: "chip " + (sd === "long" ? "up" : "down") }, sd === "long" ? "LONG" : "SHORT");
  // Polymarket : la colonne « Sens » devient le pari (OUI / NON / contre une issue), prix en probabilité de l'issue pariée,
  // en %. Exemple : « ETH atteindra 1 600 ? · Non » en LONG = pari NON (gagne si l'ETH n'atteint pas 1 600).
  const betTag = (b) => h("span", { class: "chip " + (b === "Oui" ? "up" : b === "Non" ? "down" : "neutral"), title: "Pari Polymarket : issue achetée" }, b === "Oui" || b === "Non" ? b.toUpperCase() : b);
  const prob = (x) => (x == null || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(1)} %`);
  const assetCell = (r) => (r.bet ? h("td", { title: r.question }, r.question, h("span", { class: "sub2" }, "Polymarket · pari sur l'issue")) : h("td", { title: r.label }, r.label));
  function bookDetail(e) {
    const v = (D.x?.leagues?.strategies || []).find((x) => x.id === e.id);
    if (!v) return h("p", { class: "muted", style: "margin:0;font-size:.8rem" }, "Détail des positions publié au prochain cycle de l'agent.");
    const mini = (heads, rows) => h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map((x, i) => h("th", { scope: "col", class: i >= 2 ? "num" : null }, x)))), h("tbody", {}, rows)));
    return h("div", { style: "display:flex;flex-direction:column;gap:10px;white-space:normal" },
      h("div", { class: "muted", style: "font-size:.76rem" }, `Univers : ${(v.universe || []).join(", ")} → ${v.assets ?? "?"} actif(s) suivis · équité virtuelle ${v.equity?.toLocaleString("fr-FR")} $ sur ${v.capital?.toLocaleString("fr-FR")} $ · ${v.trades} trade(s) clos`),
      v.open.length ? mini(["Actif", "Sens / pari", "Entrée", "Dernier prix", "PnL latent", "Taille virtuelle"], v.open.map((o) => h("tr", { title: o.bet ? `depuis ${when(o.since)} · pari ${o.bet} · stop ${prob(o.betStop)}${o.betTp != null ? ` · objectif ${prob(o.betTp)}` : ""} (probabilité de l'issue pariée)` : `depuis ${when(o.since)} · stop ${pxv(o.stop)}${o.tp ? ` · objectif ${pxv(o.tp)}` : ""}` },
        assetCell(o), h("td", {}, o.bet ? betTag(o.bet) : sideTag(o.side)), h("td", { class: "num" }, o.bet ? prob(o.betEntry) : pxv(o.entry)), h("td", { class: "num" }, o.bet ? prob(o.betMark) : pxv(o.mark)),
        h("td", { class: "num " + (o.pnlPct > 0 ? "up" : o.pnlPct < 0 ? "down" : "") }, spc(o.pnlPct)), h("td", { class: "num" }, `${Math.round(o.notional).toLocaleString("fr-FR")} $`))))
        : h("p", { class: "muted", style: "margin:0;font-size:.8rem" }, "Aucune position ouverte."),
      v.closed.length ? mini(["Actif", "Sens / pari", "Entrée → sortie", "PnL réalisé", "Motif", "Clôture"], v.closed.map((c) => h("tr", {},
        assetCell(c), h("td", {}, c.bet ? betTag(c.bet) : sideTag(c.side)), h("td", { class: "num" }, c.bet ? `${prob(c.betEntry)} → ${prob(c.betExit)}` : `${pxv(c.entry)} → ${pxv(c.exit)}`),
        h("td", { class: "num " + (c.pnlPct > 0 ? "up" : c.pnlPct < 0 ? "down" : "") }, `${spc(c.pnlPct)} · ${c.pnlUsd > 0 ? "+" : ""}${c.pnlUsd} $`), h("td", { class: "muted" }, c.reason), h("td", { class: "num muted" }, when(c.closed)))))
        : h("p", { class: "muted", style: "margin:0;font-size:.8rem" }, "Aucun trade clos pour l'instant."));
  }
  // ligne cliquable + tiroir juste en dessous
  const withBook = (tr, e, n = tr.children.length) => {
    const d = h("tr", { class: "detail", hidden: "" }, h("td", { colspan: n, style: "white-space:normal;max-width:none" }, bookDetail(e)));
    tr.classList.add("row"); tr.style.cursor = "pointer"; tr.setAttribute("tabindex", "0"); tr.setAttribute("aria-expanded", "false");
    const toggle = () => { d.hidden = !d.hidden; tr.setAttribute("aria-expanded", String(!d.hidden)); };
    tr.addEventListener("click", (ev) => { if (!ev.target.closest("a")) toggle(); });
    tr.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(); } });
    return [tr, d];
  };
  const tbl = (heads, rows) => h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map((x) => h("th", { scope: "col" }, x)))), h("tbody", {}, rows)));

  function pipeline(E) {
    const count = (f) => E.filter(f).length, srcs = (f) => { const s = {}; for (const e of E.filter(f)) s[srcOf(e)] = (s[srcOf(e)] || 0) + 1; return Object.entries(s).map(([k, v]) => `${v} ${k}`).join(" · ") || "—"; };
    const box = (d, title, big, sub, src) => h("div", { class: "kpi", style: "flex:1;min-width:200px" }, h("div", { class: "l" }, tag(d), " ", title), h("div", { class: "v" }, big),
      h("div", { class: "s", title: sub }, sub), h("div", { class: "s", title: "sources : " + src }, "sources : " + src));
    const arrow = () => h("div", { class: "muted", style: "align-self:center" }, "→");
    return h("div", { style: "display:flex;gap:10px;flex-wrap:wrap;align-items:stretch" },
      box("D1", "Labo synthétique", String(count((e) => e.d1)), `${count((e) => e.division === "D1Q")} qualifié(s) · ${count((e) => e.division === "OUT" && !e.d2)} éliminé(s)`, srcs((e) => e.d1)), arrow(),
      box("D2", "Ligue live", `${count((e) => e.division === "D2")} / 6`, `${count((e) => e.division === "OUT" && e.d2)} relégué(s)`, srcs((e) => e.division === "D2")), arrow(),
      box("D3", "Ensemble actif", `${count((e) => e.division === "D3")} / 3`, D.lg.meta?.llm != null ? `LLM ${pctv(D.lg.meta.llm, 0)} · D3 ${pctv(D.lg.meta.d3 ?? 0, 0)}` : "stratégies D3 seules (livre LLM retiré)", srcs((e) => e.division === "D3")));
  }

  // Stratégies actives de D2 / D3 (sans le livre principal Paper), sur une fenêtre glissante : 24 h, 7 jours (défaut),
  // 30 jours ou tout l'historique. Chaque courbe repart de 0 % au début de la fenêtre (ou à son entrée si elle est plus
  // récente) : l'axe ne se tasse plus à mesure que la compétition dure. Hauteur fixe et redessin à la largeur réelle du
  // conteneur (ResizeObserver) : le graphique ne s'étire pas sur grand écran.
  // Couleur stable par stratégie (hachage de l'identifiant) : une arrivée ou un départ ne recolore pas les autres.
  const FAM = { trend_breakout: "tendance", mean_reversion: "retour à la moyenne", stat_arb_leadlag: "lead-lag", volatility_squeeze: "squeeze de vol.", defensive_hedge: "couverture" };
  const PAL = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--s7)", "var(--s8)"];
  const colorOf = (id) => { let x = 0; for (const c of String(id)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x % PAL.length; };
  // couleur déjà prise sur le graphique : la suivante libre, pour que deux courbes ne se confondent jamais
  const colorsFor = (list) => { const used = new Set(), out = {}; for (const e of list) { let k = colorOf(e.id); for (let i = 0; i < PAL.length && used.has(k); i++) k = (k + 1) % PAL.length; used.add(k); out[e.id] = PAL[k]; } return out; };
  const WIN = [["24h", "24 h", 24 * 3600e3], ["7j", "7 jours", 7 * 86400e3], ["30j", "30 jours", 30 * 86400e3], ["tout", "Tout", Infinity]];
  let curveWin = "7j";
  // points d'une courbe dans la fenêtre [from, maintenant], rebasés à 0 % sur le premier point gardé
  function windowPts(pts, from) {
    let k = pts.findIndex((p) => p[0] >= from);
    if (k < 0) k = pts.length - 1;
    const start = k > 0 && pts[k][0] > from ? k - 1 : k, base = 1 + pts[start][1], out = pts.slice(start).map(([t, v]) => [Math.max(t, from), (1 + v) / base - 1]);
    return out.length > 1 ? out : [...out, [Math.max(Date.now(), out[0][0] + 60e3), out[0][1]]];
  }
  function curves(E) {
    const live = E.filter((e) => (e.division === "D2" || e.division === "D3") && e.d2?.book);
    if (!live.length) return null;
    const ptsOf = (e) => {
      const b = e.d2.book, t0 = Date.parse(e.d2.since) || b.curve?.[0]?.[0] || Date.now(), c = (b.curve || []).map(([t, v]) => [t, v / b.capital - 1]);
      const out = c.length && c[0][0] <= t0 ? c : [[t0, 0], ...c];
      return out.length > 1 ? out : [...out, [Math.max(Date.now(), out[0][0] + 60e3), out[0][1]]];   // carnet neuf : segment plat à 0 %
    };
    const COLS = colorsFor(live), host = h("div", { style: "height:260px" }), legend = h("div", { class: "legend", style: "margin-top:8px" }), seg = h("div", { class: "seg", role: "group", "aria-label": "Fenêtre du graphique" });
    let lastW = 0;
    const draw = () => {
      const span = WIN.find((w) => w[0] === curveWin)[2], now = Date.now();
      const all = live.map((e) => ({ e, pts: ptsOf(e) })), first = Math.min(...all.map((x) => x.pts[0][0])), from = Math.max(first, now - span);
      const series = all.sort((a, b) => (b.e.division === "D3") - (a.e.division === "D3") || a.e.name.localeCompare(b.e.name)).map(({ e, pts }) => {
        const w = windowPts(pts, from), n = e.d2.book.trades?.length ?? 0;
        return { name: `${e.name} (${e.division}) · ${FAM[e.family] || e.family || "?"} · ${spc(w.at(-1)[1], 1)} · ${n} trade${n > 1 ? "s" : ""}`, color: COLS[e.id], w: e.division === "D3" ? 2.2 : 1.5, opacity: 0.9, pts: w };
      });
      const vs = series.flatMap((s) => s.pts.map((p) => p[1])), lo = Math.min(0, ...vs), hi = Math.max(0, ...vs), pad = Math.max(0.005, (hi - lo) * 0.15);
      const days = (now - from) / 86400e3;
      Ch.line(host, series, { height: 260, min: lo - pad, max: hi + pad, fmt: (v) => (v >= 0 ? "+" : "") + (v * 100).toFixed(1) + " %",
        timeFmt: (x) => new Date(x).toLocaleString("fr-FR", days > 3 ? { day: "2-digit", month: "2-digit" } : { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) });
      legend.replaceChildren(...series.map((s) => h("span", {}, h("i", { style: `background:${s.color}` }), s.name)));
      seg.replaceChildren(...WIN.map(([k, l]) => h("button", { type: "button", "aria-pressed": String(curveWin === k), onclick: () => { curveWin = k; draw(); } }, l)));
      lastW = host.clientWidth;
    };
    requestAnimationFrame(draw);
    let rt = 0;
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (host.isConnected && host.clientWidth && Math.abs(host.clientWidth - lastW) > 24) draw(); }, 150); }).observe(host);
    return h("div", {}, h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:4px 0" },
      h("div", { class: "muted", style: "font-size:.78rem" }, `Les ${live.length} stratégie(s) active(s) en D2 / D3 : rendement cumulé sur la fenêtre, base 0 % au début de la fenêtre ou à l'entrée`), seg), host, legend);
  }


  // Arène : un panneau de synthèse (pipeline, courbes, règles), puis un panneau par division, 6 colonnes au plus
  function leagues() {
    const L = D.lg;
    if (!L) return panel("Processus de sélection", {}, empty("La compétition démarre dès que la bibliothèque ∞ contient un Blueprint."));
    const E = L.entries || [], W = Object.fromEntries((L.meta?.champions || []).map((c) => [c.id, c]));
    // D1 : les qualifiées d'abord (où qu'elles soient montées depuis), puis les éliminées ; les plus récentes en tête
    const passed = (e) => e.division === "D1Q" || e.division === "D2" || e.division === "D3" || (e.division === "OUT" && e.d2);
    const byDate = (a, b) => Date.parse(d1s(b)?.evaluatedAt || d1s(b)?.at || 0) - Date.parse(d1s(a)?.evaluatedAt || d1s(a)?.at || 0);
    const d1 = [...E.filter((e) => d1s(e) && passed(e)).sort(byDate), ...E.filter((e) => d1s(e) && e.division === "OUT" && !e.d2).sort(byDate)];
    const qualChip = (e) => h("span", { class: "chip up", title: e.division === "D1Q" ? "en attente d'une place en D2" : e.division === "OUT" ? `éliminée ensuite en D2 : ${e.outReason || ""}` : `aujourd'hui en ${e.division}` },
      e.division === "D3" ? "qualifié → D3" : e.division === "D1Q" ? "qualifié · attente D2" : "qualifié → D2");
    const d2 = E.filter((e) => e.division === "D2"), d3 = E.filter((e) => e.division === "D3");
    const m2 = (e) => e.d2?.metrics || {};
    const prog = (x, ok) => h("div", { style: "display:flex;align-items:center;gap:8px;justify-content:flex-end" }, gauge(x, `progression ${pctv(x, 0)}`), ok);
    return h("div", { style: "display:flex;flex-direction:column;gap:var(--gap)" },
      panel(["Processus de sélection", Greek.omega("divisions")], { sub: "processus de sélection en trois étapes ; seules les stratégies D3 sont éligibles à l'allocation",
        tools: h("div", {}, h("a", { href: "studio.html", style: "margin-right:16px" }, "Studio ↗"), h("a", { href: "ledger.html", target: "_blank", rel: "noopener", class: "muted", style: "font-size:.78rem;white-space:nowrap", title: "Toutes les stratégies testées depuis le début, éliminées comprises (nouvel onglet)" }, "Registre des stratégies ↗")),
        noteText: "D1 → D2 : PF ≥ 1,15, DD ≤ 18 %, survie au stress ≥ 66 % (4 scénarios sur 5), ≥ 12 trades simulés ; D2 : 6 places, 3 au plus par famille. D2 → D3 : gain net par trade prouvé après coûts (on se tromperait au plus 5 fois sur 100, même en regardant à chaque cycle) sur au moins 30 trades avec coûts, corrélation < 0,60 avec D3. Relégation D2 : DD > 16 % à tout moment (20 % pour une stratégie purement Polymarket) ; PF < 1,0 seulement après 45 trades clos ou 7 jours (observation). Stratégie muette (0 trade en 24 h) : diagnostic et seuil d'entrée recalibré (2 fois au plus). Polymarket : un pari par marché, jamais de SHORT sur une issue (LONG sur l'issue opposée), stop à 16 points, pari ≤ 10 %. Exposition cumulée ≤ 25 % du capital par sous-jacent (BTC, ETH, Fed…), perps et paris confondus. D3 → D2 : perte nette prouvée ou DD > 8 % depuis l'entrée en D3." },
        pipeline(E), curves(E),
        (L.log || []).length ? h("div", { style: "margin-top:12px" }, drawer(`Journal de la compétition (${L.log.length})`, h("ul", { class: "muted log", style: "font-size:.76rem;margin:0 0 0 18px" }, L.log.map((l) => h("li", {}, `${when(l.at)} — ${l.msg}`))))) : null),
      panel(["D3 · Ensemble actif"], { id: "league-d3", sub: "stratégies éligibles à l'allocation", tools: typeof LeagueView !== "undefined" ? LeagueView.omegas("psr", "maxdd") : null },
        d3.length ? tbl(["Stratégie", "Trades", "PF", "Gain net / trade", "DD depuis D3", "Poids"], d3.flatMap((e) => withBook(h("tr", {}, nameCell(e, true),
          h("td", { class: "num" }, m2(e).trades), h("td", { class: "num" }, f2(m2(e).profitFactor)), h("td", { class: "num" }, e.verdict?.meanNetBp != null ? `${e.verdict.meanNetBp >= 0 ? "+" : "−"}${Math.abs(e.verdict.meanNetBp).toFixed(1).replace(".", ",")} pb` : "—"),
          h("td", { class: "num" }, pctv(e.d3?.drawdown)), h("td", { class: "num", title: W[e.id] ? `PSR ${f2(W[e.id].psr)} × orthogonalité ${f2(W[e.id].orth)}` : "" }, pctv(W[e.id]?.weight, 1))), e)))
          : empty("Aucune stratégie en D3.")),
      panel("D2 · Simulation sur prix observés", { id: "league-d2", sub: "paramètres gelés, 10 000 $ virtuels, vrais prix horaires", tools: typeof LeagueView !== "undefined" ? LeagueView.omegas("pf", "psr", "maxdd", "pmcost") : null },
        d2.length ? tbl(["Stratégie", "Trades", "PF", "PSR", "Max DD", "Rendement net", "Vers D3"], d2.flatMap((e) => withBook(h("tr", { title: `depuis ${when(e.d2.since)} · réussite ${pctv(m2(e).winRate, 0)} · rendement ${pctv(m2(e).totalReturn, 2)}${e.diagnostic ? ` · diagnostic : ${e.diagnostic.cause}` : ""} · clic : positions et trades` }, nameCell(e, true),
          h("td", { class: "num" }, m2(e).trades ?? 0), h("td", { class: "num" }, f2(m2(e).profitFactor)), h("td", { class: "num" }, f2(m2(e).psr)),
          h("td", { class: "num" }, pctv(m2(e).maxDrawdown)), h("td", { class: "num " + cls(m2(e).totalReturn) }, pctv(m2(e).totalReturn, 2)), h("td", { class: e.verdict?.tone || "muted", style: "font-size:.78rem" }, e.verdict?.text ?? "verdict au prochain cycle")), e)))
          : empty("Aucune stratégie en D2.")),
      panel("Labo Prop Firms", { sub: "Spécialisation séparée de D1/D2 : contraintes, couvertures, références et résultats en simulation." },
        h("a", { href: "./prop-lab.html", style: "display:inline-flex;align-items:center;min-height:44px" }, "Ouvrir le Labo Prop Firms")),
      ssrnInbox(),
      panel("D1 · Labo synthétique", { id: "league-d1", sub: `5 scénarios de 500 h : GJR-GARCH, sauts, régimes, crise imposée · ${L.d1Queue?.cap ?? 8} nouveaux candidats / 24 h au plus${L.d1Queue ? ` (${L.d1Queue.admitted24h} admis, ${L.d1Queue.waiting} en attente)` : ""}`, tools: typeof LeagueView !== "undefined" ? LeagueView.omegas("pf", "maxdd", "stress") : null },
        d1.length ? D1Filter(tbl(["Blueprint", "Trades", "PF", "Max DD", "Survie stress", "Verdict"], d1.map((e) => { const x = d1s(e), ok = passed(e);
          return h("tr", { "data-ok": ok ? "1" : "0", "data-fam": e.family || "", title: ok ? `réussite ${pctv(x.winRate, 0)} · PSR ${f2(x.psr)}` : e.outReason || "" }, nameCell(e, false, true),
            h("td", { class: "num" }, x.trades), h("td", { class: "num" + (ok ? " up" : "") }, f2(x.profitFactor)), h("td", { class: "num" }, pctv(x.maxDrawdown)), h("td", { class: "num" }, pctv(x.stressSurvivalRate, 0)),
            h("td", { class: "num" }, ok ? qualChip(e) : prog(e.d1?.progress, h("span", { class: "chip neutral" }, "éliminé")))); })))
          : empty("Aucun Blueprint évalué pour l'instant.")));
  }

  /* ---------- Bandeau Flash Macro / Alpha (x_alpha.json → flash, filtre déterministe, 0 LLM) ---------- */
  const CAT_TONE = { taux: "cyan", "énergie": "warn", liquidations: "warn", "régulation": "violet", "géopolitique": "warn", quant: "cyan" };
  const SRC_LBL = { news: "Presse", x: "X", hn: "HN", substack: "Substack", medium: "Medium", github: "GitHub", reddit: "Reddit" };
  function flashTape() {
    const f = D.x?.flash, items = (f?.items || []).slice(0, 30);
    if (!items.length) return panel("Flash Macro / Alpha", { sub: "taux, énergie, liquidations, régulation, géopolitique, recherche quant" }, empty("Bandeau alimenté au prochain cycle de l'agent."));
    const age = (t) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(t)) / 60e3)); return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} j`; };
    const one = (x) => h(x.url ? "a" : "span", { class: "flash-item", ...(x.url ? { href: x.url, target: "_blank", rel: "noopener noreferrer" } : {}), title: x.title },
      h("span", { class: "chip " + (CAT_TONE[x.cat] || "neutral") }, x.cat), " ", h("span", {}, x.title), h("span", { class: "muted" }, ` · ${SRC_LBL[x.src] || x.src}${x.via ? ` (${String(x.via).slice(0, 24)})` : ""} · ${age(x.t)}`));
    // piste doublée pour une boucle sans à-coup ; vitesse proportionnelle à la longueur ; pause au survol et au focus
    const track = h("div", { class: "flash-track", style: `--dur:${Math.max(40, items.length * 7)}s` }, items.map(one), items.map((x) => { const e = one(x); e.setAttribute("aria-hidden", "true"); e.tabIndex = -1; return e; }));
    const s = f.stats || {};
    return panel("Flash Macro / Alpha", { sub: `${items.length} événement(s) structurant(s) sur 48 h · survol pour mettre en pause`,
      noteText: `Sources : Google News (banques centrales, énergie, géopolitique, régulation, chocs de marché), Hacker News, Substack, Medium / TDS, threads X indexés, GitHub. Filtre déterministe avant tout LLM (aucun appel) : clickbait grand public (« Top 10 stocks », « Why … is trending today », prédictions de prix), promotions crypto et sujets sans événement structurant écartés ; quasi-doublons fusionnés. Dernier tri : ${s.read ?? 0} lus, ${s.kept ?? 0} gardés, ${s.clickbait ?? 0} clickbait, ${s.promo ?? 0} promotions, ${s.offTopic ?? 0} hors sujet, ${s.dup ?? 0} doublons.` },
      h("div", { class: "flash", role: "region", "aria-label": "Bandeau Flash Macro / Alpha" }, track));
  }

  /* ---------- Explorateur de tout le marché + recherche niche à la demande (navigateur, 0 LLM) ---------- */
  const EX = { list: null, q: "", venue: "all", open: false, sel: null, res: null, loading: false };
  async function nicheSearch(x) {
    // requête : symbole + contexte (un ticker court comme « HYPE » est un mot courant) ; question Polymarket → mots clés
    const STOP = /^(will|the|a|an|of|in|on|by|to|be|before|after|and|or|for|at|is|than|more|less|end|2026|2027)$/i;
    const sym = x.name.replace(/^[a-z0-9]+:/i, "");
    const q = x.venue === "pm" ? x.name.replace(/[?"]/g, "").split(/\s+/).filter((w) => w.length > 2 && !STOP.test(w)).slice(0, 6).join(" ")
      : x.dex ? sym : `${sym} crypto`;
    EX.sel = x; EX.res = { loading: true }; render();
    const ent = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
    const strip = (s) => String(s || "").replace(/<[^>]+>/g, " ").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ent[e.toLowerCase()] ?? m).replace(/\s+/g, " ").trim();
    const [hn, bs] = await Promise.all([
      fetch(`https://hn.algolia.com/api/v1/search?tags=story&query=${encodeURIComponent(q)}&hitsPerPage=20&numericFilters=created_at_i>${Math.floor(Date.now() / 1000) - 90 * 86400}`).then((r) => r.json()).then((j) => (j.hits || []).map((x) => ({ src: "HN", t: x.created_at, text: strip(x.title || x.story_title ? `${x.title || x.story_title}${x.comment_text ? " — " + x.comment_text : ""}` : x.comment_text).slice(0, 220), url: `https://news.ycombinator.com/item?id=${x.objectID}` }))).catch((e) => [{ err: "Hacker News : " + e.message }]),
      fetch(`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(x.venue === "pm" ? q : (x.dex ? sym : "$" + sym))}&limit=25&sort=latest`).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then((j) => (j.posts || []).map((p) => ({ src: "Bluesky", t: p.record?.createdAt, text: strip(p.record?.text).slice(0, 220), url: `https://bsky.app/profile/${p.author?.handle}/post/${String(p.uri).split("/").pop()}`, who: p.author?.handle }))).catch((e) => [{ err: "Bluesky : " + e.message }]),
    ]);
    // pertinence locale : un symbole court (≤ 6 caractères) doit apparaître en capitales ou en $SYMBOLE (« HYPE » ≠ « hype ») ;
    // une question Polymarket : au moins deux de ses mots clés
    const keys = q.toLowerCase().split(/\s+/).filter((w) => w !== "crypto");
    // perp crypto du marché principal : « $HYPE », ou « HYPE » en capitales avec un mot de marché à côté (« IM HYPE » ≠ signal)
    const S0 = sym.replace(/[^A-Za-z0-9]/g, ""), CTX = /\b(crypto|token|coin|perps?|hyperliquid|price|chart|funding|long|short|liquidat\w*|pump|dump|ath|market cap|tvl|airdrop|staking|bitcoin|btc|eth|sol)\b/i;
    const relevant = (r) => r.err || (x.venue === "pm" ? keys.filter((w) => r.text.toLowerCase().includes(w)).length >= Math.min(2, keys.length)
      : sym.length <= 6 ? (new RegExp(`\\$${S0}\\b`).test(r.text) || (new RegExp(`(^|[^A-Za-z0-9])${S0}([^A-Za-z0-9]|$)`).test(r.text) && (x.dex || CTX.test(r.text))))
      : r.text.toLowerCase().includes(sym.toLowerCase()));
    const items = [...hn, ...bs].filter(relevant).sort((a, b) => (b.err ? -1 : 0) || Date.parse(b.t || 0) - Date.parse(a.t || 0));
    EX.res = { q, items, dropped: hn.length + bs.length - items.length }; render();
  }
  function explorer() {
    const body = h("div", {});
    const det = h("details", { class: "fold", ...(EX.open ? { open: "" } : {}) }, h("summary", {}, "Explorer tout le marché & recherche niche"), h("div", { class: "in" }, body));
    det.addEventListener("toggle", () => { EX.open = det.open; if (det.open && !EX.list && !EX.loading) { EX.loading = true; Markets.all().then((l) => { EX.list = l; EX.loading = false; render(); }).catch(() => { EX.loading = false; render(); }); } });
    if (!EX.open) return panel("Explorateur", { sub: "tout Hyperliquid (dex HIP-3 compris) et tout Polymarket, chargé à la demande" }, det);
    if (!EX.list) { body.append(h("p", { class: "muted" }, "Chargement de tous les contrats Hyperliquid et des marchés Polymarket…")); return panel("Explorateur", {}, det); }
    const rowsBox = h("div", {});
    const input = h("input", { type: "search", placeholder: "Chercher un actif (DOGE, xyz:CL, gold, Fed, élection…)", value: EX.q, "aria-label": "Chercher un actif" });
    const fill = () => {
      const rows = Markets.search(EX.list, EX.q, { venue: EX.venue, limit: 50 });
      rowsBox.replaceChildren(h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Actif", "Marché", "Prix", "24 h", "Volume 24 h", "Funding / h", ""].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, rows.map((x) => h("tr", {}, h("td", { title: x.name }, h("b", {}, x.venue === "pm" ? x.name.slice(0, 70) : x.name), x.venue === "pm" ? h("span", { class: "sub2" }, x.outcome) : null),
          h("td", {}, tag(x.venue === "pm" ? "pm" : "hl", x.group)), h("td", { class: "num" }, x.mark >= 1 ? x.mark.toLocaleString("fr-FR", { maximumFractionDigits: 4 }) : x.mark.toFixed(4)),
          h("td", { class: "num " + cls(x.chg) }, `${x.chg > 0 ? "+" : ""}${(x.chg * 100).toFixed(1)} %`), h("td", { class: "num" }, `${Math.round(x.vol).toLocaleString("fr-FR")} $`),
          h("td", { class: "num" }, x.venue === "hl" ? `${(x.funding * 100).toFixed(4)} %` : "—"),
          h("td", {}, h("button", { type: "button", class: "btn", style: "padding:3px 9px;font-size:.72rem", onclick: () => nicheSearch(x) }, "Rechercher les signaux X/News sur cet actif"))))))),
        h("p", { class: "muted", style: "font-size:.76rem" }, `${rows.length} résultat(s) affiché(s) sur ${EX.list.length} actifs${Markets.errors().length ? " · " + Markets.errors().join(" · ") : ""}`));
    };
    input.addEventListener("input", () => { EX.q = input.value; fill(); });
    fill();
    const venue = h("div", { class: "seg", role: "group" }, [["all", "Tous"], ["hl", "Hyperliquid"], ["hip3", "HIP-3"], ["pm", "Polymarket"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(EX.venue === k), onclick: () => { EX.venue = k; render(); } }, l)));
    body.append(h("div", { class: "toolbar" }, h("div", { style: "flex:1;min-width:220px" }, input), venue), rowsBox);
    if (EX.sel) {
      const q = EX.res?.q || EX.sel.name, links = [["Google News", `https://news.google.com/search?q=${encodeURIComponent(q)}&hl=fr`], ["X (recherche live)", `https://x.com/search?q=${encodeURIComponent(q)}&f=live`], ["Polymarket", `https://polymarket.com/search?q=${encodeURIComponent(q)}`]];
      body.append(h("div", { class: "card", style: "margin-top:12px;padding:12px;border:1px solid var(--line);border-radius:8px" },
        h("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap" }, h("b", {}, `Signaux : ${q}`), h("span", { class: "muted", style: "font-size:.76rem" }, "recherche à la demande dans le navigateur · 0 token LLM"),
          h("span", { style: "margin-left:auto;display:flex;gap:8px" }, links.map(([l, u]) => h("a", { href: u, target: "_blank", rel: "noopener noreferrer", class: "muted", style: "font-size:.78rem" }, l + " ↗")))),
        EX.res?.loading ? h("p", { class: "muted" }, "Recherche…") : h("ul", { style: "margin:8px 0 0 18px;font-size:.8rem;display:flex;flex-direction:column;gap:4px" },
          (EX.res?.items || []).map((r) => r.err ? h("li", { class: "muted" }, r.err) : h("li", {}, h("span", { class: "chip neutral" }, r.src), " ", r.url ? h("a", { href: r.url, target: "_blank", rel: "noopener noreferrer", style: "color:inherit" }, r.text || "(sans texte)") : r.text,
            h("span", { class: "muted" }, ` · ${r.who ? "@" + r.who + " · " : ""}${r.t ? when(r.t) : ""}`))),
          (EX.res?.items || []).length ? null : h("li", { class: "muted" }, "Aucun signal pertinent sur Hacker News ni Bluesky : essaie les liens Google News et X ci-dessus."),
          EX.res?.dropped ? h("li", { class: "muted", style: "list-style:none;font-size:.72rem" }, `${EX.res.dropped} résultat(s) hors sujet écarté(s) (symbole absent du texte)`) : null),
        h("p", { class: "muted", style: "font-size:.72rem;margin:8px 0 0" }, "Google News et X ne se lisent pas depuis une page web (CORS) : ils s'ouvrent dans un nouvel onglet. Hacker News et Bluesky sont interrogés directement.")));
    }
    return panel("Explorateur", { sub: "tout Hyperliquid (dex HIP-3 compris) et tout Polymarket · recherche niche à la demande" }, det);
  }

  function render() {
    if (!z.box) return;
    if (!base()) return z.box.replaceChildren(empty(`Instantané : la page ${mode === "ligues" ? "des ligues" : mode === "match" ? "du match expérimental" : "X Alpha"} n'est visible que sur le site en ligne ou dans la version locale (node server.mjs).`));
    if (mode === "match") return z.box.replaceChildren(d2Match());
    if (mode === "ligues") return z.box.replaceChildren(...(typeof LeagueView !== "undefined" ? LeagueView.top(D) : []), typeof LeagueJudge !== "undefined" ? LeagueJudge.panel(D.lg) : "", regimeBand(D.x?.regime) || "", leagues());
    if (D.err) return z.box.replaceChildren(empty(D.err));
    if (!D.x) return z.box.replaceChildren(empty("Chargement…"));
    z.box.replaceChildren(head(), regimeBand(D.x?.regime) || "", infinity(), ssrnInbox() || "", flashTape(), explorer(),
      h("p", { class: "disclaimer" }, "Posts filtrés (spams, airdrops, parrainage, doublons) et pondérés par crédibilité et engagement ; le flux ε par actif sert toujours de contexte aux votants (dossier des LLM), jamais de déclencheur."));
  }

  return mode === "match" ? {
    title: () => ["Match expérimental D2"],
    sub: "Consultation secondaire. Le retrait de la navigation principale ne gèle pas les collectes existantes.",
    init(box) { z.box = h("div", {}); box.append(z.box); render(); load(); },
    update() { if (Date.now() - D.at > 60_000) load(); },
  } : mode === "ligues" ? {
    title: () => ["Ligues ", h("em", {}, "D1 → D3")],
    sub: "Sélection en trois étapes : laboratoire synthétique, simulation sur prix observés à paramètres gelés, puis ensemble actif.",
    init(box) { z.box = h("div", { style: "display:flex;flex-direction:column;gap:22px" }); box.append(z.box); render(); load(); },
    update() { if (Date.now() - D.at > 60_000) load(); },
  } : {
    title: () => ["X Alpha ", h("em", {}, "(ε / ∞)")],
    sub: "Signaux courts par ticker (ε) et bibliothèque de stratégies (∞) tirées de X, arXiv, GitHub et des blogs quant. La compétition est dans l'onglet Ligues.",
    init(box) { z.box = h("div", { style: "display:flex;flex-direction:column;gap:22px" }); box.append(z.box); render(); load(); },
    update() { if (Date.now() - D.at > 60_000) load(); },   // recharge (et recompte les durées de vie) chaque minute
  };
})(); }
App.views.xalpha = makeXAlpha("x");
App.views.ligues = makeXAlpha("ligues");
App.views["ligues-match"] = makeXAlpha("match");
