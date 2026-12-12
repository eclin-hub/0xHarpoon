/**
 * SONAR v2 — Audit d'échelle de barrières binaires (inclusion d'événements, premier passage de Kou-Wang et filtre
 * OU-Kalman en temps irrégulier). Module autonome : aucune dépendance, aucune clé, aucune entrée/sortie, aucun seuil
 * d'exécution privé (les seuils sont des paramètres de l'appelant). Distribuable tel quel comme moteur d'audit.
 *
 * Conventions
 *   · cote q ∈ (0, 1) du Oui d'un contrat « le cours touche B avant l'échéance » ; x = ln(S0/B) > 0 pour une barrière basse
 *     (« dip to B »), x = ln(B/S0) > 0 pour une barrière haute (« reach B ») ; H(x) = −ln q(x) (potentiel de l'échelle) ;
 *   · temps en années, σ annualisée, λ en sauts par an ; tailles de saut en log, Exp(η) (saut moyen 1/η, soit 1 − e^(−1/η)).
 *
 * Niveau 1 — inclusion d'événements (sans modèle, vrai avec des sauts arbitraires) : pour deux barrières basses de même
 *   échéance B_ext < B_int < S0, {min S ≤ B_ext} ⊆ {min S ≤ B_int}. Oui interne à ask_int + Non externe à 1 − bid_ext paie
 *   au moins 1 dans tous les états (2 si seule l'interne est touchée) : plancher bid_ext − ask_int − 2c.
 *
 * Niveau 2 — Kou-Wang (2003) : X_t = νt + σW_t − Σ Y_i, Y_i ~ Exp(η), N_t de taux λ. G(β) = −νβ + σ²β²/2 + λβ/(η − β)
 *   est l'exposant de Laplace de −X ; G(β) = r a une racine β1 ∈ (0, η) et une racine β2 > η (si σ > 0 ou ν < 0), et
 *   E[e^(−rτ_x)] = w1 e^(−β1 x) + w2 e^(−β2 x), w1 = (η − β1)β2 / (η(β2 − β1)), w2 = (β2 − η)β1 / (η(β2 − β1)), w1 + w2 = 1.
 *   Précisions apportées à la version de travail :
 *   (a) cette formule est exacte pour un horizon ALÉATOIRE exponentiel de moyenne T (canadisation), pas pour l'échéance fixe
 *       d'un contrat. La probabilité à échéance fixe P(τ_x ≤ T) est l'inverse de Laplace de E[e^(−rτ_x)]/r, calculée ici par
 *       Gaver-Stehfest comme le font Kou et Wang : kouFirstPassageProb. À échéance fixe et sans saut (λ = 0), q est
 *       log-CONCAVE en x (q = N(·) + e^(·)N(·)) : la log-convexité de la formule canadisée vient pour partie du mélange des
 *       horizons, pas seulement des sauts. Les deux sont exposées ; l'audit utilise l'échéance fixe ;
 *   (b) sans diffusion (σ = 0) et sans dérive baissière (ν ≥ 0), la barrière ne peut être franchie que par un saut qui la
 *       dépasse : w1 = (η − β1)/η < 1 (et non 1) ;
 *   (c) barrière haute : modèle miroir (sauts haussiers Exp(η)), c'est-à-dire la même formule pour −X (dérive −ν).
 *
 * Filtre OU-Kalman en temps irrégulier : transition exacte d'Ornstein-Uhlenbeck vers β̄ entre deux relevés espacés de Δt ;
 *   un relevé isolé dont le carré d'innovation normalisé (NIS) dépasse le seuil est mis de côté (l'état est seulement
 *   propagé) ; deux relevés aberrants consécutifs DE MÊME SIGNE confirment une bascule et l'état saute aussitôt au niveau
 *   qu'ils indiquent (moyenne pondérée par leur précision).
 */

const EPS = 1e-6;
const clampProb = (p) => Math.min(1 - EPS, Math.max(EPS, p));
export const YEAR_MS = 365 * 86400e3;

/* ===================================================================================================================
   Échelle
   =================================================================================================================== */
