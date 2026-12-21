// Carte de risque de modèle : hypothèse → cohorte → coûts → décision. Module pur (aucun réseau, aucune clé, aucun ordre).
// Méthode : docs/MODEL_RISK_CARD.md. Ne modifie ni le verdict existant (lib/paper/verdict.mjs) ni l'application.
//
// Carte DESCRIPTIVE par défaut : PF brut et PF net et coûts sur une cohorte figée avant de regarder les coûts, avertissements,
// et jamais de promotion. Sur un historique non contrôlé, aucun intervalle n'est présenté comme une preuve et aucune projection
// de « trades restants » n'est affichée. La séquence de confiance existante n'est disponible qu'en diagnostic explicite
// (option diagnosticSequence), sans garantie nominative, et n'influence pas la décision.
//
// La carte s'abstient (NON_CONCLUANT) au lieu d'écarter ou de dédupliquer en silence quand une ligne de la cohorte est douteuse :
// identifiant absent ou en double, signature économique dupliquée, clôture illisible, contradictoire ou à fuseau implicite,
// PnL non fini, coût absent, négatif, non fini ou de provenance inconnue.
import { createHash } from "node:crypto";
import { pocketVerdict, tradeCost, VERDICT_CFG } from "./paper/verdict.mjs";
import { profitFactor } from "./barrier_edge.mjs";

export const CARD_DEFAULTS = Object.freeze({ capital: 10_000, minNetPF: 1, minTrades: VERDICT_CFG.minTrades });
export const DECISIONS = Object.freeze({ NON_CONCLUANT: "NON_CONCLUANT", DESCRIPTIF: "DESCRIPTIF_SANS_PROMOTION" });
export const WARNINGS = Object.freeze([
  "Carte descriptive : PF et coûts décrivent la cohorte fournie. Ce n'est ni une performance live, ni un signal d'exécution, ni une preuve hors échantillon ; aucune promotion.",
  "Historique non contrôlé : la cohorte n'a pas été collectée sous un protocole pré-enregistré ; aucun intervalle ni seuil calculé dessus ne vaut certification.",
  "Cohorte répétée : rejouer la carte sur une cohorte déjà regardée, ou essayer plusieurs filtres et garder le meilleur, fabrique des résultats flatteurs.",
  "Dépendance : plusieurs trades à la même clôture ou sur une exposition commune ne sont pas autant d'observations indépendantes.",
  "Faux positifs : un PF net au-dessus du seuil peut apparaître par chance, d'autant plus que les hypothèses essayées sont nombreuses.",
]);

const num0 = (x) => typeof x === "number" && Number.isFinite(x);
const r4 = (x) => (num0(x) ? Math.round(x * 1e4) / 1e4 : null);
const present = (v) => v !== undefined && v !== null;
const idOk = (id) => (typeof id === "string" && id.trim() !== "") || (num0(id) && Number.isInteger(id));
const iso = (ms) => new Date(ms).toISOString();

// Instant normalisé en ms. Acceptés : nombre fini (ms), date civile « AAAA-MM-JJ » (minuit UTC), date-heure ISO avec fuseau
// explicite (Z ou ±hh:mm). Refusés : date-heure sans fuseau (fuseau implicite), tout autre format.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/, ISO_ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const ISO_NAIVE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
export function normTime(v) {
  if (!present(v)) return { absent: true };
  if (num0(v)) return Number.isInteger(v) && Math.abs(v) <= 8.64e15 ? { ms: v } : { error: "invalid UTC millisecond timestamp" };
  if (typeof v === "string") {
    const s = v.trim();
    if (ISO_DATE.test(s) || ISO_ZONED.test(s)) {
      const ms = Date.parse(s), day = s.slice(0, 10), dayMs = Date.parse(day);
      if (Number.isFinite(ms) && Number.isFinite(dayMs) && iso(dayMs).slice(0, 10) === day && s.slice(11, 13) !== "24") return { ms };
      return { error: "invalid calendar date or time" };
    }
    if (ISO_NAIVE.test(s)) return { error: `fuseau implicite (${JSON.stringify(v)}) : préciser Z ou ±hh:mm` };
  }
  return { error: `date illisible (${JSON.stringify(v)})` };
}
// Clôture d'une ligne : tClose et closedAt normalisés ; s'ils sont tous deux présents, ils doivent désigner le même instant.
export function closeOf(t) {
  const a = normTime(t?.tClose), b = normTime(t?.closedAt);
  if (a.error) return { error: `tClose : ${a.error}` };
  if (b.error) return { error: `closedAt : ${b.error}` };
  if (a.absent && b.absent) return { absent: true };
  if (!a.absent && !b.absent && a.ms !== b.ms) return { error: `clôtures contradictoires (tClose ${iso(a.ms)} ≠ closedAt ${iso(b.ms)})` };
  return { ms: a.absent ? b.ms : a.ms };
}

