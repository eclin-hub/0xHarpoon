// Project Dionysos · Écologie des carnets : dynamique prédateur-proie de Lotka-Volterra (JS pur).
//
//   dX/dt = αX − βXY      X : proies   = liquidité qui amortit la sortie du troupeau (10 niveaux du carnet L2, côté par
//   dY/dt = δXY − γY                     lequel il devrait déboucler : bids pour des longs encombrés, asks pour des shorts)
//                         Y : prédateurs = open interest accumulé + agressivité du funding + notionnel liquidable proche
// Dans Lotka-Volterra, la population de proies s'effondre quand les prédateurs dépassent α/β ; ici, quand l'open interest
// gonfle vite (ΔOI > +1,5 σ) pendant que la profondeur qui permettrait de sortir se raréfie (z < −1), le troupeau ne peut
// plus déboucler sans déclencher une cascade : point de bascule.
// Taux de croissance discrets (3 h) : g_Y = Δ ln OI, g_X = Δ ln profondeur, normalisés par leur historique
// (ecology_state.json, rempli à chaque cycle horaire). Phase du portrait de phase :
//   PREDATOR_BLOOM (g_Y > 0, g_X < 0) · PREY_RECOVERY (g_Y ≤ 0, g_X > 0) · PREDATOR_DECLINE (g_Y < 0, g_X ≤ 0) · GRAZING.
// Intensité = tanh( (z_Y⁺ + z_X⁻) / 3 + 1,5 · part liquidable à moins d'1 ATR + |funding annualisé| ), dans [0, 1[.
// trap_score = −sens du troupeau × intensité ∈ ]−1, +1[ :  +1 = piège à vendeurs (short squeeze imminent),
//                                                          −1 = piège à acheteurs (cascade de longs).
// Sens du troupeau : signe du funding (positif : les longs paient, ils sont encombrés), sinon du mur de liquidations.
// Avant que l'historique existe (< 12 points), seule la partie statique (funding, mur de liquidations) compte : intensité
// plafonnée à 0,5, jamais de veto sur la seule statique.
const H = 3600e3;
import { candidateDirection, underlyingOf } from "./direction.mjs";