export function normalizeBarrierLadder(spot, rawRungs, side = "lower") {
  if (!(spot > 0) || !Array.isArray(rawRungs)) return [];
  const isLower = side !== "upper";
  return rawRungs
    .filter((r) => {
      if (!r || !(r.barrier > 0) || !(r.mid > 0) || !(r.mid < 1)) return false;
      return isLower ? r.barrier < spot : r.barrier > spot;
    })
    .map((r) => {
      const barrier = Number(r.barrier);
      const spr = Math.max(0, Number(r.spr) || 0);
      const mid = clampProb(Number(r.mid));
      const bid = clampProb(mid - spr / 2);
      const ask = clampProb(mid + spr / 2);
      const x = isLower ? Math.log(spot / barrier) : Math.log(barrier / spot);
      const halfSpr = Math.max(spr / 2, 1e-3);
      return { id: r.id ?? `${side}:${barrier}`, side: isLower ? "lower" : "upper", barrier, x, mid, bid, ask, spr, H: -Math.log(mid), varH: Math.pow(halfSpr / mid, 2) };
    })
    .sort((a, b) => a.x - b.x);
}

/* ===================================================================================================================
   Niveau 1 — arbitrage sans modèle par inclusion d'événements
   Long Oui (barrière interne i) + Long Non (barrière externe j, x_j > x_i) : plancher bid_j − ask_i − 2·feePerLeg dans
   tous les états, +1 si seule la barrière interne est touchée.
   =================================================================================================================== */
export function findDominatedBarrierPairs(ladder, { maxSpread = 0.04, feePerLeg = 0.002, minFloorProfit = 0.005 } = {}) {
  const opportunities = [];
  for (let i = 0; i < ladder.length; i++) {
    const inner = ladder[i];
    if (inner.spr > maxSpread) continue;
    for (let j = i + 1; j < ladder.length; j++) {
      const outer = ladder[j];
      if (outer.spr > maxSpread || outer.x <= inner.x + 1e-5) continue;
      const entryCost = inner.ask + (1 - outer.bid) + 2 * feePerLeg;
      const floorProfit = 1 - entryCost;
      if (floorProfit >= minFloorProfit) {
        opportunities.push({ tier: "TIER1_EVENT_INCLUSION", side: inner.side, innerBarrier: inner.barrier, outerBarrier: outer.barrier, innerId: inner.id, outerId: outer.id,
          entryCost: Number(entryCost.toFixed(4)), guaranteedFloorProfit: Number(floorProfit.toFixed(4)), corridorBonus: 1 });
      }
    }
  }
  return opportunities.sort((a, b) => b.guaranteedFloorProfit - a.guaranteedFloorProfit);
}
// gain à l'échéance de la paire, par état (aucune touchée, interne seule, les deux) : la case « externe seule » est impossible
export const pairPayoff = ({ innerHit, outerHit }) => (innerHit ? 1 : 0) + (outerHit ? 0 : 1);

/* ===================================================================================================================
   Niveau 2 — Kou-Wang
   =================================================================================================================== */
// Newton protégé : pas de Newton quand il reste dans l'intervalle [a, b] qui encadre la racine, bissection sinon
function safeRoot(fn, dfn, lo, hi, tol = 1e-12, maxIter = 100) {
  let a = lo, b = hi, fa = fn(a), x = 0.5 * (a + b);
  for (let k = 0; k < maxIter; k++) {
    const fx = fn(x);
    if (fx === 0) return x;
    if ((fa < 0) === (fx < 0)) { a = x; fa = fx; } else b = x;
    const d = dfn(x), nx = d > 0 && Number.isFinite(d) ? x - fx / d : NaN;
    const next = nx > a && nx < b ? nx : 0.5 * (a + b);
    if (Math.abs(next - x) <= tol * Math.max(1, Math.abs(x))) return next;
    x = next;
  }
  return x;
}

// exposant de Laplace de −X : G(β) = −νβ + σ²β²/2 + λβ/(η − β)
export const kouExponent = (beta, { nu = 0, sigma = 0.6, lambda = 0, eta = 8 } = {}) => -nu * beta + 0.5 * sigma * sigma * beta * beta + (lambda * beta) / (eta - beta);

