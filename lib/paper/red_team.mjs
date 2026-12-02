// Project Dionysos · Saboteur adversarial (Red-Team), 100 % déterministe : aucun appel LLM, coût API nul.
// Juste avant l'exécution, chaque ouverture validée par le vote subit 5 attaques contre sa thèse :
//   1. ENTROPIQUE      marche aléatoire (0,45 ≤ H ≤ 0,55) ET température COLD / FROZEN : on parie sur du pile ou face
//                      dans un marché qui ne produit pas d'information (thermodynamics.mjs).
//   2. PIÈGE           le trade entre du côté du troupeau piégé : trap_score ≤ −0,4 pour un LONG, ≥ +0,4 pour un SHORT
//                      (predator_prey.mjs).
//   3. LONGSHOT / ILLIQUIDITÉ  Polymarket : issue achetée sous 0,12 ou au-dessus de 0,88 (biais longshot, gain plafonné),
//                      ou liquidité connue sous 1 000 $, ou carnet connu sans vendeur.
//   4. RETARD          mouvement déjà épuisé : range_pos_7d ≥ 0,9 pour un LONG (≤ 0,1 pour un SHORT) ET funding saturé
//                      dans le sens du trade (|funding| ≥ 30 %/an payé par ce côté).
//   5. CORRÉLATION FANTÔME  le portefeuille porte déjà au moins 2 positions du même sens sur des actifs fortement chargés
//                      sur le même facteur spectral (charge du facteur 1 ≥ 0,3, spectral_regime.mjs) : même pari, autre ticker.
//   6. HYPNOSIS_LOCK   (Project Orpheus) le discours sur X autour de l'actif s'est effondré sur quelques mots répétés
//                      (CROWD_HYPNOSIS, orpheus.measureCrowdHypnosis) et le trade va dans le sens de ce discours (biais ≥ 0,2) :
//                      on rejoindrait une foule hypnotisée au moment où elle est la plus pleine. Attaque critique.
// Verdict : 2 attaques ou plus sans contre-signal cross-venue → VETO (journalisé dans `refused` avec chaque faille).
//           Une seule attaque CRITIQUE (piège, longshot, corrélation fantôme), ou 2+ avec contre-signal → taille ÷ 2.
//           Contre-signal : candidat cross-venue, ou xv_bias (cross_venue.mjs) d'au moins 0,3 dans le sens du trade.
export const RED_CFG = Object.freeze({ hNoise: [0.45, 0.55], trap: 0.4, band: [0.12, 0.88], minLiq: 1000, rangeHi: 0.9, rangeLo: 0.1, fundSat: 0.3, factorLoad: 0.3, sameFactor: 2, xvCounter: 0.3, hypnosisBias: 0.2 });
const CRITICAL = new Set(["trap", "longshot", "phantom", "hypnosis"]);

const dirOf = (c) => (c.venue === "pm" ? 1 : c.side === "long" ? 1 : -1);

