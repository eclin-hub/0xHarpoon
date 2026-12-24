// H4, essai fantôme : trois étapes séparées, chacune ignore la suivante. Proposer un signal, décider d'une position, évaluer plus tard.
// Rien n'est enregistré ni branché tant que docs/research/agentic_h4.json reste un brouillon.
const MOVES = 30;
// Écart à 0,5 qui paie l'aller-retour, par régime : e > c / m (THEORIE_DECISION.md). Coûts ou mouvements inconnus : null, donc refus.
export function breakeven(moves, costBp, minMoves = MOVES) {
  return Object.fromEntries(Object.entries(moves).map(([regime, L]) => { const a = (L ?? []).filter(Number.isFinite).map(Math.abs), m = a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0; return [regime, a.length >= minMoves && m > 0 && Number.isFinite(costBp?.[regime]) && costBp[regime] > 0 ? { n: a.length, moveBp: m, costBp: costBp[regime], edge: costBp[regime] / m } : null]; }));
}
// Étape 1, proposition : une probabilité et ses preuves. Ni position, ni coût, ni résultat passé dans l'entrée.
export const proposal = ({ slot, at, pUp, evidence, carnet }) => { if (!(pUp >= 0 && pUp <= 1) || !Array.isArray(evidence) || !carnet) throw new Error("proposition invalide"); return { type: "h4_proposition", slot, at, pUp, evidence: evidence.slice(0, 5), carnet }; };
// Étape 2, portefeuille : règle déterministe. Elle ne lit pas la raison du modèle et refuse sans données de coût.
export function portfolio(p, { regime, table, size = 0.5, margin = 1 }) {
  const b = table?.[regime], base = { type: "h4_portefeuille", slot: p.slot, proposition: p.hash ?? null, regime: regime ?? null }; if (!b) return { ...base, target: null, why: "coût ou mouvement inconnu dans ce régime" };
  const e = p.pUp - 0.5; return Math.abs(e) > margin * b.edge ? { ...base, target: Math.sign(e) * size, why: "écart au-dessus du coût" } : { ...base, target: 0, why: "écart sous le coût" };
}
