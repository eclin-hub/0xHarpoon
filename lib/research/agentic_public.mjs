// Résumé public du laboratoire : décisions, fraîcheur, positions de papier et témoins. Ni titre de dépêche, ni compte, ni ligne du journal.
import { MIN, H } from "./agentic_lab.mjs";
import { lexicon } from "./agentic_sentiment.mjs";
import { registryStatus } from "./source_registry.mjs";
import { orderFates, rateLedger, reference, usage } from "./order_fate.mjs";
const ARMS = { chiffres: ["Chiffres", "prix"], officiel: ["+ Officiel", "officiel"], reseaux: ["+ Réseaux", "messages"], ensemble: ["Ensemble", "officiel, messages"] };
const last = (ticks, f) => ticks.findLast(f);
export function publicStatus({ log, ticks, spec, h1, h1Schedule, agentSpec, h2, armsSpec, h3, days, veille = null }) {
  const t = ticks.at(-1), pack = log.records.findLast((r) => r.type === "pack"), gaps = ticks.slice(1).filter((x, i) => x.receivedAt - ticks[i].receivedAt > spec.maxGapMin * MIN).map((x) => x.receivedAt), m = t.market[spec.asset], px = m?.status === "ok" ? (m.bids[0][0] + m.asks[0][0]) / 2 : null;
  const macro = last(ticks, (x) => x.macro?.fred?.status === "ok"), fed = last(ticks, (x) => x.macro?.fed?.status === "ok"), src = (id, label, status, observedAt, note, use) => ({ id, label, status, observedAt: observedAt ?? null, note, use });
  // rien n'est chiffré avant un premier jour complet : un gain de quelques heures se lirait comme une performance
  const books = (e) => (e.validDays >= 1 ? Object.keys(e.costs["×1"].netUsd).map((name) => ({ name, net: e.costs["×1"].netUsd[name], netDoubleCosts: e.costs["×2"].netUsd[name] })) : null);
  const b1 = h1.costs["×1"].H1, b2 = h2.costs["×1"].book, held = (qty) => (px && qty !== undefined ? Math.round(((qty * px) / spec.capital) * 1000) / 1000 : null);
  const rates = rateLedger(ticks), U = usage(log.records, armsSpec), flow = (s) => ({ ...s, lastEventAt: U[s.id]?.lastEventAt ?? null, eligible: U[s.id]?.eligible ?? null, used: s.id === "market" ? null : U[s.id]?.used ?? 0, usedSlot: U[s.id]?.slot ?? null });
  const said = (sch, sp, f) => { const fate = orderFates(ticks, sch, sp); return sch.map((d, i) => ({ ...f(d), fate: fate[i] })).slice(-24).reverse(); }, ref = (e, sch, sp, startAt) => (e.validDays >= 1 ? reference(ticks, sch, sp, startAt, rates) : null);
  const firstOk = (f) => ticks.find(f)?.receivedAt ?? null, fromTick = {
    market: { status: t.market.BTC.status === "ok" && t.market.ETH.status === "ok" ? "ok" : "manquant", observedAt: t.receivedAt, firstAt: firstOk((x) => x.market.BTC.status === "ok" && x.market.ETH.status === "ok"), note: "Hyperliquid" },
    macro: { status: macro ? "ok" : "manquant", observedAt: macro?.receivedAt, firstAt: firstOk((x) => x.macro?.fred?.status === "ok"), note: "première lecture horodatée" },
    news: { status: pack ? pack.pack.status : "en attente", observedAt: pack?.pack.observedAt, firstAt: log.records.find((r) => r.type === "pack" && r.pack.status === "ok")?.receivedAt ?? null, note: pack ? "Telegram, Truth Social, agences" : "premier paquet au prochain créneau" } };
  const bras = !h3 ? [] : Object.keys(ARMS).map((n) => { const c = h3.costs["×1"], a = h3.arms[n], [short, f] = ARMS[n]; return { id: `${armsSpec.id}:${n}`, role: "bras", short, asset: armsSpec.asset, influence: { factors: f.split(", "), changedPct: a.decisions >= 20 ? a.changedPct : null }, title: `Quatre bras, ${short}`, claim: armsSpec.claim, rule: armsSpec.rule, startAt: armsSpec.startAt, slotHours: armsSpec.slotHours, position: held(c.qty[n]), costs: c.books[n], decisionsCount: a.decisions, holds: a.holds, verdict: n === "chiffres" ? null : h3.verdict[n], brier: { n: a.scored, value: a.brier, vsNumbers: a.brierVsNumbers },
    books: h3.validDays >= 1 ? [n, "liquidités", "toujours acheteur"].map((k) => ({ name: k, net: c.netUsd[k], netDoubleCosts: h3.costs["×2"].netUsd[k] })) : null, reference: ref(h3, h3.schedule[n], armsSpec, armsSpec.startAt), decisions: said(h3.schedule[n], armsSpec, (d) => ({ slot: d.slot, at: d.at, target: d.target, score: d.score, confidence: null, why: d.why })) }; });
  return {
    schema: 1, kind: "prospective-paper", generatedAt: Date.now(), asset: spec.asset, capital: spec.capital,
    collector: { startAt: spec.startAt, lastTick: t.receivedAt, by: t.by ?? "agent", ticks: ticks.length, gaps: gaps.length, lastGapAt: gaps.at(-1) ?? null, validDays: days.length, needDays: spec.windowDays * spec.minWindows, records: log.seq, head: log.head, everyMin: 15 },
    price: px === null ? null : { usd: px, at: m.receivedAt },
    riskFree: rates ? { ...rates, convention: "chaque taux vaut à partir de sa réception, intérêt simple, jours sur 365", series: "Bon du Trésor américain à 3 mois, FRED DGS3MO" } : null,
    sources: [
      src("market", "Cours et carnet BTC, ETH", t.market.BTC.status === "ok" && t.market.ETH.status === "ok" ? "ok" : "manquant", t.receivedAt, "Hyperliquid", "exécution et tendance"),
      src("news", "Dépêches et messages publics", pack ? pack.pack.status : "en attente", pack?.pack.observedAt, pack ? `${pack.pack.items.length} dépêches lues` : "premier paquet au prochain créneau", "décision de l'agent"),
      src("macro", "Taux et VIX", macro ? "ok" : "manquant", macro?.receivedAt, "FRED, première lecture horodatée", "contexte, bras de H3"),
      src("fed", "Communiqués de la Fed", fed ? "ok" : "manquant", fed?.receivedAt, "flux officiel", "contexte, bras de H3"),
      src("house", "Algorithmes maison", t.house.status, t.house.updatedAt, t.house.status === "ok" ? `${t.house.strategies} stratégies` : "état public trop ancien", "comparaison, non utilisé"),
      src("x", "X", "manquant", null, "aucun accès payant", "non utilisé"), src("cohort", "Grands comptes gelés", "manquant", null, "liste non fournie", "non utilisé"), src("polymarket", "Polymarket", "exclu", null, "coûts d'exécution non validés", "non utilisé") ].map(flow),
    sentiment: pack ? { slot: pack.slot, observedAt: pack.pack.observedAt, items: pack.pack.items.length, lexicon: pack.pack.items.length ? lexicon(pack.pack.items, agentSpec) : null, fearGreed: pack.pack.fearGreed } : null,
    house: t.house.status === "ok" ? { at: t.house.updatedAt, strategies: t.house.strategies, net: t.house.net[spec.asset] } : null,
    hypotheses: [
      { id: agentSpec.id, role: "agent", short: "Agent", asset: agentSpec.asset, influence: { factors: ["dépêches"], changedPct: null }, title: "Agent sentiment", claim: agentSpec.claim, rule: agentSpec.rule, startAt: agentSpec.startAt, slotHours: agentSpec.slotHours, position: held(b2.qty), costs: { fees: b2.fees, slippage: b2.slippage, funding: b2.funding, fills: b2.fills }, decisionsCount: h2.decisions, holds: h2.holds, verdict: h2.verdict, books: books(h2),
        reference: ref(h2, h2.schedule, { ...spec, ...agentSpec }, agentSpec.startAt), decisions: said(h2.schedule, { ...spec, ...agentSpec }, (d) => ({ slot: d.slot, at: d.at, target: d.target, score: d.score, confidence: d.confidence, why: d.why })) },
      { id: spec.id, role: "témoin", short: "Tendance", asset: spec.asset, influence: { factors: ["tendance"], changedPct: null }, title: "Tendance 24 h (règle fixe)", claim: spec.claim, rule: "", startAt: spec.startAt, slotHours: spec.slotHours, position: held(h1.costs["×1"].H1.qty ?? undefined), costs: { fees: b1.fees, slippage: b1.slippage, funding: b1.funding, fills: b1.fills }, decisionsCount: h1.decisions - Object.values(h1.holds).reduce((s, x) => s + x, 0), holds: Object.values(h1.holds).reduce((s, x) => s + x, 0), verdict: h1.verdict, books: books(h1),
        reference: ref(h1, h1Schedule, spec, spec.startAt), decisions: said(h1Schedule, spec, (d) => ({ slot: d.slot, at: d.at, target: d.target, score: d.z, confidence: null, why: d.target === null ? d.why : "force de la tendance" })) }, ...bras ],
    // carnet de veille : comptes seulement, ni lien, ni résumé, ni auteur
    watch: veille?.status === "ok" ? { at: veille.at, entries: veille.items.length, human: veille.items.filter((x) => x.provenance === "humaine").length, x: veille.x, use: "aucune décision : réservé à un essai futur" } : null,
    registry: registryStatus(log.records, fromTick).map((g) => ({ ...g, sources: g.sources.map(flow) })),
    nextSlot: (Math.floor(Date.now() / (spec.slotHours * H)) + 1) * spec.slotHours * H,
  };
}