/** Racines positives de G(β) = rate et poids de la transformée de Laplace du premier passage. */
export function solveKouDecayRoots({ nu = 0, sigma = 0.6, lambda = 0, eta = 8, rate = 12 } = {}) {
  const s2 = Math.max(0, sigma * sigma), r = Math.max(1e-8, rate), lam = Math.max(0, lambda), e = Math.max(1e-4, eta);
  if (lam === 0) {
    if (s2 <= 1e-12) return { beta1: nu < 0 ? r / -nu : Infinity, beta2: Infinity, w1: 1, w2: 0 };
    return { beta1: (nu + Math.sqrt(nu * nu + 2 * s2 * r)) / s2, beta2: Infinity, w1: 1, w2: 0 };
  }
  const f = (b) => -nu * b + 0.5 * s2 * b * b + (lam * b) / (e - b) - r;
  const df = (b) => -nu + s2 * b + (lam * e) / ((e - b) * (e - b));
  const beta1 = safeRoot(f, df, 0, e * (1 - 1e-12));
  // seconde racine : G → −∞ juste au-dessus de η, → +∞ à l'infini si σ > 0 ou ν < 0 (sinon pas de reptation sous la barrière)
  if (s2 <= 1e-12 && nu >= 0) return { beta1, beta2: Infinity, w1: (e - beta1) / e, w2: 0 };
  const lo2 = e * (1 + 1e-12);
  let hi2 = e + Math.max(0.25, 0.1 * e);
  while (f(hi2) <= 0 && hi2 < 1e9) hi2 = e + 2 * (hi2 - e);
  if (f(hi2) <= 0) return { beta1, beta2: Infinity, w1: (e - beta1) / e, w2: 0 };
  const beta2 = safeRoot(f, df, lo2, hi2);
  return { beta1, beta2, w1: ((e - beta1) * beta2) / (e * (beta2 - beta1)), w2: ((beta2 - e) * beta1) / (e * (beta2 - beta1)) };
}

const laplaceFrom = (x, { beta1, beta2, w1, w2 }) => (Number.isFinite(beta1) ? w1 * Math.exp(-beta1 * x) : 0) + (Number.isFinite(beta2) && w2 > 0 ? w2 * Math.exp(-beta2 * x) : 0);
const mirror = (params, side) => (side === "upper" ? { ...params, nu: -(params.nu ?? 0) } : params);

/** E[e^(−rτ_x)] : probabilité de toucher avant un horizon exponentiel de taux r (= 1/T en moyenne). */
export function kouFirstPassageLaplace(x, params, side = "lower") {
  if (!(x > 0)) return 1;
  return clampProb(laplaceFrom(x, solveKouDecayRoots(mirror(params, side))));
}

// Gaver-Stehfest : f(T) ≈ (ln 2 / T) Σ V_k F̂(k ln 2 / T) ; avec F̂(r) = E[e^(−rτ)]/r, P(τ ≤ T) ≈ Σ V_k E[e^(−r_k τ)] / k.
// Précision en double (contre la formule fermée brownienne) : erreur absolue ≈ 4·10⁻⁶ à N = 16 (1,3·10⁻⁵ à N = 14) ; l'erreur
// relative devient grande sous q ≈ 10⁻⁴ : l'enveloppe est fiable pour q ≥ 10⁻³ (le pas de cote de Polymarket).
const stehfestCache = new Map();
export function stehfestWeights(N = 14) {
  if (stehfestCache.has(N)) return stehfestCache.get(N);
  const fact = [1]; for (let i = 1; i <= 2 * N; i++) fact[i] = fact[i - 1] * i;
  const M = N / 2, V = [];
  for (let k = 1; k <= N; k++) {
    let s = 0;
    for (let j = Math.floor((k + 1) / 2); j <= Math.min(k, M); j++) s += (j ** M * fact[2 * j]) / (fact[M - j] * fact[j] * fact[j - 1] * fact[k - j] * fact[2 * j - k]);
    V.push((((k + M) % 2) ? -1 : 1) * s);
  }
  stehfestCache.set(N, V);
  return V;
}

/**
 * Courbe q(x) = P(τ_x ≤ T) à échéance fixe pour plusieurs distances x (mêmes racines pour tous les x : une inversion par
 * nœud de Stehfest). params : { nu, sigma, lambda, eta } ; T en années.
 */