export function normalizeFilter(f) { return present(f) ? f : {}; }

export function validateHypothesis(h) {
  const errors = [];
  if (!h || typeof h !== "object" || Array.isArray(h)) return ["hypothèse absente"];
  if (typeof h.id !== "string" || !h.id.trim()) errors.push("id manquant");
  if (typeof h.statement !== "string" || !h.statement.trim()) errors.push("énoncé manquant");
  const f = normalizeFilter(h.filter);
  if (typeof f !== "object" || Array.isArray(f)) return [...errors, "filter doit être un objet (ou null)"];
  const from = normTime(f.from), to = normTime(f.to);
  if (from.error) errors.push(`filter.from : ${from.error}`);
  if (to.error) errors.push(`filter.to : ${to.error}`);
  if (num0(from.ms) && num0(to.ms) && !(from.ms < to.ms)) errors.push("fenêtre vide (from ≥ to)");
  if (present(f.side) && !["long", "short"].includes(f.side)) errors.push("filter.side doit valoir long ou short");
  if (present(f.symbols) && !(Array.isArray(f.symbols) && f.symbols.length && f.symbols.every((s) => typeof s === "string" && s))) errors.push("filter.symbols doit être une liste non vide de chaînes");
  if (present(h.capital) && !(num0(h.capital) && h.capital > 0)) errors.push("capital doit être un nombre fini > 0");
  if (present(h.minNetPF) && !(num0(h.minNetPF) && h.minNetPF > 0)) errors.push("minNetPF doit être un nombre fini > 0");
  if (present(h.minTrades) && !(Number.isInteger(h.minTrades) && h.minTrades >= 1)) errors.push("minTrades doit être un entier ≥ 1");
  return errors;
}

// Signature économique : actif, sens, clôture normalisée, prix d'entrée et de sortie, quantité, PnL. Deux lignes de même
// signature décrivent vraisemblablement le même trade : la carte s'abstient, elle ne déduplique pas.
const signatureOf = (t, tc) => JSON.stringify([t.T ?? null, t.side ?? "long", tc, t.entry ?? null, t.exit ?? null, t.qty ?? null, t.pnl]);

