// Page « Labo agents » : lit le résumé public du collecteur réel et les rejeux publiés. Lecture seule ; les calculs sont dans agentic-core.js.
import { LIVE, COPY, BENCH, MIN, PROOF, MIN_DECISIONS, valid, validBench, num, signed, ago, say, when, day, stance, expired, lapsed, freshness, sourceState, sourceFacts, liveRows, benchRows, proof, tally, common } from "./agentic-core.js";
export * from "./agentic-core.js";

if (typeof document !== "undefined") {
  const fin = Number.isFinite, $ = (id) => document.getElementById(id), el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const kpi = (label, value) => { const d = el("div"); d.append(el("small", label), el("b", value)); return d; }, tone = (v) => (v > 0 ? "up" : v < 0 ? "down" : ""), pl = (n, one, many = one + "s") => `${num(n)} ${n > 1 ? many : one}`;
  let S = null, B = null, chosen = null, copy = false, drawn = false; const opened = new Set();

  /* ---------- onglets et adresses ---------- */
  const TABS = ["decisions", "sources", "comparatif"];
  function tab(id, { focus, write } = {}) {
    for (const t of TABS) { const on = t === id, b = $("t-" + t); b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; $("p-" + t).hidden = !on; if (on && focus) b.focus(); }
    if (write) { history.replaceState(null, "", "#" + id); globalThis.Shell?.current("agentic-trading.html#" + id); }
  }
  TABS.forEach((t, i) => { const b = $("t-" + t); b.onclick = () => tab(t, { write: true }); b.onkeydown = (e) => { const n = { ArrowRight: i + 1, ArrowLeft: i - 1 + TABS.length, Home: 0, End: TABS.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); tab(TABS[n % TABS.length], { focus: true, write: true }); }; });
  function follow() { const id = location.hash.slice(1), on = TABS.includes(id); tab(on ? id : "decisions"); if (on) $("t-" + id).parentElement.scrollIntoView(); else if (id === "rejeu") $("rejeu").scrollIntoView(); else if (!id && drawn) window.scrollTo(0, 0); }

  /* ---------- lignes : le résultat d'abord, le détail à la demande ---------- */
  const state = (r) => { const p = proof(r), s = el("span", PROOF[p.key], "proof " + p.key); s.title = p.why; return s; };
  function facts(L) { const d = el("dl", undefined, "more"); d.append(...L.filter((x) => x && x[1] !== null && x[1] !== undefined && x[1] !== "").map(([k, v, wide]) => { const g = el("div", undefined, wide ? "wide" : ""), dd = el("dd"); dd.append(v); g.append(el("dt", k), dd); return g; })); return d; }
  function pair(key, name, cells, more) {
    const tr = el("tr"), det = el("tr", undefined, "det"), td = el("td"), b = el("button", name), th = el("th"), id = "d-" + key.replace(/[^\w]+/g, "-"), show = (on) => { b.setAttribute("aria-expanded", String(on)); det.hidden = !on; if (on && !td.firstChild) td.append(facts(more())); };
    th.scope = "row"; b.type = "button"; b.setAttribute("aria-controls", id); det.id = id; b.onclick = () => { const on = b.getAttribute("aria-expanded") !== "true"; on ? opened.add(key) : opened.delete(key); show(on); };
    td.colSpan = cells.length + 1; det.append(td); th.append(b); tr.append(th, ...cells); show(opened.has(key)); return [tr, det];
  }
  const cell = (text, cls) => el("td", text, cls), gap = (v, ok) => cell(signed(v), !fin(v) ? "nd" : ok ? tone(v) : ""), wrap = (node, cls) => { const t = el("td", undefined, cls); t.append(node); return t; };
  function body(table, rows) { table.querySelectorAll("tbody").forEach((x) => x.remove()); const b = el("tbody"); b.append(...rows.flat()); table.append(b); }

  /* ---------- positions décidées : une case par créneau, les mêmes créneaux pour tous ---------- */
  function slots(h, at) {
    const D = new Map(h.decisions.map((d) => [d.slot, d])), box = el("div", undefined, "slots"), words = [];
    for (const t of at) { const d = D.get(t), v = d?.target, i = el("i", undefined, !fin(v) ? "none" : v === 0 ? "flat" : v > 0 ? "long" : "short"); if (fin(v) && v) i.style.setProperty("--h", Math.max(12, Math.min(100, Math.abs(v) * 100)) + "%"); i.title = `${when(t)} : ${d ? say(v) : "pas de décision"}`; words.push(i.title); box.append(i); }
    box.setAttribute("role", "img"); box.setAttribute("aria-label", `Derniers créneaux. ${words.join(" ; ")}`); return box;
  }
  function board() {
    const at = [...new Set(S.hypotheses.flatMap((h) => h.decisions.map((d) => d.slot)))].sort((a, b) => a - b).slice(-12); $("slotsHead").textContent = at.length ? `${at.length} derniers créneaux` : "Derniers créneaux";
    const R = liveRows(S), c = S.collector, C = common(S.hypotheses);
    $("common").textContent = `Papier, depuis le ${day(c.startAt)}. Même actif, même capital de ${num(S.capital)} $, mêmes créneaux de ${S.hypotheses[0]?.slotHours ?? 4} h.`;
    const least = Math.min(...S.hypotheses.map((h) => h.decisionsCount));
    $("sample").replaceChildren(meter("Jours complets", c.validDays, c.needDays, "avant tout verdict"), meter("Décisions min.", least, MIN_DECISIONS, "compte le moins actif : minimum pour juger un écart"), meter("Créneaux communs", C.decided, C.asked, C.complete ? "créneaux où tous les comptes ont décidé" : "fenêtre publiée : créneaux où tous ont décidé"));
    body($("board"), S.hypotheses.map((h, i) => { const r = R[i], k = h.costs, paid = k ? k.fees + k.slippage + k.funding : null;
      return pair("live " + h.id, r.name, [wrap(slots(h, at), "slots-c"), cell(signed(r.net), fin(r.net) ? tone(r.net) : "nd"), gap(r.excess, r.cls !== "nd"), gap(r.passive, r.cls !== "nd"), cell(`${num(h.decisionsCount)}`), cell(num(paid, 2), fin(paid) ? "" : "nd"), wrap(state(r), "st")], () => [
        ["État", proof(r).why], ["Contre achat simple", signed(r.passive) + " %"], ["Décisions", num(h.decisionsCount)], ["Position", h.position === null ? "inconnue" : say(Math.round(h.position * 20) / 20)], ["Maintiens faute de données", num(h.holds)], ["Exécutions", k ? num(k.fills) : "ND"],
        ["Frais", k ? num(k.fees, 2) + " $" : "ND"], ["Écart de prix", k ? num(k.slippage, 2) + " $" : "ND"], ["Financement", k ? (k.funding < 0 ? `${num(-k.funding, 2)} $ reçus` : `${num(k.funding, 2)} $ payés`) : "ND"], ["Départ", when(h.startAt)],
        ["Influences", r.factors.length ? r.factors.join(", ") + (fin(r.changed) ? `, ${num(r.changed)} % des décisions changées` : ", effet pas encore mesuré") : "ND"], h.books && ["Témoins", h.books.slice(1).map((b) => `${b.name} ${signed(b.net)} $`).join(", "), true],
        ["Hypothèse testée", h.claim, true], ["Règle", h.rule?.replaceAll(">=", "≥").replaceAll("<=", "≤"), true]]); }));
  }
  function meter(label, n, of, note) { const d = el("div"), m = el("meter"); m.min = 0; m.max = Math.max(of, 1); m.value = n; m.setAttribute("aria-label", `${label} : ${num(n)} sur ${num(of)}`); const b = el("b", num(n)); b.append(el("small", ` sur ${num(of)}`)); d.append(el("span", label), b, m, el("small", note)); return d; }

  /* ---------- rejeu : chaque compte placé sur la même échelle que ses deux témoins ---------- */
  function strip(r, lo, hi) {
    const at = (v) => ((v - lo) / (hi - lo)) * 100, cash = r.net - r.excess, hold = r.net - r.passive, d = el("div", undefined, "strip"); d.setAttribute("role", "img"); d.setAttribute("aria-label", `Net ${signed(r.net)} %, cash ${signed(cash)} %, achat simple ${signed(hold)} %`);
    const mk = (cls, v) => { const i = el("i", undefined, cls); i.style.left = at(v) + "%"; return i; }, zero = mk("m-zero", 0), line = mk("m-line", Math.min(cash, r.net)), net = mk("m-net " + tone(r.excess), r.net);
    line.style.width = Math.abs(at(cash) - at(r.net)) + "%"; net.dataset.gap = at(cash) - at(r.net); d.append(zero, line, mk("m-cash", cash), mk("m-hold", hold), net); return d;
  }
  function replay() {
    const g = B?.groups.find((x) => x.kind === "rejeu"), sec = $("rejeu"); sec.hidden = !g; if (!g) return;
    const R = benchRows(g), V = R.flatMap((r) => [r.net, r.net - r.excess, r.net - r.passive, 0]).filter(fin), pad = (Math.max(...V) - Math.min(...V)) * 0.03, lo = Math.min(...V) - pad, hi = Math.max(...V) + pad;
    $("replayNote").textContent = `La même règle à poids égaux, un compte par actif, ${g.period}. Chaque compte est comparé à ses témoins sur ses propres dates ; les durées diffèrent, ne classez pas les actifs entre eux.`;
    body($("replay"), R.map((r) => pair("replay " + r.name, r.name, [wrap(strip(r, lo, hi), "strip-c"), cell(signed(r.net)), gap(r.excess, r.cls !== "nd"), gap(r.passive, r.cls !== "nd"), cell(num(r.days) + " j"), cell(num(r.decisions)), wrap(state(r), "st")], () => [
      ["État", proof(r).why], ["Cash sur la période", signed(r.net - r.excess) + " %"], ["Achat simple sur la période", signed(r.net - r.passive) + " %"], ["Durée comparée", num(r.days) + " jours"], ["Observations", pl(r.decisions, "décision")], ["Source la plus influente", r.factors?.length ? `${r.factors[0]}, ${num(r.changed)} % des décisions changent sans elle` : "ND"]])));
    if (!drawn) { drawn = true; requestAnimationFrame(() => { const M = [...sec.querySelectorAll(".strip .m-net")]; for (const m of M) m.dataset.from = (m.dataset.gap / 100) * m.parentElement.clientWidth; globalThis.Motion?.fromCash(M); }); }
  }
  function fictive() {
    const G = B?.groups.filter((g) => g.kind === "fictif") ?? [], F = $("fictive"), t = F.querySelector("table"); F.hidden = !G.length; t.querySelectorAll("tbody").forEach((x) => x.remove());
    for (const g of G) { const b = el("tbody"); for (const r of benchRows(g)) { const tr = el("tr"), th = el("th", r.name); th.scope = "row"; tr.append(th, cell(signed(r.net)), cell(signed(r.excess)), cell(signed(r.passive)), wrap(state(r), "st")); b.append(tr); } t.append(b); }
  }
  function conclusion() {
    const L = S ? tally(liveRows(S)) : null, P = B ? tally(B.groups.filter((g) => g.kind === "rejeu").flatMap(benchRows)) : null, ok = (L?.ok ?? 0) + (P?.ok ?? 0);
    const part = (n, what) => [n.open ? `${num(n.open)} non prouvé${n.open > 1 ? "s" : ""}` : null, n.out ? `${num(n.out)} rejeté${n.out > 1 ? "s" : ""}` : null].filter(Boolean).join(" et ") + " " + what;
    $("conclusion").replaceChildren(el("b", !L && !P ? "Évaluation indisponible." : ok ? `${pl(ok, "compte exploitable", "comptes exploitables")}.` : "Aucun compte exploitable."), " " + [L && part(L, "en papier"), P && part(P, "au rejeu")].filter(Boolean).join(", ") + ".");
  }

  function table(P) {
    const w = el("div", undefined, "scroll"), t = el("table"), hd = el("tr"), th = el("thead"), tb = el("tbody"); w.tabIndex = 0; w.setAttribute("role", "region"); w.setAttribute("aria-label", P.title); for (const x of P.columns) { const c = el("th", x); c.scope = "col"; hd.append(c); } th.append(hd);
    for (const r of P.rows) { const tr = el("tr"); tr.append(...r.map((c) => el("td", String(c).replace(/(^|[ (])-(?=\d)/g, "$1−"), c === "ND" ? "nd" : ""))); tb.append(tr); } t.append(th, tb); w.append(t); return [w, el("p", P.note, "nd")];
  }
  // le premier tableau est ouvert, les autres à un clic
  function params() { const was = new Set([...$("params").querySelectorAll("details[open]")].map((d) => d.dataset.k)), first = !$("params").children.length; $("params").replaceChildren(...(B?.tables ?? []).map((P, i) => { const d = el("details"), s = el("summary"); s.append(el("b", P.title)); d.dataset.k = P.title; d.open = first ? i === 0 : was.has(P.title); d.append(s, ...table(P)); return d; })); }

  function render() {
    const now = Date.now(); document.querySelector("main").classList.add("ready"); replay(); fictive(); params(); conclusion(); if (!S) return; board();
    const f = freshness(S, now), agent = S.hypotheses.find((h) => h.role === "agent"), a = stance(agent), c = S.collector, me = liveRows(S)[S.hypotheses.indexOf(agent)], st = S.sources.map((x) => sourceState(x, now)), got = st.filter((x) => x === "flux lu").length;
    const lost = expired(agent, c.lastTick), kept = Math.round(agent.position * 20) / 20, asset = agent.asset ?? S.asset;
    $("target").textContent = say(lost ? kept : a.target);
    $("why").textContent = lost ? `Ordre « ${say(a.target)} » expiré, collecte interrompue.` : !a.last ? (now < agent.startAt ? `Première décision le ${when(agent.startAt)}.` : "Aucune décision enregistrée.") : a.hold ? `Maintien : ${a.last.why}` : a.last.why;
    $("facts").replaceChildren(...[["Actif", asset], ["Cours", S.price ? num(S.price.usd) + " $" : "manquant"], ["Exposition", agent.position === null ? "ND" : num(agent.position * 100) + " %"], ["Net de l'agent", fin(me.net) ? signed(me.net) + " %" : "ND"], ["Prochaine décision", when(Math.max(S.nextSlot, agent.startAt)).slice(-5)], ["Sources lues", `${got} sur ${S.sources.length}`]].map(([k, v]) => { const d = el("div"); d.append(el("dt", k), el("dd", v, v === "ND" ? "nd" : "")); return d; }));
    $("state").className = "state" + (f.late ? " late" : ""); $("state").textContent = `${f.late ? "Collecte en retard" : "Collecte active"}, relevé ${ago(c.lastTick, now)}${copy ? ", copie jointe au site" : ""}. Papier : argent fictif, aucun ordre réel.`;
    const h = S.hypotheses.find((x) => x.id === chosen) ?? agent;
    $("who").replaceChildren(...S.hypotheses.map((x) => { const b = el("button", x.short ?? x.title.replace(/ \(.*/, "")); b.type = "button"; b.setAttribute("aria-pressed", String(x === h)); b.onclick = () => { chosen = x.id; render(); [...$("who").children][S.hypotheses.indexOf(x)].focus(); }; return b; }));
    $("decisions").replaceChildren(...(h.decisions.length ? h.decisions.slice(0, 12).map((d) => { const li = el("li"), t = el("time", when(d.slot)), gone = lapsed(h, d, c.lastTick); t.dateTime = new Date(d.slot).toISOString(); li.append(t, el("b", (d.asset ? d.asset + " " : "") + (gone ? "Non exécuté" : say(d.target)), gone || d.target === null ? "nd" : ""), el("span", d.score === null ? "" : "score " + signed(d.score), "num"), el("span", (gone ? `Cible « ${say(d.target)} » expirée avant exécution, position inchangée. ` : "") + d.why, "why")); return li; }) : [el("li", now < h.startAt ? `Première décision le ${when(h.startAt)}.` : "Aucune décision enregistrée.", "only")]));
    $("rule").textContent = `${pl(h.decisionsCount, "décision")}, ${pl(h.holds, "maintien")}. Un maintien garde la position précédente. ${h.rule ? h.rule.replaceAll(">=", "≥").replaceAll("<=", "≤") : ""}`;
    const m = S.sentiment, mood = (x) => (x > 0.3 ? "haussier" : x < -0.3 ? "baissier" : "partagé"), scored = agent.decisions.find((d) => d.score !== null);
    $("sentiment").replaceChildren(kpi("Lecture de l'agent", scored ? `${signed(scored.score)}, ${mood(scored.score)}` : "ND"), kpi("Lexique fixe", m?.lexicon == null ? "ND" : `${signed(m.lexicon)}, ${mood(m.lexicon)}`), kpi("Dépêches lues", m ? num(m.items) : "ND"), kpi("Peur et avidité", m?.fearGreed == null ? "ND" : `${num(m.fearGreed)} sur 100`));
    const list = (L) => { const u = el("ul", undefined, "src"); u.append(...L.map((x) => { const s = sourceState(x, now), li = el("li"); li.append(el("span", x.label), el("span", s === "manquant" ? "absent" : s, s === "flux lu" ? "" : "warn"), el("small", [fin(x.observedAt) && x.observedAt <= now + 5 * MIN ? "lu " + ago(x.observedAt, now) : null, ...sourceFacts(x, now), x.firstAt ? "première le " + when(x.firstAt) : null, x.note, x.use].filter(Boolean).join(" · "))); return li; })); return u; };
    const R = S.registry?.length ? S.registry : [{ market: "Sources de l'essai en cours", sources: S.sources }], was = new Set([...$("sources").querySelectorAll("details[open]")].map((d) => d.dataset.k));
    $("sources").replaceChildren(...R.map((g, i) => { const d = el("details"), s = el("summary"), ok = g.sources.filter((x) => sourceState(x, now) === "flux lu").length; d.dataset.k = g.market; d.open = was.size ? was.has(g.market) : i === 0 && R.length === 1; s.append(el("b", g.market), el("span", `${ok} sur ${g.sources.length}${g.mode ? ", " + g.mode : ""}`)); d.append(s, list(g.sources)); return d; }));
    if (agent.books) { const t = el("table"), hd = el("tr"), th = el("thead"), tb = el("tbody"); for (const x of ["Agent et témoins", "Net $", "Coûts doublés"]) { const e = el("th", x); e.scope = "col"; hd.append(e); } th.append(hd); for (const b of agent.books) { const tr = el("tr"); tr.append(el("td", b.name), ...[b.net, b.netDoubleCosts].map((v) => el("td", signed(v)))); tb.append(tr); } t.append(th, tb); $("compare").replaceChildren(el("h3", "L'agent face à ses témoins"), t); }
    else $("compare").replaceChildren(el("h3", "L'agent face à ses témoins"), el("p", "Aucun gain affiché avant un premier jour complet de collecte. Les coûts déjà payés sont dans le détail de chaque compte.", "nd"));
    const n = S.house?.net; $("house").textContent = n ? `Algorithmes des ligues sur ${S.asset}, ${ago(S.house.at, now)} : ${pl(n.long, "acheteur")}, ${pl(n.short, "vendeur")}, ${n.flat} sans position.` : "Positions des algorithmes des ligues : manquantes.";
    $("collector").replaceChildren(kpi("Relevés", num(c.ticks)), kpi("Jours complets", `${num(c.validDays)} sur ${num(c.needDays)}`), kpi("Interruptions", num(c.gaps)), kpi("Début", when(c.startAt)));
    $("colNote").textContent = `Un relevé toutes les ${c.everyMin} minutes si le poste de collecte est actif. Une interruption de plus d'une heure retire la journée du calcul.${c.lastGapAt ? ` Dernière reprise le ${when(c.lastGapAt)}.` : ""} Journal scellé, empreinte ${c.head.slice(0, 12)}.`;
  }
  async function load() {
    const get = async (u, ok) => { const r = await fetch(u + "?t=" + Math.floor(Date.now() / MIN), { cache: "no-store" }); if (!r.ok) throw new Error(String(r.status)); const s = await r.json(); if (!ok(s)) throw new Error("format"); return s; };
    const [live, kept, bench] = await Promise.allSettled([get(LIVE, valid), get(COPY, valid), get(BENCH, validBench)]); B = bench.value ?? B; const next = live.value ?? S ?? kept.value;
    if (next) { copy = !live.value; S = next; } else { $("target").textContent = "Collecte indisponible"; $("state").className = "state late"; $("state").textContent = "Aucun chiffre réel n'est affiché."; }
    render();
  }
  load().then(follow); window.addEventListener("hashchange", follow); tab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "decisions"); setInterval(load, 5 * MIN);
}
