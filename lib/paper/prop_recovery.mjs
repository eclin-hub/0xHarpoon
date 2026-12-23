// Prop Lab, diagnostic hors ligne : zone de récupération, géométrie des barrières et ré-échantillonnage. Synthétique seulement ;
// aucun fournisseur, aucun ordre, aucune interface. L'exemple 1 → 3 → 6 → 12 est un jouet, pas la stratégie d'un tiers.
import { evaluatePropPath } from "./prop_eval_research.mjs";

const DAY = 864e5;
export const LADDERS = Object.freeze({ none: Object.freeze([1]), capped: Object.freeze([1, 3]), full: Object.freeze([1, 3, 6, 12]) });

// Perte marquée au marché à chaque frontière contraire, en R (1 R = première taille × largeur de zone), avant d'ajouter la jambe
// suivante ; exposition brute et nette après chaque jambe. La dernière perte est celle de la clôture au plafond.
export function ladderTable(ladder) {
  let up = 0, down = 0;
  return ladder.map((lot, n) => { if (n % 2) down += lot; else up += lot; return { lot, gross: up + down, net: up - down, lossR: n % 2 ? down : up }; });
}
export const plannedLossR = (ladder) => ladderTable(ladder).at(-1).lossR;

// Un signal sur des prix observés p[from..to]. Première jambe au prix p[from], dans le sens dir ; zone de largeur Z derrière elle.
// Frontière contraire touchée : jambe inverse suivante, ou clôture si l'échelle est finie, si maxGross serait dépassé. Exécution au
// prix observé, jamais au niveau franchi. maxLoss ($) : clôture dès que la perte marquée l'atteint. cost : $ par lot et par côté.
// → { mtm : résultat net marqué à chaque pas (positions ouvertes et frais compris), pnl, legs, lots, reason, worst }
export function runSignal(p, { from = 0, to = p.length - 1, dir = 1, Z, K, ladder, unit = 1, cost = 0, maxGross = Infinity, maxLoss = Infinity }) {
  if (!(Z > 0 && K > 0 && unit > 0 && cost >= 0) || !ladder?.length || !(to > from)) throw new RangeError("Paramètres de zone invalides");
  let net = 0, gross = 0, basis = 0, fees = 0, legs = 0, lots = 0, reason = null, pnl = 0, worst = 0;
  const mtm = [];
  const add = (y) => { const s = legs % 2 ? -1 : 1, q = ladder[legs++] * unit; net += s * q; gross += q; basis += s * q * y; fees += q * cost; lots += q; };
  const mark = (y) => net * y - basis - fees;
  add(0); mtm.push(mark(0)); worst = mtm[0];
  for (let i = from + 1; i <= to; i++) {
    if (reason) { mtm.push(pnl); continue; }
    const y = dir * (p[i] - p[from]), adverse = net > 0 ? y <= -Z : y >= 0;
    if (net > 0 ? y >= K : y <= -Z - K) reason = "objectif";
    else if (mark(y) <= -maxLoss) reason = "arrêt de perte";
    else if (adverse) { if (legs < ladder.length && gross + ladder[legs] * unit <= maxGross) add(y); else reason = "plafond"; }
    if (!reason && i === to) reason = "fin de séance";
    if (reason) { fees += gross * cost; lots += gross; }
    pnl = mark(y); mtm.push(pnl); worst = Math.min(worst, pnl);
  }
  return { mtm, pnl, legs, lots, reason, worst };
}

// Creux maximal en $ : de l'équité (latent compris) et du solde (trades clos seulement). Le second cache le premier.
export function drawdowns(signals, initial) {
  let bal = initial, pe = initial, pb = initial, equity = 0, balance = 0;
  for (const s of signals) {
    for (const m of s.mtm) { const e = bal + m; pe = Math.max(pe, e); equity = Math.max(equity, pe - e); }
    bal += s.pnl; pb = Math.max(pb, bal); balance = Math.max(balance, pb - bal);
  }
  return { equity, balance };
}