export function kouProbCurve(xs, T, params, side = "lower", { N = 16 } = {}) {
  if (!(T > 0)) return xs.map((x) => (x > 0 ? 0 : 1));
  const V = stehfestWeights(N), p = mirror(params, side), ln2T = Math.LN2 / T;
  const roots = V.map((_, k) => solveKouDecayRoots({ ...p, rate: (k + 1) * ln2T }));
  return xs.map((x) => {
    if (!(x > 0)) return 1;
    let s = 0;
    for (let k = 0; k < V.length; k++) s += (V[k] * laplaceFrom(x, roots[k])) / (k + 1);
    return Math.min(1, Math.max(0, s));
  });
}
export const kouFirstPassageProb = (x, T, params, side = "lower", opts) => kouProbCurve([x], T, params, side, opts)[0];

// dérive du log-cours qui fait du cours une martingale (sauts compensés) : barrière basse, sauts baissiers
// E[e^(−Y)] = η/(η+1) ; barrière haute, sauts haussiers E[e^Y] = η/(η−1) (η > 1)
export function martingaleDrift({ sigma, lambda = 0, eta = 8 }, side = "lower") {
  const d = -0.5 * sigma * sigma;
  if (!(lambda > 0)) return d;
  return side === "upper" ? d - lambda / Math.max(1e-9, eta - 1) : d + lambda / (eta + 1);
}

// grille de départ (λ, η) à σ réalisée : saut moyen 1/η de 2 % (η = 50) à 50 % (η = 2) en log, de 0 à 64 sauts par an
export const KOU_GRID = Object.freeze({ lambda: [0, 0.5, 1, 2, 4, 8, 16, 32, 64], eta: [2, 3, 4, 6, 9, 13, 20, 30, 50] });

// Nelder-Mead minimal (2 dimensions suffisent ici)
function nelderMead(f, x0, { step = 0.5, iters = 80, tol = 1e-6 } = {}) {
  const n = x0.length; let S = [x0, ...x0.map((_, i) => x0.map((v, j) => (j === i ? v + step : v)))].map((x) => ({ x, f: f(x) }));
  for (let k = 0; k < iters; k++) {
    S.sort((a, b) => a.f - b.f);
    if (Math.abs(S[n].f - S[0].f) <= tol * (1 + Math.abs(S[0].f))) break;
    const c = S[0].x.map((_, j) => S.slice(0, n).reduce((a, s) => a + s.x[j], 0) / n), at = (t) => c.map((v, j) => v + t * (S[n].x[j] - v));
    const r = at(-1), fr = f(r);
    if (fr < S[0].f) { const e = at(-2), fe = f(e); S[n] = fe < fr ? { x: e, f: fe } : { x: r, f: fr }; }
    else if (fr < S[n - 1].f) S[n] = { x: r, f: fr };
    else { const ct = at(fr < S[n].f ? -0.5 : 0.5), fc = f(ct);
      if (fc < Math.min(fr, S[n].f)) S[n] = { x: ct, f: fc };
      else S = S.map((s, i) => (i === 0 ? s : { x: s.x.map((v, j) => S[0].x[j] + 0.5 * (v - S[0].x[j])), f: null })).map((s) => (s.f == null ? { x: s.x, f: f(s.x) } : s)); }
  }
  S.sort((a, b) => a.f - b.f); return S[0];
}

/**
 * Calibration de (σ, λ, η) sur des barreaux (dérive martingale) : moindres carrés sur H = −ln q pondérés par 1/varH, plus un
 * rappel faible de σ vers la volatilité réalisée fournie (écart-type sigmaPriorSd en log), qui garde le problème identifiable
 * avec deux barreaux. σ libre est indispensable : après un krach la volatilité réalisée dépasse celle que les cotes intègrent,
 * et à σ réalisée le brownien seul surestime déjà toutes les cotes (les sauts ne peuvent qu'ajouter de la probabilité).
 * Grille de départ, puis Nelder-Mead continu en (ln λ, ln η, ln σ) depuis les meilleurs points (et l'optimum précédent de la
 * même échelle : warm). Admissibles : points de la grille et du voisinage de l'optimum dont la courbe passe dans
 * [bid − tol, ask + tol] de chaque barreau ; ils forment l'enveloppe.
 */
