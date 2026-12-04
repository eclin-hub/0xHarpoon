// Équipes natives « Quant Vault » : Blueprints internes, déterministes (aucun appel LLM), inspirés des modules du
// laboratoire économétrique (public/q-*.js), pour qu'une ligue complète aux styles radicalement différents existe dès le
// premier jour, sans attendre les idées collectées. Les modèles du Vault ne sont pas exécutés tels quels : chaque module
// est approché avec les blocs bornés de blueprint.mjs (aucun code), puis passe le Labo D1 comme tout Blueprint.
//   Kalman / DFM                       tendance lissée (momentum long + score linéaire momentum / z-score)
//   Facteurs cachés & covariance        résidu d'un facteur commun : retour à la moyenne du z-score
//   GJR-GARCH volatilité               régime de volatilité + cassure ATR (choc asymétrique) ; variante défensive
//   Bêta / contagion inter-actifs      avance des cotes Polymarket et du récit X sur les perps (lead-lag)
//   Cône de volatilité & frontière 3D  excès hors du cône (bandes larges) quand la volatilité reste dans le cône
//   Fama-MacBeth cross-section         prime transversale momentum / funding ; variante sur les cotes Polymarket
import { validateBlueprint, inferFamily } from "./blueprint.mjs";

const X = (stop, tp, hold) => ({ stop_atr: stop, take_profit_atr: tp, max_hold_hours: hold });
export const QUANT_VAULT_TEAMS = Object.freeze([
  { module: "Kalman / DFM", slug: "kalman-trend", bp: { name: "Kalman · Tendance lissée", thesis: "Filtre de Kalman : suivre la tendance lissée des perps crypto quand momentum long et position dans la bande concordent.",
    universe: ["HL_CRYPTO"], side: "both", horizon_hours: 96, blocks: [{ type: "momentum", weight: 0.6, params: { lookback: 48 } },
      { type: "linear_ml_score", weight: 0.4, params: { features: ["momentum", "zscore"], coefs: [1.5, 0.5], intercept: 0 } }], entry: { score_above: 0.35 }, exit: X(2.5, 5, 96) } },
  { module: "Kalman / DFM", slug: "dfm-common", bp: { name: "DFM · Facteur commun", thesis: "Modèle à facteurs dynamiques : le facteur commun (momentum 24 h) porte les perps liquides, freiné par un funding tendu.",
    universe: ["ALL_HL"], side: "both", horizon_hours: 48, blocks: [{ type: "momentum", weight: 0.5, params: { lookback: 24 } },
      { type: "linear_ml_score", weight: 0.5, params: { features: ["momentum", "funding"], coefs: [1.2, -0.8], intercept: 0 } }], entry: { score_above: 0.3 }, exit: X(2, 4, 48) } },
  { module: "Facteurs cachés & covariance", slug: "hidden-residual", bp: { name: "Facteurs cachés · Résidu", thesis: "Covariance discrète : le résidu d'un actif par rapport au facteur caché revient vers zéro ; achat des excès baissiers, vente des excès haussiers.",
    universe: ["HL_CRYPTO"], side: "both", horizon_hours: 48, blocks: [{ type: "bollinger_zscore", weight: 0.6, params: { period: 48, z: 2 } },
      { type: "linear_ml_score", weight: 0.4, params: { features: ["zscore", "atr_pct"], coefs: [-1.5, -0.5], intercept: 0 } }], entry: { score_above: 0.3 }, exit: X(2, 3, 48) } },
  { module: "Facteurs cachés & covariance", slug: "hidden-tradfi", bp: { name: "Facteurs cachés · TradFi", thesis: "Résidus des actions, indices et matières premières : retour à la moyenne confirmé par le RSI.",
    universe: ["HL_TRADFI"], side: "both", horizon_hours: 72, blocks: [{ type: "bollinger_zscore", weight: 0.5, params: { period: 30, z: 2 } }, { type: "rsi", weight: 0.5, params: { period: 14, low: 30, high: 70 } }],
    entry: { score_above: 0.3 }, exit: X(2, 3, 72) } },
  { module: "GJR-GARCH volatilité", slug: "gjr-shock", bp: { name: "GJR-GARCH · Choc asymétrique", thesis: "Volatility squeeze : après une compression de volatilité, suivre la cassure ATR dans le sens du choc.",
    universe: ["HL_CRYPTO"], side: "both", horizon_hours: 24, blocks: [{ type: "volatility_regime", weight: 1, params: { lookback: 50, max_atr_pct: 0.03 } },
      { type: "atr_breakout", weight: 1, params: { period: 20, mult: 1.5 } }], entry: { score_above: 0.35 }, exit: X(2, 4, 24) } },
  { module: "GJR-GARCH volatilité", slug: "gjr-defensive", bp: { name: "GJR-GARCH · Couverture de crise", thesis: "Asymétrie GJR : les baisses nourrissent la volatilité ; couverture défensive en vendant les cassures baissières.",
    universe: ["BTC", "ETH", "SOL", "HYPE"], side: "short", horizon_hours: 24, blocks: [{ type: "atr_breakout", weight: 0.6, params: { period: 14, mult: 1.2 } }, { type: "momentum", weight: 0.4, params: { lookback: 12 } }],
    entry: { score_above: 0.3 }, exit: X(2, 3, 24) } },
  { module: "Bêta / contagion", slug: "contagion-pm", bp: { name: "Contagion · Lead-lag Polymarket", thesis: "Lead-lag : un mouvement de cote Polymarket lié précède le perp ; entrée dans le sens de la cote, confirmée par le momentum court.",
    universe: ["ALL_HL"], side: "both", horizon_hours: 12, blocks: [{ type: "polymarket_edge", weight: 0.6, params: { min_move: 0.05 } }, { type: "momentum", weight: 0.4, params: { lookback: 6 } }],
    entry: { score_above: 0.3 }, exit: X(1.5, 3, 12) } },
  { module: "Bêta / contagion", slug: "contagion-x", bp: { name: "Bêta · Contagion du récit X", thesis: "Lead-lag du récit : un pic de mentions orienté sur X se propage aux perps crypto à fort bêta.",
    universe: ["HL_CRYPTO"], side: "both", horizon_hours: 8, blocks: [{ type: "x_velocity_bias", weight: 0.6, params: { min_velocity: 2, min_bias: 0.2 } }, { type: "momentum", weight: 0.4, params: { lookback: 4 } }],
    entry: { score_above: 0.3 }, exit: X(1.5, 3, 8) } },
  { module: "Cône de volatilité & frontière 3D", slug: "cone-excess", bp: { name: "Cône de volatilité · Excès", thesis: "Retour à la moyenne des excès hors des bandes larges, seulement quand la volatilité reste dans son cône habituel.",
    universe: ["ALL_HL"], side: "both", horizon_hours: 48, blocks: [{ type: "bollinger_zscore", weight: 1, params: { period: 72, z: 2.5 } }, { type: "volatility_regime", weight: 1, params: { lookback: 72, max_atr_pct: 0.04 } }],
    entry: { score_above: 0.3 }, exit: X(2, 3, 48) } },
  { module: "Cône de volatilité & frontière 3D", slug: "cone-odds", bp: { name: "Cône · Cotes extrêmes", thesis: "Retour à la moyenne des cotes Polymarket sorties de leur cône (z-score 24 h), confirmé par le RSI des cotes.",
    universe: ["ALL_PM"], side: "both", horizon_hours: 24, blocks: [{ type: "bollinger_zscore", weight: 0.6, params: { period: 24, z: 2 } }, { type: "rsi", weight: 0.4, params: { period: 14, low: 30, high: 70 } }],
    entry: { score_above: 0.3 }, exit: X(2, 3, 24) } },
  { module: "Fama-MacBeth cross-section", slug: "fm-momentum", bp: { name: "Fama-MacBeth · Prime transversale", thesis: "Régressions transversales : prime du momentum, décote du funding élevé et de l'extension sur les perps crypto.",
    universe: ["HL_CRYPTO"], side: "both", horizon_hours: 72, blocks: [{ type: "linear_ml_score", weight: 1, params: { features: ["momentum", "funding", "zscore"], coefs: [1.5, -1, -0.3], intercept: 0 } }],
    entry: { score_above: 0.3 }, exit: X(2.5, 4, 72) } },
  { module: "Fama-MacBeth cross-section", slug: "fm-odds", bp: { name: "Fama-MacBeth · Dérive des cotes", thesis: "Prime de dérive des cotes Polymarket : une issue qui gagne des points continue de monter tant que le mouvement 2 h le confirme.",
    universe: ["ALL_PM"], side: "both", horizon_hours: 24, blocks: [{ type: "momentum", weight: 0.6, params: { lookback: 12 } }, { type: "polymarket_edge", weight: 0.4, params: { min_move: 0.02 } }],
    entry: { score_above: 0.3 }, exit: X(2, 3, 24) } },
  // Hybrides Gen-3 (audit du 02/12/2026), conçus et réglés hors ligne sur le moteur du Labo D1 : retenus sur les graines du
  // Labo ET sur 10 + 10 graines jamais vues (sélection anti-sur-apprentissage), puis contrôlés sur 10 graines neuves.
  // Rapport complet : AUDIT_NIGHT_REPORT.md, section 3.
  { module: "Hybrides Gen-3", slug: "h3-crowding-calibre", gen: "Gen-3", parents: ["Funding-OI Crowding Fade", "GJR-GARCH · Couverture de crise"], bp: {"name": "Hybride 1 · Crowding Fade calibré", "thesis": "Parent Funding-OI Crowding Fade (314 trades, survie 100 %) : score de crowding funding / momentum / ATR, filtre de régime de tendance longue et ratio objectif / stop ATR affiné.", "universe": ["BTC", "ETH", "SOL", "XRP", "DOGE", "kPEPE", "HYPE", "LINK", "AAVE", "ENA", "SUI", "WLD", "ADA", "ZEC", "TAO"], "side": "short", "horizon_hours": 48, "blocks": [{"type": "linear_ml_score", "weight": 0.48, "params": {"intercept": 0.24, "features": ["funding", "momentum", "atr_pct"], "coefs": [-1.3, 0.66, 0.38]}}, {"type": "volatility_regime", "weight": 0.3, "params": {"lookback": 50, "max_atr_pct": 0.041}}, {"type": "momentum", "weight": 0.19, "params": {"lookback": 48}}, {"type": "bollinger_zscore", "weight": -0.04, "params": {"period": 20, "z": 2}}], "entry": {"score_above": 0.3}, "exit": {"stop_atr": 2.7, "take_profit_atr": 6, "max_hold_hours": 96}} },
  { module: "Hybrides Gen-3", slug: "h3-pm-mean-reversion", gen: "Gen-3", parents: ["Mean reversion des cotes Polymarket BTC/ETH", "Cône · Cotes extrêmes"], bp: {"name": "Hybride 2 · Retour à la moyenne des cotes", "thesis": "Spécialiste Polymarket : fade des sur-réactions de cote sur 2 à 24 h, seulement entre 0,15 et 0,85 et hors volatilité extrême ; sortie rapide au retour à la moyenne.", "universe": ["ALL_PM"], "side": "both", "horizon_hours": 24, "blocks": [{"type": "polymarket_edge", "weight": -0.55, "params": {"min_move": 0.099}}, {"type": "bollinger_zscore", "weight": 0.53, "params": {"period": 12, "z": 2.27}}, {"type": "rsi", "weight": 0.43, "params": {"period": 14, "low": 35, "high": 70}}, {"type": "odds_band", "weight": 0.1, "params": {"min": 0.15, "max": 0.85}}, {"type": "volatility_regime", "weight": 0.1, "params": {"lookback": 12, "max_atr_pct": 0.059}}], "entry": {"score_above": 0.39}, "exit": {"stop_atr": 1.3, "take_profit_atr": 1.9, "max_hold_hours": 6}} },
  { module: "Hybrides Gen-3", slug: "h3-funding-compression", gen: "Gen-3", parents: ["Predicted-Funding Carry with OI Liquidity Gate", "GJR-GARCH · Choc asymétrique"], bp: {"name": "Hybride 3 · Portage funding et compression", "thesis": "Hyperliquid : extrêmes de funding lus avec la structure de volatilité (compression puis expansion ATR) ; stops serrés, durée courte, drawdown borné.", "universe": ["HL_CRYPTO"], "side": "both", "horizon_hours": 24, "blocks": [{"type": "linear_ml_score", "weight": 0.8, "params": {"intercept": 0.02, "features": ["funding", "atr_pct", "momentum"], "coefs": [-0.44, -0.3, -0.81]}}, {"type": "volatility_regime", "weight": 0.05, "params": {"lookback": 100, "max_atr_pct": 0.011}}, {"type": "atr_breakout", "weight": 0.63, "params": {"period": 14, "mult": 2.48}}], "entry": {"score_above": 0.44}, "exit": {"stop_atr": 3.7, "take_profit_atr": 3.9, "max_hold_hours": 36}} },
  // Project Chimera (02/12/2026) : lead-lag cross-venue (cote Polymarket liée contre momentum et funding du perp) et filtre
  // spectral (pas d'entrée au-delà de 80 % d'absorption systémique, taille ∝ 1 − absorption). Qualification soumise au
  // protocole 35 graines (synthetic_market.runProtocol35) en plus du verdict D1. Rapport : CHIMERA_BUILD_REPORT.md.
  { module: "Hybrides Gen-3", slug: "chimera-crossvenue-spectral", gen: "Gen-3", protocol: "35", parents: ["Contagion · Lead-lag Polymarket", "Hybride 3 · Portage funding et compression"], bp: {"name": "Gen-3 · Lead-lag cross-venue & filtre spectral", "thesis": "Divergence entre le mouvement de probabilité implicite (cote Polymarket liée) et la dynamique du perp et de son funding : on suit la cote quand le perp n'a pas encore réagi, seulement hors absorption systémique extrême, taille inversement proportionnelle à l'absorption.", "universe": ["ALL_HL"], "side": "both", "horizon_hours": 24, "blocks": [{"type": "linear_ml_score", "weight": 0.43, "params": {"intercept": 0, "features": ["pm_move", "momentum", "funding"], "coefs": [2.78, -1.47, 0.12]}}, {"type": "polymarket_edge", "weight": 0.55, "params": {"min_move": 0.077}}, {"type": "spectral_gate", "weight": 0.1, "params": {"max_absorption": 0.8}}, {"type": "volatility_regime", "weight": 0.1, "params": {"lookback": 50, "max_atr_pct": 0.052}}], "entry": {"score_above": 0.44}, "exit": {"stop_atr": 3, "take_profit_atr": 3.8, "max_hold_hours": 24}} },
  // Project Dionysos (02/12/2026) : prototype Gen-4. Retour à la moyenne (z-score de Bollinger, RSI, fade du momentum court)
  // réservé aux régimes cristallins (porte de Hurst ≤ 0,40) et aux poussées d'information (température 1,05 à 2,73).
  // Ablation : sans la porte de Hurst, PF hors Labo 0,95 et survie 90 % ; avec, 1,365 et 100 %. Protocole 35 graines exigé.
  { module: "Hybrides Gen-3", slug: "dionysos-phase-fade", gen: "Gen-4", protocol: "35", parents: ["Facteurs cachés · Résidu", "Cône de volatilité · Excès"], bp: {"name": "Dionysos · Hurst-Entropy Phase Transition Fade", "thesis": "Retour à la moyenne réservé aux régimes cristallins (Hurst bas) et aux poussées d'information (température haute) : on fade la transition de phase quand la mémoire du marché est anti-persistante.", "universe": ["HL_CRYPTO"], "side": "both", "horizon_hours": 24, "blocks": [{"type": "bollinger_zscore", "weight": 0.63, "params": {"period": 36, "z": 1.75}}, {"type": "rsi", "weight": 0.56, "params": {"period": 6, "low": 30, "high": 75}}, {"type": "hurst_gate", "weight": 0.1, "params": {"min": 0, "max": 0.4}}, {"type": "entropy_gate", "weight": 0.1, "params": {"min_temp": 1.05, "max_temp": 2.73}}, {"type": "momentum", "weight": -0.33, "params": {"lookback": 6}}], "entry": {"score_above": 0.43}, "exit": {"stop_atr": 2.8, "take_profit_atr": 2.8, "max_hold_hours": 36}} },
  // Gène LevyPathLeadLag (04/12/2026, lib/math/path_signature.mjs) : aire signée de Lévy entre le déséquilibre du carnet L2
  // (à défaut la cote Polymarket liée) et les rendements horaires ; on suit le flux seulement quand il MÈNE le prix sur
  // 168 h (score ≥ 0,15). Réglage choisi sur les 5 graines du Labo parmi 96 (médiane PF 1,12, lookback 168 h en tête
  // partout), puis protocole 35 graines : PF hors Labo 1,362 (2 996 trades), DD max 5,5 %, survie 100 %. Ablation sans la
  // porte de Lévy : PF 1,343 mais 7 011 trades et DD 7,4 % — la porte filtre surtout le bruit. Rapport :
  // docs/ALPHA_RESEARCH_BLUEPRINT.md.
  { module: "Signature de chemin (Lévy)", slug: "levy-path-leadlag", gen: "Gen-3", protocol: "35", parents: ["Contagion · Lead-lag Polymarket", "Gen-3 · Lead-lag cross-venue & filtre spectral"], bp: {"name": "LevyPathLeadLag · Aire de Lévy L2", "thesis": "Aire signée de Lévy (signature d'ordre 2) entre le flux du carnet L2 et le prix : on suit le déséquilibre acheteur / vendeur uniquement quand il précède le prix sur la dernière semaine.", "universe": ["BTC", "ETH", "SOL", "HYPE"], "side": "both", "horizon_hours": 12, "blocks": [{"type": "levy_leadlag", "weight": 0.8, "params": {"lookback": 168, "window": 4, "min_score": 0.15, "horizon": 2}}, {"type": "volatility_regime", "weight": 0.1, "params": {"lookback": 50, "max_atr_pct": 0.05}}], "entry": {"score_above": 0.4}, "exit": {"stop_atr": 2, "take_profit_atr": 3, "max_hold_hours": 12}} },
]);

// Entrées de bibliothèque prêtes pour admitBlueprints (identifiants stables : une équipe n'est admise qu'une fois).
// interest 99 : admises en tête au premier cycle (12 places sur les 15 du jour), pour une ligue complète tout de suite.
export function quantVaultLibrary(now = Date.now(), { interest = 99 } = {}) {
  return QUANT_VAULT_TEAMS.map(({ module, slug, bp, gen, parents, protocol }) => {
    const v = validateBlueprint(bp);
    if (!v.ok) throw new Error(`Quant Vault ${slug} : ${v.errors.join(" ; ")}`);
    return { id: `vault-${slug}`, name: bp.name, family: inferFamily(bp), ...(gen ? { gen, parents } : {}), ...(protocol ? { protocol } : {}), status: "En attente D1", createdAt: new Date(now).toISOString(), interest,
      source: { src: "vault", badge: `Quant Vault · ${module}`, author: "0xHarpoon", url: null, excerpt: bp.thesis }, blueprint: v.value };
  });
}
