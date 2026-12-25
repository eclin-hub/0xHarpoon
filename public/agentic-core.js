// Laboratoire des agents : calculs seulement, sans page ni réseau. Lu par agentic-live.js et par l'accueil.
export const LIVE = "https://raw.githubusercontent.com/eclin-hub/0xHarpoon/agentic-public/agentic-status.json", COPY = "./agentic-status.json", BENCH = "./agentic-bench.json", MIN = 60e3, DAY = 864e5;
export const LATE = 45 * MIN;   // relevé attendu toutes les 15 min, résumé publié à chaque relève
export const valid = (s) => s?.schema === 1 && s.kind === "prospective-paper" && Number.isFinite(s.generatedAt) && Number.isFinite(s.collector?.lastTick) && Array.isArray(s.sources) && Array.isArray(s.hypotheses);
export const validBench = (b) => b?.schema === 1 && Array.isArray(b.groups) && b.groups.every((g) => ["rejeu", "fictif"].includes(g.kind) && Array.isArray(g.rows));
const nf = (d) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }), fin = Number.isFinite;
export const num = (x, d = 0) => (fin(x) ? nf(d).format(x).replace("-", "−") : "ND"), signed = (x, d = 2) => (fin(x) ? (x > 0 ? "+" : "") + nf(d).format(x).replace("-", "−") : "ND");
export function ago(t, now) { if (!fin(t)) return "jamais reçu"; const m = Math.max(0, Math.round((now - t) / MIN)); return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 2880 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} jours`; }
export const say = (t) => (t === null || t === undefined ? "Maintien" : t > 0 ? `Acheteur ${num(t * 100)} %` : t < 0 ? `Vendeur ${num(-t * 100)} %` : "Hors marché");
export const when = (t) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }), day = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "UTC" });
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
    return { name: h.short ?? h.title.replace(/ \(.*/, ""), net, excess: ex, passive: p ? net - (p.net / s.capital) * 100 : null, factors: h.influence?.factors ?? [], changed: h.influence?.changedPct ?? null, formal: h.verdict ?? "référence", ...verdict({ excess: ex, days, decisions: h.decisionsCount }) }; });
}
export const benchRows = (g) => g.rows.map((r) => ({ ...r, ...(g.kind === "fictif" ? { word: "Fictif", cls: "nd" } : verdict({ excess: r.excess, days: r.days ?? g.days, decisions: r.decisions })) }));

/* ---------- lecture commune : où en est chaque essai ---------- */
// Trois états. Le verdict écrit par le protocole enregistré passe toujours avant la lecture du tableau.
// Aucun de ses verdicts ne vaut « exploitable » : « à répliquer » veut dire réussi une fois, à refaire.
export const PROOF = { ok: "Exploitable", open: "Non prouvé", out: "Rejeté", demo: "Fictif" };
const FORMAL = { insuffisant: ["open", "échantillon trop court"], "non prouvée": ["open", "protocole terminé, aucun avantage établi"], "abandonnée": ["out", "abandonné par le protocole enregistré"], "référence": ["open", "référence des autres bras"] };
export function proof(r) {
  if (r.word === "Fictif") return { key: "demo", why: "données inventées, aucune conclusion" };
  const f = FORMAL[r.formal] ?? (/^à répliquer/.test(r.formal ?? "") ? ["open", "réussi une fois, à répliquer"] : null);
  if (f) return { key: f[0], why: f[1] };
  if (r.word === "Derrière") return { key: "out", why: "derrière le taux sans risque, après coûts" };
  if (r.word === "Devant") return { key: "open", why: "devant le taux sans risque, sans test statistique" };
  return { key: "open", why: r.word === "Égal" ? "égal au taux sans risque" : "échantillon trop court" };
}
export const tally = (rows) => rows.reduce((n, r) => { const k = proof(r).key; if (k !== "demo") n[k]++; return n; }, { ok: 0, open: 0, out: 0 });
// Créneaux publiés pour tous les comptes, et ceux où tous ont décidé (un maintien faute de données ne compte pas).
// complete : faux si le résumé public ne porte plus toute l'histoire d'un compte ; le compte vaut alors pour la fenêtre publiée.
export function common(hyps) {
  const sets = hyps.map((h) => new Map(h.decisions.map((d) => [d.slot, d.target]))), slots = sets.length ? [...sets[0].keys()].filter((t) => sets.every((m) => m.has(t))).sort((a, b) => a - b) : [];
  return { asked: slots.length, decided: slots.filter((t) => sets.every((m) => m.get(t) !== null)).length, from: slots[0] ?? null, to: slots.at(-1) ?? null, complete: hyps.every((h) => h.decisions.length >= h.decisionsCount + h.holds) };
}
export function positionNow(s, now = Date.now()) {
  const a = s.hypotheses.find((h) => h.role === "agent"); if (!a) return null;
  return { text: (a.position === null || a.position === undefined ? "position inconnue" : say(Math.round(a.position * 20) / 20).toLowerCase()) + ` sur ${a.asset ?? s.asset}`, late: freshness(s, now).late };
}