// jumps = false : brownien à σ calibrée (λ = 0), la référence équitable pour mesurer l'apport des sauts
export function calibrateKou(rungs, { T, sigma, side = "lower", grid = KOU_GRID, tol = 0.005, N = 16, refine = true, warm = null, starts = 2, fitSigma = true, sigmaPriorSd = 0.5, jumps = true } = {}) {
  if (!rungs?.length || !(T > 0) || !(sigma > 0)) return null;
  const xs = rungs.map((r) => r.x), etaMin = side === "upper" ? 1.05 : 0.5, s0 = sigma;
  const clampE = (v) => Math.max(etaMin + 1e-3, Math.min(500, v)), clampS = (v) => Math.max(0.05 * s0, Math.min(4 * s0, v));
  const evalFit = (lambda, eta, s = s0) => {
    const params = { sigma: s, lambda, eta, nu: martingaleDrift({ sigma: s, lambda, eta }, side) };
    const q = kouProbCurve(xs, T, params, side, { N });
    let sse = 0, inside = true;
    for (let i = 0; i < rungs.length; i++) {
      const qi = clampProb(q[i]), r = rungs[i];
      sse += (-Math.log(qi) - r.H) ** 2 / r.varH;
      if (qi < r.bid - tol || qi > r.ask + tol) inside = false;
    }
    return { params, sse, obj: sse + (fitSigma ? (Math.log(s / s0) / sigmaPriorSd) ** 2 : 0), inside };
  };
  const fits = [], byObj = (x, y) => x.obj - y.obj;
  if (!jumps) {
    for (const m of fitSigma ? [0.35, 0.5, 0.7, 0.85, 1, 1.2, 1.5] : [1]) fits.push(evalFit(0, grid.eta[0], s0 * m));
    fits.sort(byObj);
    if (refine && fitSigma) {
      const nm = nelderMead(([w]) => evalFit(0, grid.eta[0], clampS(Math.exp(w))).obj, [Math.log(fits[0].params.sigma)], { step: 0.2 });
      const sg = clampS(Math.exp(nm.x[0])); for (const ms of [0.9, 1, 1.1]) fits.push(evalFit(0, grid.eta[0], clampS(sg * ms)));
      fits.sort(byObj);
    }
    const adm = fits.filter((x) => x.inside);
    return { best: fits[0], admissible: adm.length ? adm : [fits[0]], exactFit: adm.length > 0, tried: fits.length };
  }
  for (const lambda of grid.lambda) for (const eta of lambda === 0 ? [grid.eta[0]] : grid.eta) if (eta > etaMin) fits.push(evalFit(lambda, eta));
  if (fitSigma) for (const m of [0.35, 0.5, 0.7, 0.85, 1.2]) { fits.push(evalFit(0, grid.eta[0], s0 * m)); fits.push(evalFit(2, 6, s0 * m)); }
  fits.sort(byObj);
  if (refine) {
    const seen = new Set();
    const seeds = fits.slice(0, warm?.lambda > 0 ? 1 : starts);
    if (warm?.lambda > 0 && warm?.eta > etaMin) seeds.unshift(evalFit(warm.lambda, warm.eta, fitSigma && warm.sigma > 0 ? clampS(warm.sigma) : s0));
    for (const sd of seeds) {
      const p = sd.params, x0 = [Math.log(Math.max(0.05, p.lambda)), Math.log(p.eta), Math.log(p.sigma)];
      const f = fitSigma ? ([u, v, w]) => evalFit(Math.min(500, Math.exp(u)), clampE(Math.exp(v)), clampS(Math.exp(w))).obj : ([u, v]) => evalFit(Math.min(500, Math.exp(u)), clampE(Math.exp(v))).obj;
      const nm = nelderMead(f, fitSigma ? x0 : x0.slice(0, 2), { step: 0.4 });
      const lam = Math.min(500, Math.exp(nm.x[0])), eta = clampE(Math.exp(nm.x[1])), sg = fitSigma ? clampS(Math.exp(nm.x[2])) : s0, key = [lam, eta, sg].map((v) => v.toFixed(4)).join("|");
      if (!seen.has(key)) { seen.add(key); fits.push(evalFit(lam, eta, sg)); }
    }
    fits.sort(byObj);
    const bp = fits[0].params;
    for (const ms of fitSigma ? [0.9, 1, 1.1] : [1]) {
      if (bp.lambda > 0) { for (const ml of [0.5, 0.7, 1, 1.4, 2]) for (const me of [0.7, 0.85, 1, 1.2, 1.4]) { if (ml === 1 && me === 1 && ms === 1) continue; fits.push(evalFit(bp.lambda * ml, clampE(bp.eta * me), clampS(bp.sigma * ms))); } }
      else if (ms !== 1) fits.push(evalFit(0, bp.eta, clampS(bp.sigma * ms)));
    }
    fits.sort(byObj);
  }
  const admissible = fits.filter((x) => x.inside);
  return { best: fits[0], admissible: admissible.length ? admissible : [fits[0]], exactFit: admissible.length > 0, tried: fits.length };
}

