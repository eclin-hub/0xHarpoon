// Microstructure du carnet L2 (pur, sans réseau) — gène MicroPriceSlope (04/12/2026).
//
// Micro-prix de Stoikov au premier niveau : P_micro = (P_bid·Q_ask + P_ask·Q_bid) / (Q_bid + Q_ask)
//                                                   = mid + demi-écart · (2·I − 1),  I = Q_bid / (Q_bid + Q_ask).
// Version multi-niveaux : I pondéré par 1/k sur les k premiers niveaux (le niveau 1 compte le plus, la profondeur lointaine
// confirme). Pente de liquidité : densité de profondeur de chaque côté = taille cumulée (en unités de l'actif) des N niveaux / distance (en bps)
// entre le mid et le N-ième prix ; asymétrie (D_bid − D_ask)/(D_bid + D_ask) > 0 ⇔ vide de liquidité côté vendeur (le prix
// a moins de résistance vers le haut). Score MPS = ½·(2·I_w − 1) + ½·asymétrie, borné dans [−1, 1].
// Inspiration : depth map et échelle L2 de londonstrategicedge/lse-terminal (MIT), docs/LSE_TERMINAL_NOTES.md.

const num = (x) => { const v = Number(x); return Number.isFinite(v) ? v : null; };
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const side = (lv, n) => (Array.isArray(lv) ? lv : []).slice(0, n).map((l) => (Array.isArray(l) ? [num(l[0]), num(l[1])] : [num(l?.px), num(l?.sz)]))
  .filter(([p, q]) => p > 0 && q > 0);

// book : { bids: [[px, sz], …] (prix décroissants), asks: [[px, sz], …] (prix croissants) } — format Hyperliquid l2Book normalisé
export function microPrice(book, { levels = 5 } = {}) {
  const B = side(book?.bids, levels), A = side(book?.asks, levels);
  if (!B.length || !A.length || !(A[0][0] > B[0][0])) return null;
  const mid = (B[0][0] + A[0][0]) / 2, half = (A[0][0] - B[0][0]) / 2;
  const n = Math.min(B.length, A.length);
  let wb = 0, wa = 0;
  for (let k = 0; k < n; k++) { wb += B[k][1] / (k + 1); wa += A[k][1] / (k + 1); }
  const imbW = (wb - wa) / (wb + wa);                       // 2·I_w − 1 ∈ [−1, 1]
  const l1 = (B[0][1] - A[0][1]) / (B[0][1] + A[0][1]);     // 2·I − 1 au premier niveau (Stoikov)
  const micro = mid + half * imbW;
  const dens = (S) => { const size = S.slice(0, n).reduce((a, [, q]) => a + q, 0), dist = Math.abs(S[n - 1][0] - mid) / mid * 1e4;
    return size / Math.max(dist, 0.5); };                // plancher 0,5 bp : un seul niveau collé au mid ne fait pas une pente infinie
  const db = dens(B), da = dens(A), slopeAsym = (db - da) / (db + da);
  const mps = Math.max(-1, Math.min(1, 0.5 * imbW + 0.5 * slopeAsym));
  return { mid, micro, half, spreadBps: r4((2 * half) / mid * 1e4), gapBps: r4((micro - mid) / mid * 1e4), l1: r4(l1), imbW: r4(imbW),
    slopeAsym: r4(slopeAsym), mps: r4(mps), levels: n };
}

// Échelle racine carrée de la depth map de lse-terminal : référence = 99,5ᵉ centile des valeurs positives (une valeur
// extrême ne doit pas écraser toute l'image), teinte = √(min(1, v / ref)) ; null (inconnu) reste null, jamais 0.
export function depthReference(values, q = 0.995) {
  const v = values.filter((x) => x != null && x > 0).sort((a, b) => a - b);
  return v.length ? Math.max(1e-12, v[Math.min(v.length - 1, Math.floor(v.length * q))]) : 1;
}
export const depthShade = (v, ref) => (v == null ? null : v > 0 ? Math.sqrt(Math.min(1, v / ref)) : 0);