/* ---------- géométrie, sans aucun avantage (prix martingale, pas infiniment petits) ---------- */
export const breakEvenWinRate = (risk, gain, cost = 0) => (risk + cost) / (risk + gain);
// passer +a avant −d. fixed : plancher fixe ; trailing : plancher suiveur continu ; capped : suiveur qui s'arrête au capital de départ
export function driftlessPass(a, d, floor = "fixed") {
  if (floor === "fixed") return d / (a + d);
  if (floor === "trailing" || a <= d) return Math.exp(-a / d);
  return Math.exp(-1) * (d / a);
}
export const atLeastOnce = (p, n) => 1 - (1 - p) ** n;

/* ---------- ré-échantillonnage par journées entières ---------- */
// kind : "chrono" (suite réelle à partir de start), "iid" (journées tirées une à une), nombre : blocs de n journées consécutives.
// Le même tirage sert à toutes les variantes : elles voient les mêmes journées.
export function dayOrder(kind, total, length, draw, start = 0) {
  if (!(length <= total)) throw new RangeError("Bande trop courte");
  if (kind === "chrono") return Array.from({ length }, (_, i) => start + i);
  const size = kind === "iid" ? 1 : kind, out = [];
  while (out.length < length) { const s = Math.floor(draw() * (total - size + 1)); for (let j = 0; j < size && out.length < length; j++) out.push(s + j); }
  return out;
}

export const LIFE = Object.freeze({ initial: 50_000, attempts: 4, attemptDays: 60, stageDays: 60, evaluation: Object.freeze({ target: 0.06, buffer: 0.04, floor: "eod-trailing", trailingCap: 0, consistency: 0.55 }),
  attemptFee: 49, activationFee: 149, payoutTarget: 0.04, payoutDays: 5, withdraw: 0.5, maxWithdraw: 5000, share: 0.9 });
// Conditions génériques d'un compte de 50 000 $ ; celles du compte financé sont hypothétiques, aucun fournisseur n'est reproduit.
// days[k] : résultats marqués dans la journée k, relatifs à son ouverture (dernier = résultat du jour). order : suite de journées.
// Tentatives à la suite sur cette même bande, puis compte financé hypothétique : deux retraits au plus, plancher au capital de départ
// après le premier. → { passes : [bool par tentative], funded, payouts : [net du partage], net : retraits moins tous les frais }
export function lifecycle(days, order, cfg = LIFE) {
  let at = 0;
  const run = (equity, options, limit) => {
    const samples = [[0, equity]]; let e = equity;
    for (let d = 0; d < limit && at + d < order.length; d++) { const m = days[order[at + d]]; m.forEach((x, i) => samples.push([(d + 1) * DAY + i, e + x])); e += m.at(-1); }
    const r = evaluatePropPath(samples, options);
    at += Math.max(1, Math.floor(r.at / DAY));   // la suite commence le lendemain
    return r;
  };
  const passes = [], payouts = []; let fees = 0, first = -1;
  for (let k = 0; k < cfg.attempts; k++) { fees += cfg.attemptFee; const r = run(cfg.initial, cfg.evaluation, cfg.attemptDays); passes.push(r.status === "passed"); if (r.status === "passed") { first = k; break; } }
  if (first >= 0) {
    fees += cfg.activationFee;
    let r = run(cfg.initial, { ...cfg.evaluation, target: cfg.payoutTarget, minWinningDays: cfg.payoutDays }, cfg.stageDays), e = r.equity;
    for (let n = 0; n < 2 && r.status === "passed"; n++) {
      const out = Math.min(cfg.maxWithdraw, (e - cfg.initial) * cfg.withdraw); payouts.push(out * cfg.share); e -= out;
      if (n === 0) { r = run(e, { target: (cfg.initial * cfg.payoutTarget) / e, buffer: 1 - cfg.initial / e, floor: "fixed", minWinningDays: cfg.payoutDays }, cfg.stageDays); e = r.equity; }
    }
  }
  return { passes, funded: first >= 0, payouts, net: payouts.reduce((a, b) => a + b, 0) - fees, fees };
}