/** Enveloppe de Kou-Wang aux distances xs : min / meilleur / max des q des couples admissibles et du meilleur ajustement
 *  (le rappel sur σ peut placer l'optimum juste hors des fourchettes : il reste alors dans l'enveloppe, qui ne fait que s'élargir). */
export function kouEnvelope(cal, xs, T, side = "lower", { N = 16 } = {}) {
  if (!cal) return xs.map(() => null);
  const best = kouProbCurve(xs, T, cal.best.params, side, { N });
  const all = [best, ...cal.admissible.filter((f) => f !== cal.best).map((f) => kouProbCurve(xs, T, f.params, side, { N }))];
  return xs.map((x, i) => ({ x, lo: Math.min(...all.map((c) => c[i])), mid: best[i], hi: Math.max(...all.map((c) => c[i])) }));
}

/**
 * Audit du barreau externe : calibration sur les barreaux internes, comparaison du bid externe à la borne haute de
 * l'enveloppe. Signal de vente (achat du Non) si bid_ext − q_haut > 2·(spr/2 + feePerLeg), et seulement si au moins un
 * couple (λ, η) reproduit les barreaux internes dans leur fourchette : sinon le modèle ne décrit pas l'échelle et sa
 * « borne haute » n'est que la moins mauvaise courbe (reason = "non calibrable").
 */
export function auditOuterRung(ladder, { T, sigma, side = "lower", feePerLeg = 0.002, maxSpread = 0.04, minInner = 2, tol = 0.005, grid, N = 16, warm = null } = {}) {
  const live = (ladder || []).filter((r) => r.spr <= maxSpread);
  if (live.length < minInner + 1) return null;
  const inner = live.slice(0, -1), outer = live.at(-1);
  const cal = calibrateKou(inner, { T, sigma, side, tol, grid, N, warm });
  if (!cal) return null;
  const [env] = kouEnvelope(cal, [outer.x], T, side, { N });
  const gbm = kouFirstPassageProb(outer.x, T, { sigma, lambda: 0, eta: 8, nu: martingaleDrift({ sigma }, side) }, side, { N });
  const bm = calibrateKou(inner, { T, sigma, side, tol, N, jumps: false }), gbmCal = kouFirstPassageProb(outer.x, T, bm.best.params, side, { N });
  const threshold = 2 * (outer.spr / 2 + feePerLeg), edge = outer.bid - env.hi;
  return { outer, inner: inner.length, params: cal.best.params, exactFit: cal.exactFit, admissible: cal.admissible.length, qKou: env.mid, qKouLo: env.lo, qKouHi: env.hi, qGbm: gbm,
    qGbmCal: gbmCal, sigmaGbmCal: bm.best.params.sigma, errKou: outer.mid - env.mid, errGbm: outer.mid - gbm, errGbmCal: outer.mid - gbmCal, edge, threshold, signal: cal.exactFit && edge > threshold, reason: cal.exactFit ? null : "non calibrable" };
}

/* ===================================================================================================================
   Profil de pente h = d(−ln q)/dx
   =================================================================================================================== */
