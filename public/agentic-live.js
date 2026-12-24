// Page « Trading agentique » : lit le résumé public du collecteur réel et les rejeux publiés. Lecture seule.
export const LIVE = "https://raw.githubusercontent.com/eclin-hub/0xHarpoon/agentic-public/agentic-status.json", COPY = "./agentic-status.json", BENCH = "./agentic-bench.json", MIN = 60e3, DAY = 864e5;
export const LATE = 45 * MIN;   // relevé attendu toutes les 15 min, résumé publié à chaque relève
export const valid = (s) => s?.schema === 1 && s.kind === "prospective-paper" && Number.isFinite(s.generatedAt) && Number.isFinite(s.collector?.lastTick) && Array.isArray(s.sources) && Array.isArray(s.hypotheses);
export const validBench = (b) => b?.schema === 1 && Array.isArray(b.groups) && b.groups.every((g) => ["rejeu", "fictif"].includes(g.kind) && Array.isArray(g.rows));
const nf = (d) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }), fin = Number.isFinite;
export const num = (x, d = 0) => (fin(x) ? nf(d).format(x) : "ND"), signed = (x, d = 2) => (fin(x) ? (x > 0 ? "+" : "") + nf(d).format(x) : "ND");
export function ago(t, now) { if (!fin(t)) return "jamais reçu"; const m = Math.max(0, Math.round((now - t) / MIN)); return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 2880 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} jours`; }
export const say = (t) => (t === null || t === undefined ? "Maintien" : t > 0 ? `Acheteur ${num(t * 100)} %` : t < 0 ? `Vendeur ${num(-t * 100)} %` : "Hors marché");
const when = (t) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }), day = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "UTC" });
// Position visée : dernière décision réelle ; un maintien garde la précédente, et sans aucune décision le compte est hors marché.
export function stance(h) { const last = h.decisions[0], set = h.decisions.find((d) => d.target !== null); return { target: set ? set.target : 0, hold: !!last && last.target === null, last, set }; }
// Ordre expiré : cible décidée, mais la position tenue en reste loin après le délai d'exécution (une heure sans relevé l'annule).
export function expired(h, lastTick) { const { set } = stance(h); return !!set && Number.isFinite(h.position) && lastTick - set.at > 60 * MIN && Math.abs(set.target - h.position) > 0.15; }
// Sort d'un ordre : lu du rejeu publié ; à défaut, déduit de la position tenue pour la dernière cible seulement.
export const lapsed = (h, d, lastTick) => d.target !== null && (d.fate ? d.fate === "expiré" : d === stance(h).set && expired(h, lastTick));
export const freshness = (s, now) => { const age = now - s.collector.lastTick; return { late: age > LATE + 15 * MIN || age < -5 * MIN, age }; };
// État du flux seulement : sans heure de lecture, ou avec une heure future (5 min de tolérance d'horloge), rien n'est dit lu.
export const sourceState = (x, now, maxH = { macro: 8, fed: 3, market: 2, news: 6, house: 3 }) => (x.status !== "ok" ? x.status ?? "manquant" : !fin(x.observedAt) ? "sans heure" : x.observedAt > now + 5 * MIN ? "heure future" : now - x.observedAt > (x.maxAgeH ?? maxH[x.id] ?? 6) * 3600e3 ? "ancien" : "flux lu");
// Un flux qui répond n'est ni un événement récent, ni une information utilisée : les trois faits se lisent séparément.
export function sourceFacts(x, now) {
  const out = []; if (fin(x.lastEventAt)) out.push(x.lastEventAt > now + 5 * MIN ? "dernier événement à une heure future" : `dernier événement ${ago(x.lastEventAt, now)}`);
  if (fin(x.eligible)) out.push(`${num(x.eligible)} éligible${x.eligible > 1 ? "s" : ""} au dernier créneau`);
  if (fin(x.used)) out.push(x.used > 0 ? `${num(x.used)} remis à un décideur` : fin(x.usedSlot) ? "aucun remis à un décideur" : "jamais utilisé pour décider"); return out;
}
// Taux sans risque en dollars, intérêt simple, jours calendaires exacts sur 365 : même durée que le résultat comparé.
export const riskFree = (annualPct, from, to) => (fin(annualPct) && fin(from) && to > from ? (annualPct * (to - from)) / DAY / 365 : null);
// Taux daté : chaque valeur vaut à partir de sa réception. Période non couverte, registre en désordre ou lecture trop ancienne : null, jamais le dernier taux appliqué au passé.
export function accrued(r, from, to, maxStale = 7 * DAY) {
  const L = r?.ledger; if (!Array.isArray(L) || !L.length || !fin(from) || !(to > from) || !fin(r.seenAt) || to - r.seenAt > maxStale || L.some((x, i) => !fin(x.pct) || !fin(x.from) || (i && x.from <= L[i - 1].from)) || L[0].from > from) return null;
  return L.reduce((a, x, i) => a + (riskFree(x.pct, Math.max(from, x.from), Math.min(to, L[i + 1]?.from ?? to)) ?? 0), 0);
}
// Le mot suit le signe seulement si l'échantillon suffit et si la référence existe ; sinon ND, jamais une couleur.
export const MIN_DAYS = 28, MIN_DECISIONS = 30;
export function verdict({ excess, days, decisions }) { return !fin(excess) || !(days >= MIN_DAYS) || !(decisions >= MIN_DECISIONS) ? { word: "ND", cls: "nd" } : excess > 0 ? { word: "Devant", cls: "up" } : excess < 0 ? { word: "Derrière", cls: "down" } : { word: "Égal", cls: "nd" }; }
export function liveRows(s) {
  const to = s.collector.lastTick, days = s.collector.validDays;
  return s.hypotheses.map((h) => { const b = h.books, net = b ? (b[0].net / s.capital) * 100 : null, p = b?.find((x) => x.name === "toujours acheteur"), R = h.reference, rf = b && fin(R?.net) ? accrued(s.riskFree, R.at, to) : null, ex = rf !== null ? ((b[0].net - R.net) / (s.capital + R.net)) * 100 - rf : null;
    return { name: h.short ?? h.title.replace(/ \(.*/, ""), net, excess: ex, passive: p ? net - (p.net / s.capital) * 100 : null, factors: h.influence?.factors ?? [], changed: h.influence?.changedPct ?? null, ...verdict({ excess: ex, days, decisions: h.decisionsCount }) }; });
}
export const benchRows = (g) => g.rows.map((r) => ({ ...r, ...(g.kind === "fictif" ? { word: "Fictif", cls: "nd" } : verdict({ excess: r.excess, days: r.days ?? g.days, decisions: r.decisions })) }));

if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id), el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const kpi = (label, value) => { const d = el("div"); d.append(el("small", label), el("b", value)); return d; }, tone = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
  let S = null, B = null, chosen = null, copy = false;
  const TABS = ["decisions", "sources", "comparatif"];
  function tab(id, focus) { for (const t of TABS) { const on = t === id, b = $("t-" + t); b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; $("p-" + t).hidden = !on; if (on && focus) b.focus(); } history.replaceState(null, "", "#" + id); }
  TABS.forEach((t, i) => { const b = $("t-" + t); b.onclick = () => tab(t); b.onkeydown = (e) => { const n = { ArrowRight: i + 1, ArrowLeft: i - 1 + TABS.length, Home: 0, End: TABS.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); tab(TABS[n % TABS.length], true); }; });
  tab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "decisions");
  function group(title, sub, rows, cls) {
    const tb = el("tbody", undefined, cls), hr = el("tr"), th = el("th", title + " "); th.colSpan = 6; th.scope = "rowgroup"; th.append(el("small", sub)); hr.append(th); tb.append(hr);
    for (const r of rows) { const tr = el("tr"), n = r.cls !== "nd"; tr.append(el("td", r.name), el("td", signed(r.net), fin(r.net) ? "" : "nd"), el("td", signed(r.excess), n ? tone(r.excess) : "nd"), el("td", signed(r.passive), n ? tone(r.passive) : "nd"), el("td", r.factors?.length ? r.factors.slice(0, 2).join(", ") + (fin(r.changed) ? ` ${num(r.changed)}\u00a0%` : "") : "ND"), el("td", r.word, r.cls)); tb.append(tr); }
    return tb;
  }
  function board(now) {
    const b = $("board"); b.querySelectorAll("tbody").forEach((x) => x.remove());
    if (S) b.append(group("Réel, papier", `depuis le ${day(S.collector.startAt)} · ${S.collector.validDays} j complet${S.collector.validDays > 1 ? "s" : ""}`, liveRows(S), "real"));
    // les données fictives restent dans l'onglet Comparatif dès qu'un rejeu sur données réelles existe
    const real = B?.groups.some((g) => g.kind === "rejeu"), F = $("fictive"); F.hidden = !real; F.querySelectorAll("tbody").forEach((x) => x.remove());
    for (const g of B?.groups ?? []) (real && g.kind === "fictif" ? F.querySelector("table") : b).append(group(g.label, `${g.period} · N\u00a0=\u00a0${num(g.n)}${g.benchmark === "liquidités" ? " · écart aux liquidités" : ""}`, benchRows(g), g.kind === "fictif" ? "fic" : "past"));
  }
  function table(P) {
    const w = el("div", undefined, "scroll"), t = el("table"), hd = el("tr"), th = el("thead"), tb = el("tbody"); for (const x of P.columns) { const c = el("th", x); c.scope = "col"; hd.append(c); } th.append(hd);
    for (const r of P.rows) { const tr = el("tr"); tr.append(...r.map((c) => el("td", String(c), c === "ND" ? "nd" : ""))); tb.append(tr); } t.append(th, tb); w.append(t); return [w, el("p", P.note, "nd")];
  }
  // le premier tableau est ouvert, les autres à un clic
  function params() { const was = new Set([...$("params").querySelectorAll("details[open]")].map((d) => d.dataset.k)), first = !$("params").children.length; $("params").replaceChildren(...(B?.tables ?? []).map((P, i) => { const d = el("details"), s = el("summary"); s.append(el("b", P.title)); d.dataset.k = P.title; d.open = first ? i === 0 : was.has(P.title); d.append(s, ...table(P)); return d; })); }
  function render() {
    const now = Date.now(); board(now); params(); if (!S) return;
    const f = freshness(S, now), agent = S.hypotheses.find((h) => h.role === "agent"), a = stance(agent), c = S.collector, me = liveRows(S)[S.hypotheses.indexOf(agent)], st = S.sources.map((x) => sourceState(x, now)), got = st.filter((x) => x === "flux lu").length;
    const lost = expired(agent, c.lastTick), kept = Math.round(agent.position * 20) / 20;
    $("target").textContent = say(lost ? kept : a.target);
    $("why").textContent = lost ? `ordre « ${say(a.target)} » expiré, collecte interrompue` : !a.last ? (now < agent.startAt ? `première décision le ${when(agent.startAt)}` : "aucune décision enregistrée") : a.hold ? `maintien : ${a.last.why}` : a.last.why;
    $("facts").replaceChildren(...[["Capital", num(S.capital) + " $"], ["P&L net", fin(me.net) ? signed(me.net) + " %" : "ND"], ["Exposition", agent.position === null ? "ND" : num(agent.position * 100) + " %"], ["Prochain", when(Math.max(S.nextSlot, agent.startAt)).slice(-5)], ["Flux lus", `${got} sur ${S.sources.length}`]].map(([k, v]) => { const d = el("div"); d.append(el("dt", k), el("dd", v)); return d; }));
    $("state").className = "state" + (f.late ? " late" : ""); $("state").textContent = `${f.late ? "Collecte en retard" : "Collecte active"}, relevé ${ago(c.lastTick, now)}${copy ? ", copie jointe au site" : ""}. ${agent.asset ?? S.asset} ${S.price ? num(S.price.usd) + " $" : "prix manquant"}.`;
    const h = S.hypotheses.find((x) => x.id === chosen) ?? agent;
    $("who").replaceChildren(...S.hypotheses.map((x) => { const b = el("button", x.short ?? x.title.replace(/ \(.*/, "")); b.type = "button"; b.setAttribute("aria-pressed", String(x === h)); b.onclick = () => { chosen = x.id; render(); [...$("who").children][S.hypotheses.indexOf(x)].focus(); }; return b; }));
    $("decisions").replaceChildren(...(h.decisions.length ? h.decisions.slice(0, 12).map((d) => { const li = el("li"), t = el("time", when(d.slot)); t.dateTime = new Date(d.slot).toISOString(); li.append(t, el("b", (d.asset ? d.asset + " " : "") + (lapsed(h, d, c.lastTick) ? "Non exécuté" : say(d.target)), lapsed(h, d, c.lastTick) ? "nd" : ""), el("span", d.score === null ? "" : "score " + num(d.score, 2), "num"), el("span", (lapsed(h, d, c.lastTick) ? `Cible « ${say(d.target)} » expirée avant exécution, position inchangée. ` : "") + d.why, "why")); return li; }) : [el("li", now < h.startAt ? `Première décision le ${when(h.startAt)}.` : "Aucune décision enregistrée.", "only")]));
    $("rule").textContent = `${h.decisionsCount} décision${h.decisionsCount > 1 ? "s" : ""}, ${h.holds} maintien${h.holds > 1 ? "s" : ""}. Un maintien garde la position précédente. ${h.rule ? h.rule.replaceAll(">=", "≥").replaceAll("<=", "≤") : ""}`;
    const m = S.sentiment, mood = (x) => (x > 0.3 ? "haussier" : x < -0.3 ? "baissier" : "partagé"), scored = agent.decisions.find((d) => d.score !== null);
    $("sentiment").replaceChildren(kpi("Lecture de l'agent", scored ? `${num(scored.score, 2)}, ${mood(scored.score)}` : "ND"), kpi("Lexique fixe", m?.lexicon == null ? "ND" : `${num(m.lexicon, 2)}, ${mood(m.lexicon)}`), kpi("Dépêches lues", m ? num(m.items) : "ND"), kpi("Peur et avidité", m?.fearGreed == null ? "ND" : `${num(m.fearGreed)} sur 100`));
    const list = (L) => { const u = el("ul", undefined, "src"); u.append(...L.map((x) => { const s = sourceState(x, now), li = el("li"); li.append(el("span", x.label), el("span", s, s === "flux lu" ? "" : "warn"), el("small", [fin(x.observedAt) && x.observedAt <= now + 5 * MIN ? "lu " + ago(x.observedAt, now) : null, ...sourceFacts(x, now), x.firstAt ? "première le " + when(x.firstAt) : null, x.note, x.use].filter(Boolean).join(" · "))); return li; })); return u; };
    const R = S.registry?.length ? S.registry : [{ market: "Sources de l'essai en cours", sources: S.sources }], was = new Set([...$("sources").querySelectorAll("details[open]")].map((d) => d.dataset.k));
    $("sources").replaceChildren(...R.map((g, i) => { const d = el("details"), s = el("summary"), ok = g.sources.filter((x) => sourceState(x, now) === "flux lu").length; d.dataset.k = g.market; d.open = was.size ? was.has(g.market) : i === 0 && R.length === 1; s.append(el("b", g.market), el("span", `${ok} sur ${g.sources.length}${g.mode ? ", " + g.mode : ""}`)); d.append(s, list(g.sources)); return d; }));
    if (agent.books) { const t = el("table"), hd = el("tr"), th = el("thead"), tb = el("tbody"); for (const x of ["Agent et témoins", "Net $", "Coûts doublés"]) { const e = el("th", x); e.scope = "col"; hd.append(e); } th.append(hd); for (const b of agent.books) { const tr = el("tr"); tr.append(el("td", b.name), ...[b.net, b.netDoubleCosts].map((v) => el("td", signed(v)))); tb.append(tr); } t.append(th, tb); $("compare").replaceChildren(el("h3", "Essai réel en cours"), t); }
    else $("compare").replaceChildren(el("h3", "Essai réel en cours"), el("p", "Aucun gain affiché avant un premier jour complet de collecte.", "nd"));
    const n = S.house?.net; $("house").textContent = n ? `Algorithmes des ligues sur ${S.asset}, ${ago(S.house.at, now)} : ${n.long} acheteur${n.long > 1 ? "s" : ""}, ${n.short} vendeur${n.short > 1 ? "s" : ""}, ${n.flat} sans position.` : "Positions des algorithmes des ligues : manquantes.";
    $("collector").replaceChildren(kpi("Relevés", num(c.ticks)), kpi("Jours complets", `${num(c.validDays)} sur ${num(c.needDays)}`), kpi("Interruptions", num(c.gaps)), kpi("Début", when(c.startAt)));
    $("colNote").textContent = `Un relevé toutes les ${c.everyMin} minutes si le poste de collecte est actif. Une interruption de plus d'une heure retire la journée du calcul.${c.lastGapAt ? ` Dernière reprise le ${when(c.lastGapAt)}.` : ""} Journal scellé, empreinte ${c.head.slice(0, 12)}.`;
  }
  async function load() {
    const get = async (u, ok) => { const r = await fetch(u + "?t=" + Math.floor(Date.now() / MIN), { cache: "no-store" }); if (!r.ok) throw new Error(String(r.status)); const s = await r.json(); if (!ok(s)) throw new Error("format"); return s; };
    const [live, kept, bench] = await Promise.allSettled([get(LIVE, valid), get(COPY, valid), get(BENCH, validBench)]); B = bench.value ?? B; const next = live.value ?? S ?? kept.value;
    if (next) { copy = !live.value; S = next; } else { $("target").textContent = "Collecte indisponible"; $("state").className = "state late"; $("state").textContent = "Aucun chiffre réel n'est affiché."; }
    render();
  }
  load(); setInterval(load, 5 * MIN);
}