// Étape 2 : la cohorte ne dépend que du filtre de l'hypothèse, jamais de la présence des coûts.
// Ligne « close » : elle porte une clôture (tClose / closedAt) ou un PnL. Ligne ouverte : ni l'un ni l'autre.
export function buildCohort(trades, filterIn) {
  const filter = normalizeFilter(filterIn);
  const from = normTime(filter.from).ms ?? null, to = normTime(filter.to).ms ?? null, syms = filter.symbols ? new Set(filter.symbols) : null;
  const excluded = { nonClos: 0, horsFenetre: 0, autreActif: 0, autreSens: 0 }, rows = [], malformed = [];
  (Array.isArray(trades) ? trades : []).forEach((t, i) => {
    if (!t || typeof t !== "object" || Array.isArray(t)) return void malformed.push({ ref: `ligne ${i}`, why: "ligne non objet" });
    if (!present(t.tClose) && !present(t.closedAt) && !present(t.pnl)) return void excluded.nonClos++;
    if (syms && !syms.has(t.T)) return void excluded.autreActif++;
    if (filter.side && (t.side ?? "long") !== filter.side) return void excluded.autreSens++;
    const ref = idOk(t.id) ? String(t.id) : `ligne ${i}`, c = closeOf(t);
    if (c.error) return void malformed.push({ ref, why: c.error });
    if (c.absent) return void malformed.push({ ref, why: "clôture absente" });
    if ((from != null && c.ms < from) || (to != null && c.ms >= to)) return void excluded.horsFenetre++;
    if (!num0(t.pnl)) return void malformed.push({ ref, why: `PnL non fini ou malformé (${JSON.stringify(t.pnl ?? null)})` });
    rows.push({ id: idOk(t.id) ? String(t.id) : null, ref, t, tc: c.ms, i });
  });
  rows.sort((a, b) => a.tc - b.tc || a.i - b.i);
  const groups = (key) => {
    const m = new Map();
    for (const r of rows) {
      const k = key(r);
      if (k == null) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r.ref);
    }
    return [...m.entries()].filter(([, refs]) => refs.length > 1);
  };
  const missingIds = rows.filter((r) => r.id == null).map((r) => r.ref);
  const duplicates = groups((r) => r.id).map(([id]) => id);
  const duplicateSignatures = groups((r) => signatureOf(r.t, r.tc)).map(([, refs]) => refs);          // groupes de refs
  const sharedCloses = groups((r) => r.tc).map(([tc, refs]) => ({ at: iso(tc), refs }));
  const ids = rows.map((r) => r.id);
  const fingerprint = missingIds.length ? null : createHash("sha256").update([...ids].sort().join("\n")).digest("hex").slice(0, 16);
  return { n: rows.length, distinctCloses: new Set(rows.map((r) => r.tc)).size, ids, fingerprint, excluded, malformed, missingIds, duplicates, duplicateSignatures, sharedCloses, rows };
}

// Coût d'une ligne : { fees, exec, src } ou { problem: "manquant" | "invalide", why }.
// Journalisé : fees et exec tous deux présents, nombres finis ≥ 0. Reconstitué depuis le simulateur : seulement pour un
// perp Hyperliquid déclaré (venue "hl") sans aucun coût journalisé. Toute autre ligne sans coût : provenance inconnue.
export function lineCost(t) {
  if (present(t?.fees) || present(t?.exec)) {
    if (!present(t.fees) || !present(t.exec)) return { problem: "manquant", why: "coût journalisé partiel (fees ou exec absent)" };
    if (!num0(t.fees) || !num0(t.exec)) return { problem: "invalide", why: "coût non fini ou malformé" };
    if (t.fees < 0 || t.exec < 0) return { problem: "invalide", why: "coût négatif" };
    return { fees: t.fees, exec: t.exec, src: "journal" };
  }
  if (t?.venue !== "hl") return { problem: "manquant", why: "provenance inconnue (ni coût journalisé, ni perp venue « hl »)" };
  const c = tradeCost(t);
  if (!c || !num0(c.fees) || !num0(c.exec) || c.fees < 0 || c.exec < 0) return { problem: "manquant", why: "perp « hl » sans prix ni quantité exploitables pour reconstituer le coût" };
  return { fees: c.fees, exec: c.exec, src: "estimé (simulateur hl)" };
}

// Étape 3 : coûts par ligne de la cohorte.
export function attachCosts(cohort, cost = lineCost) {
  const legs = cohort.rows.map(({ ref, t }) => {
    const c = cost(t), ok = !c?.problem && num0(c?.fees) && num0(c?.exec);
    return { ref, net: t.pnl, fees: ok ? c.fees : null, exec: ok ? c.exec : null, gross: ok ? t.pnl + c.fees + c.exec : null, src: ok ? c.src : null,
      problem: ok ? null : c?.problem ?? "manquant", why: ok ? null : c?.why ?? "coût absent" };
  });
  const missing = legs.filter((l) => l.problem === "manquant").map((l) => ({ ref: l.ref, why: l.why }));
  const invalid = legs.filter((l) => l.problem === "invalide").map((l) => ({ ref: l.ref, why: l.why }));
  const bySrc = legs.reduce((a, l) => (l.src ? ((a[l.src] = (a[l.src] || 0) + 1), a) : a), {});
  return { legs, missing, invalid, coverage: legs.length ? legs.filter((l) => !l.problem).length / legs.length : 0, bySrc };
}