// impliedJumpPct : 1 − e^(−1/h), lu comme un saut moyen. À l'échéance canadisée la pente tend vers β1 < η : c'est donc un
// MAJORANT du saut moyen implicite, pas une estimation.
export function extractHazardProfile(ladder) {
  const segments = [];
  for (let i = 0; i < ladder.length - 1; i++) {
    const a = ladder[i], b = ladder[i + 1], dx = b.x - a.x;
    if (dx <= 1e-5) continue;
    const slope = (b.H - a.H) / dx;
    segments.push({ fromBarrier: a.barrier, toBarrier: b.barrier, dx, slope, obsVar: (a.varH + b.varH) / (dx * dx), impliedJumpPct: slope > 0 ? (1 - Math.exp(-1 / slope)) * 100 : null });
  }
  return segments;
}
// pente résumée de l'échelle : moyenne des pentes de segment pondérée par leur précision
export function ladderSlope(segments) {
  const ok = (segments || []).filter((s) => Number.isFinite(s.slope) && s.obsVar > 0);
  if (!ok.length) return null;
  const w = ok.reduce((a, s) => a + 1 / s.obsVar, 0);
  return { slope: ok.reduce((a, s) => a + s.slope / s.obsVar, 0) / w, obsVar: 1 / w, segments: ok.length };
}
// pente sans dimension : sous un brownien canadisé β1 ≈ √(2/T)/σ, donc β·σ·√T ne dépend ni de l'échéance ni du niveau de vol
export const dimensionlessSlope = (slope, sigma, T) => slope * sigma * Math.sqrt(T);

/* ===================================================================================================================
   Filtre de Kalman d'Ornstein-Uhlenbeck en temps irrégulier, rejet NIS à double confirmation
   =================================================================================================================== */
export function ouPredict(state, dtHours, { anchorBeta = 4, meanRevPerHour = 0.04, diffVarPerHour = 0.25 } = {}) {
  const dt = Math.max(0, dtHours), phi = Math.exp(-meanRevPerHour * dt);
  const transVar = meanRevPerHour > 1e-8 ? (diffVarPerHour / (2 * meanRevPerHour)) * (1 - phi * phi) : diffVarPerHour * dt;
  return { beta: anchorBeta + phi * (state.beta - anchorBeta), P: phi * phi * state.P + transVar, phi };
}

export function updateIrregularOUKalman(state, { ts, obsSlope, obsVar, anchorBeta = 4, meanRevPerHour = 0.04, diffVarPerHour = 0.25, gateNIS = 9, floor = 0.05 }) {
  if (!Number.isFinite(obsSlope) || !(obsVar > 0) || !Number.isFinite(ts)) return state;
  if (!state || !Number.isFinite(state.beta) || !Number.isFinite(state.ts)) {
    return { ts, beta: Math.max(floor, obsSlope), P: obsVar, gain: 1, nis: 0, outlierGated: false, pendingOutliers: 0, pending: null, confirmedShift: false };
  }
  const pred = ouPredict(state, (ts - state.ts) / 3_600_000, { anchorBeta, meanRevPerHour, diffVarPerHour });
  const innov = obsSlope - pred.beta, S = pred.P + obsVar, nis = (innov * innov) / S;

  if (nis > gateNIS) {
    const prev = state.pending;
    // second relevé aberrant consécutif, dans le même sens : bascule confirmée, l'état saute au niveau des deux relevés
    if (prev && Math.sign(prev.innov) === Math.sign(innov) && innov !== 0) {
      const w1 = 1 / prev.obsVar, w2 = 1 / obsVar;
      return { ts, beta: Math.max(floor, (prev.obsSlope * w1 + obsSlope * w2) / (w1 + w2)), P: 1 / (w1 + w2), gain: 1, nis, outlierGated: false, pendingOutliers: 0, pending: null,
        confirmedShift: true, shiftDir: Math.sign(innov) };
    }
    // relevé isolé (ou de sens contraire au précédent) : mis de côté, l'état est seulement propagé
    return { ts, beta: pred.beta, P: pred.P, gain: 0, nis, outlierGated: true, pendingOutliers: 1, pending: { obsSlope, obsVar, innov }, confirmedShift: false };
  }
  const gain = pred.P / S;
  return { ts, beta: Math.max(floor, pred.beta + gain * innov), P: (1 - gain) * pred.P, gain, nis, outlierGated: false, pendingOutliers: 0, pending: null, confirmedShift: false };
}