// ctx : { thermo: { clé → état }, eco: { coin → piège }, spectral, portfolio, keyOf(coin) → clé de série }
export function attacks(c, ctx = {}, cfg = RED_CFG) {
  const hits = [], m = c.metrics || {}, key = c.coin ? (ctx.keyOf ? ctx.keyOf(c.coin) : c.coin) : null;
  const th = key ? ctx.thermo?.[key] : null, eco = c.coin ? ctx.eco?.[c.coin] : null, dir = dirOf(c);
  if (c.venue === "hl" && th && th.hurst != null && th.hurst >= cfg.hNoise[0] && th.hurst <= cfg.hNoise[1] && (th.temperature === "COLD" || th.temperature === "FROZEN"))
    hits.push({ id: "entropy", label: "attaque entropique", detail: `marche aléatoire H = ${th.hurst}, température ${th.temperature}` });
  if (c.venue === "hl" && eco && eco.trap_score != null && (dir > 0 ? eco.trap_score <= -cfg.trap : eco.trap_score >= cfg.trap))
    hits.push({ id: "trap", label: "piège à liquidité", detail: `trap_score ${eco.trap_score} contre un ${c.side?.toUpperCase()} (troupeau ${eco.crowd})` });
  if (c.venue === "pm") {
    const px = m.price ?? m.implied_prob;
    if (px != null && (px < cfg.band[0] || px > cfg.band[1])) hits.push({ id: "longshot", label: "biais longshot", detail: `issue achetée à ${px}` });
    else if (m.liquidity_usd != null && m.liquidity_usd < cfg.minLiq) hits.push({ id: "longshot", label: "illiquidité Polymarket", detail: `liquidité ${m.liquidity_usd} $` });
    else if (ctx.pmBooks?.[c.token] && !ctx.pmBooks[c.token].asks?.length) hits.push({ id: "longshot", label: "carnet Polymarket vide", detail: "aucun vendeur" });
  }
  if (c.venue === "hl" && m.range_pos_7d != null) {
    const ext = dir > 0 ? m.range_pos_7d >= cfg.rangeHi : m.range_pos_7d <= cfg.rangeLo;
    const fApr = m.funding_apr ?? (m.funding_h != null ? m.funding_h * 24 * 365 : null);
    const sat = fApr != null && Math.sign(fApr) === dir && Math.abs(fApr) >= cfg.fundSat;
    if (ext && sat) hits.push({ id: "lag", label: "retard d'information", detail: `range_pos_7d ${m.range_pos_7d}, funding ${(fApr * 100).toFixed(0)} %/an déjà payé par ce côté` });
  }
  if (c.venue === "hl" && key && ctx.spectral?.loadings?.[key]?.f1 >= cfg.factorLoad) {
    const same = (ctx.portfolio?.positions || []).filter((q) => q.venue === "hl" && q.coin !== c.coin && (q.side === "long" ? 1 : -1) === dir
      && (ctx.spectral.loadings[ctx.keyOf ? ctx.keyOf(q.coin) : q.coin]?.f1 ?? 0) >= cfg.factorLoad);
    if (same.length >= cfg.sameFactor) hits.push({ id: "phantom", label: "corrélation fantôme", detail: `déjà ${same.length} ${c.side?.toUpperCase()} sur le même facteur (${same.map((q) => q.coin).join(", ")})` });
  }
  if (key && ctx.hypnosis?.[key]?.state === "CROWD_HYPNOSIS") {
    const hy = ctx.hypnosis[key];
    if (hy.bias != null && Math.abs(hy.bias) >= cfg.hypnosisBias && Math.sign(hy.bias) === dir)
      hits.push({ id: "hypnosis", label: "HYPNOSIS_LOCK", detail: `discours X effondré (HHI × ${hy.hhiRatio}, LZW −${Math.round((hy.lzwDrop ?? 0) * 100)} %, « ${(hy.top || []).slice(0, 3).map((x) => x[0]).join(" ")} »), biais ${hy.bias} dans le sens du trade` });
  }
  return hits;
}

const counterSignal = (c, cfg) => c.type === "xvenue" || (c.metrics?.xv_bias != null && Math.sign(c.metrics.xv_bias) === dirOf(c) && Math.abs(c.metrics.xv_bias) >= cfg.xvCounter);

// → { decisions (gardées, éventuellement sizeMult 0,5), vetoed, halved, report: [{ id, hits, verdict }] }
export function redTeam(decisions, dossier, ctx = {}, cfg = RED_CFG) {
  const out = [], vetoed = [], halved = [], report = [];
  for (const d of decisions) {
    const c = d.action === "OPEN" ? dossier.candidates.find((x) => x.id === d.id) : null;
    if (!c || c.type === "pair") { out.push(d); continue; }
    const hits = attacks(c, ctx, cfg), crit = hits.filter((h) => CRITICAL.has(h.id)), counter = counterSignal(c, cfg);
    const why = hits.map((h) => `${h.label} (${h.detail})`).join(" ; ");
    let verdict = "pass";
    if (hits.length >= 2 && !counter) { verdict = "veto"; vetoed.push({ id: d.id, reason: `Red-Team : ${hits.length} failles — ${why}`, hits: hits.map((h) => h.id) }); }
    else if (crit.length >= 1 || hits.length >= 2) { verdict = "halve"; halved.push({ id: d.id, reason: `Red-Team : taille ÷ 2 — ${why}${counter ? " (contre-signal cross-venue)" : ""}` }); out.push({ ...d, sizeMult: 0.5, redTeam: why }); }
    else out.push(hits.length ? { ...d, redTeam: why } : d);
    report.push({ id: d.id, via: d.via ?? null, conviction: d.conviction ?? null, hits: hits.map((h) => h.id), counter, verdict });
  }
  return { decisions: out, vetoed, halved, report };
}

// Journal cumulé (ecology_state.json → redTeam) : compteurs et 60 dernières entrées
export function logRedTeam(prev, rt, now = Date.now()) {
  const st = { total: prev?.total ?? 0, vetoes: prev?.vetoes ?? 0, halved: prev?.halved ?? 0, log: [...(prev?.log || [])] };
  for (const r of rt?.report || []) {
    st.total++; if (r.verdict === "veto") st.vetoes++; if (r.verdict === "halve") st.halved++;
    if (r.verdict !== "pass" || r.hits.length) st.log.push({ at: new Date(now).toISOString(), ...r });
  }
  st.log = st.log.slice(-60);
  return st;
}