// PF brut et PF net sur la même liste de lignes, ou null si une seule n'est pas chiffrée. PF = ∞ (aucune perte) ou
// null (ni gain ni perte) sont renvoyés tels quels : la carte les déclare non estimables.
export function cohortProfitFactors(legs) {
  if (!legs.length || legs.some((l) => l.gross == null)) return null;
  const sum = (k) => legs.reduce((a, l) => a + l[k], 0), absGross = legs.reduce((a, l) => a + Math.abs(l.gross), 0);
  const grossUsd = sum("gross");
  return { n: legs.length, refs: legs.map((l) => l.ref), pfGross: profitFactor(legs.map((l) => l.gross)), pfNet: profitFactor(legs.map((l) => l.net)),
    grossUsd, netUsd: sum("net"), feesUsd: sum("fees"), execUsd: sum("exec"), flat: Math.abs(grossUsd) <= 1e-9 * Math.max(1, absGross) };
}

export const pfNote = (pf) => (num0(pf) ? null : pf === Infinity ? "non estimable : aucune perte" : "non estimable : ni gain ni perte");
const list = (xs, k = 5) => `${xs.slice(0, k).map((x) => (typeof x === "string" ? x : Array.isArray(x) ? `{${x.slice(0, 3).join(", ")}${x.length > 3 ? `, … (${x.length})` : ""}}` : `${x.ref} — ${x.why}`)).join(" ; ")}${xs.length > k ? " ; …" : ""}`;

// Abstention : toute anomalie de données rend la carte NON_CONCLUANT. Sinon DESCRIPTIF_SANS_PROMOTION, avec un constat.
export function decide({ cohort, costs, pf, minNetPF, minTrades }) {
  const NC = DECISIONS.NON_CONCLUANT, abstain = (reason) => ({ decision: NC, observation: null, reason });
  if (cohort.malformed.length) return abstain(`${cohort.malformed.length} ligne(s) close(s) malformée(s) : ${list(cohort.malformed)}`);
  if (!cohort.n) return abstain("cohorte vide : aucun trade clos ne passe le filtre");
  if (cohort.missingIds.length) return abstain(`identifiant manquant pour ${cohort.missingIds.length} ligne(s) de la cohorte (${list(cohort.missingIds)})`);
  if (cohort.duplicates.length) return abstain(`identifiants en double dans la cohorte (${list(cohort.duplicates)}) : aucune métrique`);
  if (cohort.duplicateSignatures.length) {
    const extra = cohort.duplicateSignatures.reduce((a, g) => a + g.length - 1, 0);
    return abstain(`signatures économiques dupliquées : ${cohort.duplicateSignatures.length} groupe(s), ${extra} ligne(s) en surplus (${list(cohort.duplicateSignatures, 3)}) ; aucune déduplication silencieuse, aucune métrique`);
  }
  if (costs.invalid.length) return abstain(`coûts invalides pour ${costs.invalid.length} trade(s) sur ${cohort.n} (${list(costs.invalid)}) : PF brut et PF net non calculés`);
  if (costs.missing.length) return abstain(`coûts manquants pour ${costs.missing.length} trade(s) sur ${cohort.n} (${list(costs.missing)}) : PF brut et PF net non calculés`);
  if (cohort.n < minTrades) return abstain(`échantillon insuffisant : ${cohort.n} / ${minTrades} trades`);
  let observation;
  if (pf.flat) observation = "flat, sans évidence : PnL brut cumulé nul sur la cohorte";
  else if (!num0(pf.pfGross) || !num0(pf.pfNet)) observation = `PF ${!num0(pf.pfGross) ? `brut ${pfNote(pf.pfGross)}` : `net ${pfNote(pf.pfNet)}`}`;
  else if (pf.pfGross < 1) observation = `perd avant coûts sur la cohorte : PF brut ${fmtPF(pf.pfGross)} < 1`;
  else if (pf.pfNet < 1) observation = `gagne avant coûts, perd après : PF brut ${fmtPF(pf.pfGross)}, PF net ${fmtPF(pf.pfNet)} < 1`;
  else if (pf.pfNet < minNetPF) observation = `PF net ${fmtPF(pf.pfNet)} sous le seuil déclaré ${num(minNetPF)}`;
  else observation = `PF net ${fmtPF(pf.pfNet)} ≥ seuil ${num(minNetPF)} sur cette cohorte (description, pas une preuve)`;
  return { decision: DECISIONS.DESCRIPTIF, observation, reason: `${observation} ; aucune promotion` };
}

