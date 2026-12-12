// Verdict après coûts d'une poche : la seule règle de décision D2 → D3 → D2, calculée à chaque cycle horaire des ligues et
// publiée dans paper/leagues.json (entry.verdict). Le navigateur se contente de l'afficher.
//
//   net par trade couvert = PnL net (frais et exécution déjà déduits par le simulateur) / capital du livre, en pb,
//   dans l'ordre de clôture ; porte séquentielle à tout instant (lib/sequential_gate.mjs), α = 0,05, a priori 250 pb si
//   plus de la moitié des trades couverts sont Polymarket, 100 pb sinon.
//   Montée en D3 : gain net certifié positif ET au moins 30 trades couverts.
//   Descente de D3 : perte nette certifiée (ou coupe-circuit de drawdown, appliqué par le moteur).
//
// Trade couvert : coûts journalisés (fees et exec, depuis le 11/12/2026), ou perp antérieur dont les coûts se déduisent
// exactement des paramètres du simulateur ; un trade Polymarket antérieur sans spread enregistré n'est pas couvert.
import { computeAnytimeNetSequence, estimateAdditionalTradesToCertify } from "../sequential_gate.mjs";
import { SIM } from "./blueprint_eval.mjs";

export const VERDICT_CFG = Object.freeze({ alpha: 0.05, minTrades: 30, priorStdPerpBp: 100, priorStdPolymarketBp: 250, maxTotalTrades: 20000 });

const DAY = 864e5;
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : null);
const isPm = (t) => /^PM/.test(String(t?.T)) || t?.token != null;
const closeT = (t) => (Number.isFinite(t?.tClose) ? t.tClose : Date.parse(t?.closedAt) || null);
const openT = (t) => (Number.isFinite(t?.tOpen) ? t.tOpen : Date.parse(t?.openedAt ?? t?.at) || null);

// coûts d'un trade : journalisés, sinon reconstitués pour un perp à partir du simulateur, sinon null (non couvert)
export function tradeCost(t, sim = SIM) {
  if (Number.isFinite(t?.fees) && Number.isFinite(t?.exec)) return { fees: t.fees, exec: t.exec, src: "journal" };
  if (isPm(t) || !Number.isFinite(t?.pnl) || !(t.entry > 0) || !(t.exit > 0)) return null;
  const dir = t.side === "short" ? -1 : 1, f = sim.fee, s = sim.slippage;
  const qty = Number.isFinite(t.qty) ? t.qty : t.pnl / (dir * (t.exit - t.entry) - f * (t.entry + t.exit));
  if (!(qty > 0) || !Number.isFinite(qty)) return null;
  const fees = Number.isFinite(t.fees) ? t.fees : f * qty * (t.entry + t.exit);
  const exec = qty * (Math.abs(t.entry - t.entry / (1 + dir * s)) + Math.abs(t.exit / (1 - dir * s) - t.exit));
  return { fees, exec, src: "estimé" };
}

// covered(t) → { fees, exec } | null ; par défaut tradeCost. La ligue météo Zephyr passe ses trades exécutés au prix du
// carnet (coût déjà dans le prix payé) avec fees = exec = null.
export function pocketVerdict(trades, { capital = 10_000, covered = tradeCost, cfg = VERDICT_CFG } = {}) {
  const all = Array.isArray(trades) ? trades : [];
  const cov = all.map((t, i) => ({ t, c: Number.isFinite(t?.pnl) ? covered(t) : null, i })).filter((x) => x.c)
    .sort((a, b) => (closeT(a.t) ?? 0) - (closeT(b.t) ?? 0) || a.i - b.i);
  const n = cov.length, pm = cov.filter((x) => isPm(x.t)).length;
  const priorStd = n && pm * 2 > n ? cfg.priorStdPolymarketBp : cfg.priorStdPerpBp;
  const s = computeAnytimeNetSequence(cov.map((x) => (x.t.pnl / capital) * 1e4), { alpha: cfg.alpha, priorStd, minTrades: 5 });
  const k = s.n >= 5 ? estimateAdditionalTradesToCertify({ currentN: s.n, meanNet: s.meanNet, perTradeStd: s.sampleStd, alpha: cfg.alpha, priorStd, maxTotalTrades: cfg.maxTotalTrades }) : null;
  const t0 = Math.min(...all.map(openT).filter(Number.isFinite)), t1 = Math.max(...all.map(closeT).filter(Number.isFinite));
  const perDay = t1 > t0 ? all.length / ((t1 - t0) / DAY) : null;
  const days = k?.reachable && perDay > 0 ? Math.ceil(k.nRemaining / perDay) : null;
  const sum = (f) => cov.reduce((a, x) => a + f(x), 0), known = cov.every((x) => Number.isFinite(x.c.fees) && Number.isFinite(x.c.exec));
  const promotable = s.certifiedPositive && n >= cfg.minTrades, demote = s.certifiedNegative;

  let text, tone;
  if (promotable) [text, tone] = ["gagne après coûts (prouvé)", "up"];
  else if (s.certifiedPositive) [text, tone] = [`gain prouvé, en attente de ${cfg.minTrades} trades (${n} / ${cfg.minTrades})`, "cyan"];
  else if (demote) [text, tone] = ["perd après coûts (prouvé)", "down"];
  else if (s.status === "ECHANTILLON_INSUFFISANT") [text, tone] = [`trop tôt : ${n} trade${n > 1 ? "s" : ""} avec coûts`, "muted"];
  else if (!k?.reachable) [text, tone] = [`indiscernable de zéro, même à ${cfg.maxTotalTrades.toLocaleString("fr-FR")} trades`, "muted"];
  else [text, tone] = [`pas encore prouvé : ~${k.nRemaining.toLocaleString("fr-FR")} trades${days != null ? ` (≈ ${days > 365 ? "plus d'un an" : days + " j"})` : ""} pour confirmer ${k.direction === "POSITIF" ? "le gain" : "la perte"}`, "muted"];

  return { n, trades: all.length, priorStdBp: priorStd, status: s.status, meanNetBp: r4(s.meanNet), csLowBp: r4(s.csLow), csHighBp: r4(s.csHigh), eValueZero: r4(s.eValueZero),
    promotable, demote, tradesToCertify: k?.nRemaining ?? null, perDay: r4(perDay), daysToCertify: days,
    netUsd: r4(sum((x) => x.t.pnl)), feesUsd: known ? r4(sum((x) => x.c.fees)) : null, execUsd: known ? r4(sum((x) => x.c.exec)) : null, text, tone };
}