// pmVeto : seuil |trap_score| du veto PREDATOR_BLOOM sur les paris directionnels Polymarket xvenue (krach du 03/12/2026)
export const LV_CFG = Object.freeze({ keep: 96, minHist: 12, dt: 3, predZ: 1.5, preyZ: -1, veto: 0.6, attack: 0.4, staticCap: 0.5, levels: 10, pmVeto: 0.65 });
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const sd = (a) => { if (a.length < 2) return null; const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
const depthUsd = (side, levels) => (side || []).slice(0, levels).reduce((a, [px, sz]) => a + px * sz, 0);

/* ---------------- relevé L2 du panier principal ---------------- */
// Bilan du 03/12/2026 : la profondeur n'était relevée que sur les candidats Hyperliquid du cycle ; Lotka-Volterra ne lisait
// en dynamique que BTC et HYPE (proies sans historique ailleurs). Le panier principal reçoit désormais un carnet L2 à
// chaque cycle horaire : 9 requêtes l2Book (poids 2 chacune, limite Hyperliquid 1 200 par minute), séquentielles et
// espacées de spacingMs ; un carnet déjà chargé dans le cycle (have) est réutilisé ; un échec n'arrête pas le relevé.
export const ECO_BASKET = Object.freeze(["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "xyz:NVDA", "xyz:SOXL", "xyz:BRENTOIL"]);
export async function collectBooks(coins = ECO_BASKET, fetchL2Book, { have = {}, spacingMs = 150, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const books = {}, errors = [];
  let n = 0;
  for (const coin of new Set(coins)) {
    if (have[coin]?.bids?.length || have[coin]?.asks?.length) { books[coin] = have[coin]; continue; }
    if (!fetchL2Book) continue;
    if (n++ && spacingMs > 0) await sleep(spacingMs);
    try { const b = await fetchL2Book(coin); if (b?.bids?.length || b?.asks?.length) books[coin] = b; else errors.push(`${coin} : carnet vide`); }
    catch (e) { errors.push(`${coin} : ${String(e.message || e).slice(0, 80)}`); }
  }
  return { books, errors, fetched: n };
}

/* ---------------- état écologique persistant ---------------- */
// prev : ecology_state.json ; markets : marchés HL du cycle ({ coin → { oi, funding, mark } }) ; books : { coin → L2 } ;
// coins : actifs à suivre. Un point par heure : [t, oi, bidDepth|null, askDepth|null, funding].
export function updateEcology(prev, { markets = {}, books = {}, coins = [], now = Date.now(), cfg = LV_CFG } = {}) {
  const st = { version: 1, updatedAt: new Date(now).toISOString(), coins: { ...(prev?.coins || {}) }, redTeam: prev?.redTeam ?? { total: 0, vetoes: 0, halved: 0, log: [] } };
  for (const coin of new Set(coins)) {
    const m = markets[coin];
    if (!(m?.oi > 0)) continue;
    const b = books[coin], pts = [...(st.coins[coin] || [])];
    const row = [now, m.oi, b ? r4(depthUsd(b.bids, cfg.levels)) : null, b ? r4(depthUsd(b.asks, cfg.levels)) : null, m.funding ?? 0];
    if (pts.length && Math.floor(pts.at(-1)[0] / H) === Math.floor(now / H)) pts[pts.length - 1] = row; else pts.push(row);
    st.coins[coin] = pts.slice(-cfg.keep);
  }
  for (const k of Object.keys(st.coins)) if (now - (st.coins[k].at(-1)?.[0] ?? 0) > 7 * 24 * H) delete st.coins[k];
  return st;
}

/* ---------------- score de piège ---------------- */
// hist : points de l'actif ; cur : { oi, funding, book, liqWall: { long, short } (parts de la cohorte liquidables à < 1 ATR) }
export function trapScore(hist = [], cur = {}, cfg = LV_CFG) {
  const fundApr = (cur.funding ?? hist.at(-1)?.[4] ?? 0) * 24 * 365;
  const wallL = cur.liqWall?.long ?? 0, wallS = cur.liqWall?.short ?? 0;
  const crowd = Math.abs(fundApr) > 0.02 ? Math.sign(fundApr) : wallL !== wallS ? (wallL > wallS ? 1 : -1) : 0;
  if (!crowd) return { trap_score: 0, intensity: 0, crowd: null, phase: null, dynamic: false, reason: "pas de troupeau identifiable (funding neutre)" };
  const wall = crowd > 0 ? wallL : wallS;
  // dynamique : taux de croissance sur dt heures, normalisés par l'historique des mêmes taux
  let zY = null, zX = null, gY = null, gX = null;
  const pts = hist.filter((p) => p[1] > 0);
  if (pts.length >= cfg.minHist) {
    const lnOi = pts.map((p) => Math.log(p[1])), d = cfg.dt;
    const gs = lnOi.slice(d).map((x, i) => x - lnOi[i]);
    gY = gs.at(-1); const s = sd(gs.slice(0, -1)); zY = s ? gY / s : null;
    const side = crowd > 0 ? 2 : 3;   // longs encombrés : leur sortie consomme les bids ; shorts : les asks
    const dep = pts.map((p) => p[side]).filter((x) => x > 0);
    const nowDep = cur.book ? depthUsd(crowd > 0 ? cur.book.bids : cur.book.asks, cfg.levels) : dep.at(-1);
    if (dep.length >= cfg.minHist / 2 && nowDep > 0) {
      const lnd = dep.map(Math.log), sdd = sd(lnd);
      gX = Math.log(nowDep) - Math.log(median(dep)); zX = sdd ? gX / sdd : null;
    }
  }
  const dynamic = zY != null && zX != null;
  const raw = (dynamic ? (Math.max(0, zY) + Math.max(0, -zX)) / 3 : 0) + 1.5 * wall + Math.abs(fundApr);
  let intensity = Math.tanh(raw);
  if (!dynamic) intensity = Math.min(cfg.staticCap, intensity);
  const tipping = dynamic && zY > cfg.predZ && zX < cfg.preyZ;
  const phase = gY == null || gX == null ? null : gY > 0 && gX < 0 ? "PREDATOR_BLOOM" : gY <= 0 && gX > 0 ? "PREY_RECOVERY" : gY < 0 && gX <= 0 ? "PREDATOR_DECLINE" : "GRAZING";
  return { trap_score: r4(-crowd * intensity), intensity: r4(intensity), crowd: crowd > 0 ? "long" : "short", phase, tipping, dynamic,
    zPredator: r4(zY), zPrey: r4(zX), fundingApr: r4(fundApr), liqWall: r4(wall), histPoints: pts.length };
}

// Tous les actifs suivis. liqWallOf(coin) → { long, short } (facultatif)
export function ecologyMap(state, { markets = {}, books = {}, liqWallOf = null, cfg = LV_CFG } = {}) {
  const out = {};
  for (const [coin, hist] of Object.entries(state?.coins || {})) {
    const m = markets[coin] ?? {};
    out[coin] = trapScore(hist, { oi: m.oi, funding: m.funding ?? hist.at(-1)?.[4], book: books[coin] ?? null, liqWall: liqWallOf ? liqWallOf(coin) : null }, cfg);
  }
  return out;
}

/* ---------------- veto prédateur et amplification contrarienne (livre Paper) ---------------- */
// Ordre dans le sens du troupeau piégé (|trap| ≥ 0,6, et seulement avec la partie dynamique) : refusé.
// Ordre contrarien face à un piège (|trap| ≥ 0,4) : conviction + 10 × |trap| (bornée à 100).
// Paris directionnels Polymarket xvenue (post-mortem du krach du 03/12/2026 : BTC en PREDATOR_BLOOM, trap_score −0,92,
// pendant qu'un Oui « BTC reach $67,500 » passait) : sous PREDATOR_BLOOM dynamique, |trap| ≥ pmVeto, un pari haussier
// (trap ≤ −pmVeto, cascade de longs) ou baissier (trap ≥ +pmVeto, squeeze de shorts) sur le même sous-jacent est refusé.
export function predatorVeto(decisions, dossier, eco, cfg = LV_CFG) {
  const out = [], vetoed = [], amplified = [], pmVeto = cfg.pmVeto ?? 0.65;
  for (const d of decisions) {
    const c = d.action === "OPEN" ? dossier.candidates.find((x) => x.id === d.id) : null;
    if (c && c.venue === "pm" && c.type === "xvenue") {
      const k = underlyingOf(c), e = k ? eco?.[k] : null, dir = candidateDirection(c);
      if (e?.dynamic && e.phase === "PREDATOR_BLOOM" && dir !== 0 && Number.isFinite(e.trap_score) && e.trap_score * dir <= -pmVeto) {
        vetoed.push({ id: d.id, reason: `Dionysos · PREDATOR_BLOOM sur ${k} (trap_score ${e.trap_score}) : pas de pari Polymarket ${dir > 0 ? "haussier" : "baissier"} dans le sens du troupeau piégé` });
        continue;
      }
      out.push(d); continue;
    }
    const e = c && c.venue === "hl" && c.type !== "pair" && c.coin ? eco?.[c.coin] : null;
    if (!e || !e.crowd) { out.push(d); continue; }
    const withHerd = c.side === e.crowd;
    if (withHerd && e.dynamic && Math.abs(e.trap_score) >= cfg.veto) { vetoed.push({ id: d.id, reason: `Dionysos · piège Lotka-Volterra : ${c.side.toUpperCase()} dans le sens du troupeau piégé (trap_score ${e.trap_score}, ${e.phase ?? "—"})` }); continue; }
    if (!withHerd && Math.abs(e.trap_score) >= cfg.attack && d.conviction != null) {
      const conviction = Math.min(100, Math.round(d.conviction + 10 * Math.abs(e.trap_score)));
      amplified.push({ id: d.id, from: d.conviction, to: conviction, trap: e.trap_score });
      out.push({ ...d, conviction, via: `${d.via} + contrarien LV` }); continue;
    }
    out.push(d);
  }
  return { decisions: out, vetoed, amplified };
}