// Diagnostic séquentiel facultatif : la porte existante, appelée sur la cohorte à clôtures normalisées. Exploratoire : sans
// garantie nominative sur un historique non contrôlé, sans projection de trades restants, sans effet sur la décision.
function sequenceDiagnostic({ cohort, decision, capital, cost }) {
  if (decision !== DECISIONS.DESCRIPTIF) return { skipped: "carte non concluante : diagnostic non calculé" };
  if (cohort.sharedCloses.length) return { skipped: `${cohort.n - cohort.distinctCloses} ligne(s) partagent une clôture avec une autre : observations non indépendantes, diagnostic non calculé` };
  const covered = (t) => { const c = cost(t); return c?.problem ? null : c; };
  const v = pocketVerdict(cohort.rows.map((r) => { const { closedAt, ...t } = r.t; return { ...t, tClose: r.tc }; }), { capital, covered });
  if (v.n !== cohort.n) throw new Error(`incohérence : diagnostic sur ${v.n} trades, cohorte de ${cohort.n}`);
  return { kind: "séquence de confiance exploratoire", meanNetBp: v.meanNetBp, lowBp: v.csLowBp, highBp: v.csHighBp, alpha: VERDICT_CFG.alpha,
    note: "diagnostic sans garantie nominative sur un historique non contrôlé ; n'influence pas la décision" };
}

export function buildCard(trades, hypothesis, { cost = lineCost, diagnosticSequence = false } = {}) {
  const errors = validateHypothesis(hypothesis);
  if (errors.length) throw new Error(`hypothèse invalide : ${errors.join(" ; ")}`);
  const filter = normalizeFilter(hypothesis.filter);
  const capital = hypothesis.capital ?? CARD_DEFAULTS.capital, minNetPF = hypothesis.minNetPF ?? CARD_DEFAULTS.minNetPF;
  const minTrades = hypothesis.minTrades ?? CARD_DEFAULTS.minTrades;
  const cohort = buildCohort(trades, filter);
  const costs = attachCosts(cohort, cost);
  const clean = !cohort.malformed.length && !cohort.missingIds.length && !cohort.duplicates.length && !cohort.duplicateSignatures.length;
  const pf = clean ? cohortProfitFactors(costs.legs) : null;
  const { decision, observation, reason } = decide({ cohort, costs, pf, minNetPF, minTrades });
  const { rows, ...cohortOut } = cohort;
  return {
    hypothesis: { id: hypothesis.id, statement: hypothesis.statement, filter, capital, minNetPF, minTrades },
    cohort: cohortOut,
    costs: { coverage: r4(costs.coverage), missing: costs.missing, invalid: costs.invalid, bySrc: costs.bySrc },
    metrics: pf ? { n: pf.n, pfGross: r4(pf.pfGross), pfGrossNote: pfNote(pf.pfGross), pfNet: r4(pf.pfNet), pfNetNote: pfNote(pf.pfNet),
      grossUsd: r4(pf.grossUsd), feesUsd: r4(pf.feesUsd), execUsd: r4(pf.execUsd), netUsd: r4(pf.netUsd), flat: pf.flat,
      costShareOfGross: pf.grossUsd > 0 ? r4((pf.feesUsd + pf.execUsd) / pf.grossUsd) : null } : null,
    diagnostic: diagnosticSequence ? sequenceDiagnostic({ cohort, decision, capital, cost }) : null,
    decision, observation, reason, warnings: WARNINGS,
  };
}

function num(x, d = 2) { return num0(x) ? `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(d).replace(".", ",")}` : "—"; }
function fmtPF(x) { return num0(x) ? num(x, 3) : "non estimable"; }
const usd = (x) => (num0(x) ? `${num(x)} $` : "—");

