// Page « Trading agentique » : lit le résumé public du collecteur réel. Lecture seule ; aucune donnée fictive n'entre ici.
export const LIVE = "https://raw.githubusercontent.com/eclin-hub/0xHarpoon/agentic-public/agentic-status.json", COPY = "./agentic-status.json", MIN = 60e3;
export const LATE = 45 * MIN;   // relevé attendu toutes les 15 min, résumé publié au moins une fois par heure
export const valid = (s) => s?.schema === 1 && s.kind === "prospective-paper" && Number.isFinite(s.generatedAt) && Number.isFinite(s.collector?.lastTick) && Array.isArray(s.sources) && Array.isArray(s.hypotheses);
const nf = (d) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
export const num = (x, d = 0) => (Number.isFinite(x) ? nf(d).format(x) : "—"), usd = (x) => (Number.isFinite(x) ? `${x > 0 ? "+" : ""}${nf(2).format(x)} $` : "—");
export function ago(t, now) { if (!Number.isFinite(t)) return "jamais reçu"; const m = Math.max(0, Math.round((now - t) / MIN)); return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 2880 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} jours`; }
export const say = (t) => (t === null || t === undefined ? "Maintien" : t > 0 ? `Acheteur, ${num(t * 100)} % du capital` : t < 0 ? `Vendeur, ${num(-t * 100)} % du capital` : "Hors marché");
const when = (t) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
// Position visée : dernière décision réelle ; un maintien garde la précédente, et sans aucune décision le compte est hors marché.
export function stance(h) { const last = h.decisions[0], set = h.decisions.find((d) => d.target !== null); return { target: set ? set.target : 0, hold: !!last && last.target === null, last, set }; }
export const freshness = (s, now) => { const age = now - s.collector.lastTick; return { late: age > LATE + 15 * MIN || age < -5 * MIN, age }; };
export const sourceState = (x, now, maxH = { macro: 8, fed: 3, market: 2, news: 6, house: 3 }) => (x.status !== "ok" ? x.status : now - x.observedAt > (maxH[x.id] ?? 6) * 3600e3 ? "ancien" : "reçu");

if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id), el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const kpi = (label, value) => { const d = el("div"); d.append(el("small", label), el("b", value)); return d; };
  let S = null, chosen = null, copy = false;
  function render() {
    const now = Date.now(), f = freshness(S, now), agent = S.hypotheses.find((h) => h.role === "agent"), a = stance(agent), started = now >= agent.startAt, c = S.collector;
    $("state").className = "state" + (f.late ? " late" : "");
    $("state").textContent = `${f.late ? "Collecte en retard : dernier relevé " : "Collecte active : dernier relevé "}${ago(c.lastTick, now)}.${copy ? " Copie jointe au site, le résumé en direct n'a pas répondu." : ""}`;
    $("target").textContent = a.set ? say(a.target) : "Hors marché";
    $("why").textContent = !a.last ? (started ? "L'agent n'a pas encore décidé." : `Première décision de l'agent prévue le ${when(agent.startAt)}.`) : a.hold ? `Dernier créneau en maintien : ${a.last.why}.` : a.last.why;
    $("facts").replaceChildren(...[["Prix de BTC au relevé", S.price ? num(S.price.usd) + " $" : "manquant"], ["Position tenue", agent.position === null ? "inconnue" : num(agent.position * 100) + " % du capital"], ["Frais et écarts payés", num(agent.costs.fees + agent.costs.slippage, 2) + " $"], ["Financement payé", num(agent.costs.funding, 2) + " $"], ["Prochaine décision (heure locale)", when(Math.max(S.nextSlot, agent.startAt))]].flatMap(([k, v]) => [el("dt", k), el("dd", v)]));
    const h = S.hypotheses.find((x) => x.id === chosen) ?? agent;
    $("who").replaceChildren(...S.hypotheses.map((x) => { const b = el("button", x.title); b.type = "button"; b.setAttribute("aria-pressed", String(x === h)); b.onclick = () => { chosen = x.id; render(); }; return b; }));
    $("decisions").replaceChildren(...(h.decisions.length ? h.decisions.slice(0, 12).map((d) => { const li = el("li"), t = el("time", when(d.slot)); t.dateTime = new Date(d.slot).toISOString(); li.append(t, el("b", say(d.target)), el("span", d.score === null ? "—" : "score " + num(d.score, 2), "num"), el("span", d.why, "why muted")); return li; }) : [el("li", now < h.startAt ? `Première décision prévue le ${when(h.startAt)}.` : "Aucune décision enregistrée.", "only muted")]));
    $("rule").textContent = `${h.decisionsCount} décision${h.decisionsCount > 1 ? "s" : ""}, ${h.holds} maintien${h.holds > 1 ? "s" : ""}. Un maintien garde la position précédente. ${h.rule ? "Règle : " + h.rule.replaceAll(">=", "≥").replaceAll("<=", "≤") : ""}`;
    const m = S.sentiment, tone = (x) => (x > 0.3 ? "haussier" : x < -0.3 ? "baissier" : "partagé"), scored = agent.decisions.find((d) => d.score !== null);
    $("sentiment").replaceChildren(kpi("Lecture de l'agent", scored ? `${num(scored.score, 2)}, ${tone(scored.score)}` : "en attente"), kpi("Lexique fixe", m?.lexicon == null ? "en attente" : `${num(m.lexicon, 2)}, ${tone(m.lexicon)}`), kpi("Dépêches lues", m ? num(m.items) : "en attente"), kpi("Indice peur et avidité", m?.fearGreed == null ? "en attente" : `${num(m.fearGreed)} sur 100`));
    $("sources").replaceChildren(...S.sources.map((x) => { const st = sourceState(x, now), li = el("li"); li.append(el("span", x.label), el("span", st, "tag" + (st === "reçu" ? "" : " warn")), el("small", [x.observedAt ? ago(x.observedAt, now) : null, x.note, x.use].filter(Boolean).join(" · "))); return li; }));
    $("cmpNote").textContent = agent.books ? `Résultat provisoire sur ${c.validDays} jour${c.validDays > 1 ? "s" : ""} complet${c.validDays > 1 ? "s" : ""} : trop court pour conclure. Mêmes heures, même capital, mêmes prix.` : "Les gains et pertes s'afficheront après un premier jour complet de collecte. Quelques heures ne seraient pas une performance.";
    if (agent.books) { const t = el("table"), hd = el("tr"), th = el("thead"), tb = el("tbody"); for (const x of ["Stratégie", "Net", "Coûts doublés"]) { const e = el("th", x); e.scope = "col"; hd.append(e); } th.append(hd);
      for (const b of agent.books) { const tr = el("tr", undefined, b === agent.books[0] ? "me" : ""); tr.append(el("td", b.name), ...[b.net, b.netDoubleCosts].map((v) => el("td", usd(v), v > 0 ? "up" : v < 0 ? "down" : ""))); tb.append(tr); } t.append(th, tb); $("compare").replaceChildren(t); }
    else $("compare").replaceChildren(el("p", "Témoins prévus : liquidités, toujours acheteur, acheteur aux mêmes heures, signal inversé, tendance 24 h, lexique sans agent.", "empty"));
    const n = S.house?.net; $("house").textContent = n ? `Algorithmes des ligues sur BTC, ${ago(S.house.at, now)} : ${n.long} acheteur${n.long > 1 ? "s" : ""}, ${n.short} vendeur${n.short > 1 ? "s" : ""}, ${n.flat} sans position. Leurs gains ont d'autres dates de départ : ils restent dans la page Ligues.` : "Positions des algorithmes des ligues : manquantes.";
    $("collector").replaceChildren(kpi("Relevés", num(c.ticks)), kpi("Jours complets", `${num(c.validDays)} sur ${num(c.needDays)}`), kpi("Interruptions", num(c.gaps)), kpi("Début", when(c.startAt)));
    $("colNote").textContent = `Un relevé toutes les ${c.everyMin} minutes quand le poste de collecte est actif. Une interruption de plus d'une heure retire la journée du calcul.${c.lastGapAt ? ` Dernière interruption terminée le ${when(c.lastGapAt)}.` : ""} Journal scellé, empreinte ${c.head.slice(0, 12)}.`;
  }
  async function load() {
    const get = async (u) => { const r = await fetch(u + "?t=" + Math.floor(Date.now() / MIN), { cache: "no-store" }); if (!r.ok) throw new Error(String(r.status)); const s = await r.json(); if (!valid(s)) throw new Error("format"); return s; };
    const [live, kept] = await Promise.allSettled([get(LIVE), get(COPY)]), next = live.value ?? S ?? kept.value;
    if (!next) { $("state").className = "state late"; $("state").textContent = "Résumé de la collecte indisponible. Aucun chiffre n'est affiché."; return; }
    copy = !live.value; S = next; render();
  }
  load(); setInterval(load, 5 * MIN);
}
