import { evaluatePropPath } from "./prop_eval_research.mjs";

const START = Date.UTC(2020, 0, 1);
const DAY = 86_400_000;
const IDS = ["directional", "alternate-timing", "cash-hedge", "paired-evaluations", "paired-alternating"];
function random(seed) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let z = Math.imul(x ^ (x >>> 15), x | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}
const gas = draw => Math.sqrt(-2 * Math.log(Math.max(Number.EPSILON, draw()))) * Math.cos(2 * Math.PI * draw());
const agg = () => ({ pass: 0, breach: 0, unfinished: 0, pnl: 0, fees: 0, commissions: 0, external: 0, externalCost: 0, compared: 0, delta: 0, deltaSquare: 0, payoutHits: 0, payoutUsd: 0 });
const num = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;

/** Synthetic illustrations only. No actual provider, payout distribution or executable hedge is modelled. */
export function runPropLab({
  paths = 512, days = 60, seed = 203, fee = 70, commissionBps = 4,
  policy = "unknown", initial = 25000, volatility = .012, drift = 0,
  evaluation = {}, funded = false
} = {}) {
  if (!Number.isInteger(paths) || !num(paths, 2, 100000) || !Number.isInteger(days) || !num(days, 2, 366)
      || paths * days > 1e7 || !Number.isInteger(seed) || !num(seed, 0, 0xffffffff)
      || !num(initial, 1, 1e9) || !num(fee, 0, 1e7) || !num(commissionBps, 0, 1000)
      || !num(volatility, 0, .2) || !num(drift, -.05, .05)
      || typeof funded !== "boolean" || !["unknown", "hypothetical-permits", "prohibits"].includes(policy)) throw new RangeError("Invalid lab parameters");
  const opts = { target: .05, buffer: .04, floor: "eod-trailing", ...evaluation };
  const enabled = policy === "hypothetical-permits";
  const totals = Object.fromEntries(IDS.map(id => [id, agg()]));
  const draw = random(seed), fundedDraw = random((seed ^ 0xf1a9c25d) >>> 0), cost = initial * commissionBps / 1e4;
  for (let k = 0; k < paths; k++) {
    const tape = Array.from({ length: days }, () => initial * (drift + volatility * gas(draw)));
    const build = (direction, market = tape, rules = opts) => {
      let equity = initial, costs = 0;
      const trace = [[START, equity]], ledgers = [{ costs, gross: 0 }];
      for (let i = 0, gross = 0; i < market.length; i++) {
        const weight = direction(i);
        gross += weight * market[i];
        costs += Math.abs(weight) * cost;
        equity = initial + gross - costs;
        trace.push([START + (i + 1) * DAY, equity]); ledgers.push({ costs, gross });
      }
      const result = evaluatePropPath(trace, rules), ledger = ledgers[result.samplesObserved - 1];
      return { result, ...ledger };
    };
    const base = build(() => 1);
    const timing = build(i => i % 2 === 0 ? 1 : 0);
    const fundedTape = funded ? Array.from({ length: 20 }, () => initial * (drift + volatility * gas(fundedDraw))) : null;
    const inverse = enabled ? build(() => -1) : null;
    const alternateInverse = enabled ? build(i => i % 2 === 1 ? -1 : 0) : null;
    const pass0 = Number(base.result.status === "passed");
    for (const [id, first, second] of [["directional",base,null],["alternate-timing",timing,null],
      ...(enabled ? [["cash-hedge",base,null],["paired-evaluations",base,inverse],["paired-alternating",timing,alternateInverse]] : [])]) {
      const row = totals[id], results = second ? [first, second] : [first];
      const win = results.some(x => x.result.status === "passed");
      if (win) row.pass++;
      else if (results.every(x => x.result.status === "breached")) row.breach++;
      else row.unfinished++;
      row.pnl += results.reduce((s, x) => s + x.result.pnl, 0);
      row.commissions += results.reduce((s, x) => s + x.costs, 0);
      row.fees += results.length * fee;
      if (fundedTape && (id === "directional" || id === "alternate-timing") && win) {
        const direction = id === "directional" ? () => 1 : i => i % 2 === 0 ? 1 : 0;
        const secondStage = build(direction, fundedTape, { target: .04, buffer: .04, floor: "fixed" });
        if (secondStage.result.status === "passed") {
          row.payoutHits++;
          row.payoutUsd += .8 * secondStage.result.pnl;
        }
      }
      if (id === "cash-hedge") { row.external += -first.gross - first.costs; row.externalCost += first.costs; }
      const delta = Number(win) - pass0;
      row.compared++; row.delta += delta; row.deltaSquare += delta * delta;
    }
  }
  const scenarios = IDS.map(id => {
    const a = totals[id], active = a.compared > 0;
    const accountCount = id.startsWith("paired-") ? 2 : 1;
    const externalLeg = id === "cash-hedge";
    return { id, requirements: { accountCount, simulatedStartingCapitalUsd: accountCount * initial,
      assumedEvaluationFeesUsd: accountCount * fee, externalLeg, externalRequiredCapitalUsd: null,
      genericPermissionRequired: externalLeg || accountCount === 2,
      measures: ["evaluation-passage", "simulated-account-net-pnl", "evaluation-fees", ...(externalLeg ? ["hypothetical-external-leg-net-pnl"] : [])] },
      status: active ? "simulated" : "blocked", blockedReason: active ? null : policy === "prohibits" ? "policy-prohibits" : "permission-unverified",
      passRate: active ? a.pass / paths : null, counts: active ? { passed: a.pass, breached: a.breach, unfinished: a.unfinished } : null,
      meanTerminalNetPnl: active ? a.pnl / paths : null,
      meanEvaluationFee: active ? a.fees / paths : null,
      meanAccountCommissions: active ? a.commissions / paths : null,
      meanExternalHedgePnl: active && id === "cash-hedge" ? a.external / paths : null,
      meanExternalHedgeCost: active && id === "cash-hedge" ? a.externalCost / paths : null,
      meanPreFundingExternalCashFlow: active ? (a.external - a.fees) / paths : null,
      fundedPayout: funded && (id === "directional" || id === "alternate-timing") ? {
        observations: a.pass, firstPayouts: a.payoutHits, probabilityPerEvaluation: a.payoutHits / paths,
        probabilityGivenPass: a.pass ? a.payoutHits / a.pass : null,
        meanUsdPerEvaluation: a.payoutUsd / paths
      } : null,
      combinedEconomics: funded && (id === "directional" || id === "alternate-timing") ? {
        meanNetUsdPerEvaluation: (a.payoutUsd - a.fees) / paths,
        cashFlowEquation: "first hypothetical payout minus initial evaluation fee"
      } : null };
  });
  const pairedComparisons = scenarios.slice(1).filter(s => s.status === "simulated").map(s => {
    const a = totals[s.id], delta = a.delta / paths;
    const standardError = Math.sqrt(Math.max(0, (a.deltaSquare - paths * delta * delta) / (paths - 1) / paths));
    return { against: "directional", id: s.id, passRateDelta: delta, standardError };
  });
  return { schemaVersion: 1, simulation: { synthetic: true, model: "iid-daily-Gaussian-dollar-shocks", seed, paths, days, initial, fee,
    commissionBpsPerActiveDay: commissionBps, volatility, drift, policy, currency: "USD", paired: true },
    evaluation: { ...opts, granularity: "observed-net-equity-samples", sessionBoundary: "UTC", payoutModel: funded ? "hypothetical-first-withdrawal-only" : "not-modelled",
      fundedAssumptions: funded ? { eligibleScenarios: ["directional", "alternate-timing"], freshAccount: true, maxDays: 20,
        targetFraction: .04, targetUsd: .04 * initial, fixedLossFraction: .04, traderShare: .8,
        extraContractFeesUsd: 0, refund: false, reset: false, market: "independent future paired synthetic shocks",
        tradingCommission: "same as evaluation per active day; already netted in funded PnL" } : null,
      pairSuccessDefinition: "at-least-one-evaluation-passes; two fees and independent stopping on shared tape",
      externalOffset: "hypothetical-only; same magnitude opposite gross mark with same prorated daily cost; no execution or provider validation",
      accountPnl: "simulated account marks, not withdrawable; excluded from pre-funding cash flow" }, scenarios, pairedComparisons };
}