// Rendu Markdown déterministe (aucune date de génération : deux exécutions sur les mêmes entrées donnent le même texte).
export function renderCard(c) {
  const f = c.hypothesis.filter, ex = c.cohort.excluded, m = c.metrics, d = c.diagnostic;
  const pfCell = (v, note) => note ?? fmtPF(v);
  const L = [
    `# Carte de risque de modèle — ${c.hypothesis.id}`, "",
    `**Décision : ${c.decision}** — ${c.reason}`, "",
    "## 1. Hypothèse déclarée", "",
    `> ${c.hypothesis.statement}`, "",
    `- Filtre : actifs ${f.symbols ? f.symbols.join(", ") : "tous"} · sens ${f.side ?? "tous"} · clôture dans [${f.from ?? "−∞"} ; ${f.to ?? "+∞"}[`,
    `- Seuils descriptifs : PF net ≥ ${num(c.hypothesis.minNetPF)} · au moins ${c.hypothesis.minTrades} trades · capital ${c.hypothesis.capital} $`, "",
    "## 2. Cohorte", "",
    `- ${c.cohort.n} trade(s) · ${c.cohort.distinctCloses} clôture(s) distincte(s) · empreinte ${c.cohort.fingerprint ? `\`${c.cohort.fingerprint}\`` : "non calculée (identifiant manquant)"}`,
    `- Exclus avant tout calcul : ${ex.nonClos} non clos · ${ex.horsFenetre} hors fenêtre · ${ex.autreActif} autre actif · ${ex.autreSens} autre sens`,
    ...(c.cohort.malformed.length ? [`- Lignes closes malformées : ${list(c.cohort.malformed, 20)}`] : []),
    ...(c.cohort.missingIds.length ? [`- Identifiants manquants : ${list(c.cohort.missingIds, 20)}`] : []),
    ...(c.cohort.duplicates.length ? [`- Identifiants en double : ${list(c.cohort.duplicates, 20)}`] : []),
    ...(c.cohort.duplicateSignatures.length ? [`- Signatures économiques dupliquées : ${list(c.cohort.duplicateSignatures, 20)}`] : []),
    ...(c.cohort.sharedCloses.length ? [`- Clôtures partagées (observations non indépendantes) : ${c.cohort.sharedCloses.slice(0, 10).map((s) => `${s.at} × ${s.refs.length}`).join(" ; ")}${c.cohort.sharedCloses.length > 10 ? " ; …" : ""}`] : []), "",
    "## 3. Coûts", "",
    `- Couverture : ${num(c.costs.coverage * 100, 1)} % (${Object.entries(c.costs.bySrc).map(([k, n]) => `${n} ${k}`).join(", ") || "aucun"})`,
    ...(c.costs.invalid.length ? [`- Coûts invalides : ${list(c.costs.invalid, 20)}`] : []),
    ...(c.costs.missing.length ? [`- Coûts manquants : ${list(c.costs.missing, 20)}`] : []),
    ...(m ? ["", "| sur la même cohorte | brut | net |", "|---|---:|---:|", `| PF | ${pfCell(m.pfGross, m.pfGrossNote)} | ${pfCell(m.pfNet, m.pfNetNote)} |`, `| PnL | ${usd(m.grossUsd)} | ${usd(m.netUsd)} |`, "",
      `- Frais ${usd(m.feesUsd)} · exécution ${usd(m.execUsd)} · part du brut absorbée par les coûts ${m.costShareOfGross == null ? "—" : num(m.costShareOfGross * 100, 1) + " %"}`]
      : ["- PF brut et PF net : non calculés (cohorte malformée, dupliquée ou incomplètement chiffrée)"]), "",
    "## 4. Décision", "",
    `- **${c.decision}** : ${c.reason}`,
    ...(d ? [d.skipped ? `- Diagnostic séquentiel (exploratoire) : ${d.skipped}` : `- Diagnostic séquentiel (exploratoire, ${d.note}) : net moyen ${num(d.meanNetBp)} pb · intervalle [${num(d.lowBp)} ; ${num(d.highBp)}] pb`] : []), "",
    "### Avertissements", "",
    ...c.warnings.map((w) => `- ${w}`), "",
  ];
  return L.join("\n");
}
