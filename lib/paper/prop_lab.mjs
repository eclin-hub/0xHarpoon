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
const agg = () => ({ pass: 0, breach: 0, unfinished: 0, pnl: 0, fees: 0, commissions: 0, external: 0, externalCost: 0, compared: 0, delta: 0, deltaSquare: 0, payoutHits: 0, payoutUsd: 0, accountsFunded: 0, accountFirstPayouts: 0, fundedExternal: 0, fundedExternalCost: 0 });
const num = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;

/** Synthetic illustrations only. No actual provider, payout distribution or executable hedge is modelled. */
export function runPropLab({
  paths = 512, days = 60, seed = 203, fee = 70, commissionBps = 4,
  policy = "unknown", initial = 25000, volatility = .012, drift = 0,
  evaluation = {}, funded = false, namedProfile = null
} = {}) {
  if (!Number.isInteger(paths) || !num(paths, 2, 100000) || !Number.isInteger(days) || !num(days, 2, 366)
      || paths * days > 1e7 || !Number.isInteger(seed) || !num(seed, 0, 0xffffffff)
      || !num(initial, 1, 1e9) || !num(fee, 0, 1e7) || !num(commissionBps, 0, 1000)
      || !num(volatility, 0, .2) || !num(drift, -.05, .05)
      || typeof funded !== "boolean" || !["unknown", "hypothetical-permits", "prohibits"].includes(policy)) throw new RangeError("Invalid lab parameters");
  const opts = { target: .05, buffer: .04, floor: "eod-trailing", ...evaluation };
  let exposureFactor = 1, profileReport = null;
  if (namedProfile !== null) {
    if (typeof namedProfile !== "object" || Array.isArray(namedProfile)
        || typeof namedProfile.id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(namedProfile.id)
        || !num(namedProfile.requestedEquivalentUnits, Number.MIN_VALUE, 1e6)
        || !(namedProfile.maxOpenEquivalentUnits === null || num(namedProfile.maxOpenEquivalentUnits, 0, 1e6))
        || !(namedProfile.dailySessionLockFraction == null || num(namedProfile.dailySessionLockFraction, Number.MIN_VALUE, 1))) throw new RangeError("Invalid named profile exposure proxy");
    const { id, requestedEquivalentUnits, maxOpenEquivalentUnits, dailySessionLockFraction = null } = namedProfile;
    const capVerified = maxOpenEquivalentUnits !== null;
    exposureFactor = capVerified ? Math.min(1, maxOpenEquivalentUnits / requestedEquivalentUnits) : 1;
    profileReport = { id, requestedEquivalentUnits, maxOpenEquivalentUnits, exposureFactor,
      simulatedOpenEquivalentUnits: capVerified ? Math.min(requestedEquivalentUnits, maxOpenEquivalentUnits) : requestedEquivalentUnits,
      capStatus: capVerified ? "specified-proxy" : "unverified-not-applied",
      dailySessionLockFraction, dailySessionLockStatus: dailySessionLockFraction === null ? "not-configured" : "specified-not-modelled-from-sampled-data",
      fundedRequestedButNotModelled: funded, unit: "synthetic-equivalent-units" };
    funded = false;
  }
  const enabled = namedProfile === null && policy === "hypothetical-permits";
  const totals = Object.fromEntries(IDS.map(id => [id, agg()]));
  const draw = random(seed), fundedDraw = random((seed ^ 0xf1a9c25d) >>> 0), cost = initial * commissionBps / 1e4;
  for (let k = 0; k < paths; k++) {
    const tape = Array.from({ length: days }, () => initial * (drift + volatility * gas(draw)));
    const build = (direction, market = tape, rules = opts, offset = 0) => {
      let equity = initial, costs = 0;
      const trace = [[START + offset * DAY, equity]], ledgers = [{ costs, gross: 0 }];
      for (let i = 0, gross = 0; i < market.length; i++) {
        const weight = direction(i + offset) * exposureFactor;
        gross += weight * market[i];
        costs += Math.abs(weight) * cost;
        equity = initial + gross - costs;
        trace.push([START + (offset + i + 1) * DAY, equity]); ledgers.push({ costs, gross });
      }
      const result = evaluatePropPath(trace, rules), ledger = ledgers[result.samplesObserved - 1];
      return { result, direction, ...ledger };
    };
    const base = build(() => 1);
    const timing = build(i => i % 2 === 0 ? 1 : 0);
    const timeline = funded ? [...tape, ...Array.from({ length: 20 }, () => initial * (drift + volatility * gas(fundedDraw)))] : null;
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
      if (timeline && win) {
        let anyPayout = false;
        for (const account of results) {
          if (account.result.status !== "passed") continue;
          row.accountsFunded++;
          // Sample index 1 represents tape index 0. Start at the following return.
          const offset = account.result.samplesObserved - 1;
          const stage = build(account.direction, timeline.slice(offset, offset + 20),
            { target: .04, buffer: .04, floor: "fixed" }, offset);
          if (id === "cash-hedge") {
            row.fundedExternal += -stage.gross - stage.costs;
            row.fundedExternalCost += stage.costs;
          }
          if (stage.result.status === "passed") {
            anyPayout = true;
            row.accountFirstPayouts++;
            row.payoutUsd += .8 * stage.result.pnl;
          }
        }
        if (anyPayout) row.payoutHits++;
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
      status: active ? "simulated" : "blocked", blockedReason: active ? null : profileReport ? "named-profile-combination-not-modelled" : policy === "prohibits" ? "policy-prohibits" : "permission-unverified",
      passRate: active ? a.pass / paths : null, counts: active ? { passed: a.pass, breached: a.breach, unfinished: a.unfinished } : null,
      meanTerminalNetPnl: active ? a.pnl / paths : null,
      meanEvaluationFee: active ? a.fees / paths : null,
      meanAccountCommissions: active ? a.commissions / paths : null,
      meanExternalHedgePnl: active && id === "cash-hedge" ? a.external / paths : null,
      meanExternalHedgeCost: active && id === "cash-hedge" ? a.externalCost / paths : null,
      meanPreFundingExternalCashFlow: active ? (a.external - a.fees) / paths : null,
      fundedPayout: funded && active ? {
        observations: a.pass, firstPayouts: a.payoutHits, accountsFunded: a.accountsFunded, accountFirstPayouts: a.accountFirstPayouts,
        probabilityGivenAccountPass: a.accountsFunded ? a.accountFirstPayouts / a.accountsFunded : null, probabilityPerEvaluation: a.payoutHits / paths,
        probabilityGivenPass: a.pass ? a.payoutHits / a.pass : null,
        meanUsdPerEvaluation: a.payoutUsd / paths
      } : null,
      combinedEconomics: funded && active ? {
        meanNetUsdPerEvaluation: (a.payoutUsd + a.external + a.fundedExternal - a.fees) / paths,
        meanFundedExternalHedgePnl: externalLeg ? a.fundedExternal / paths : null,
        meanFundedExternalHedgeCost: externalLeg ? a.fundedExternalCost / paths : null,
        cashFlowEquation: "hypothetical first payouts plus net external offset (if any) minus all initial evaluation fees"
      } : null };
  });
  const pairedComparisons = scenarios.slice(1).filter(s => s.status === "simulated").map(s => {
    const a = totals[s.id], delta = a.delta / paths;
    const standardError = Math.sqrt(Math.max(0, (a.deltaSquare - paths * delta * delta) / (paths - 1) / paths));
    return { against: "directional", id: s.id, passRateDelta: delta, standardError };
  });
  return { schemaVersion: 1, simulation: { synthetic: true, model: "iid-daily-Gaussian-dollar-shocks", seed, paths, days, initial, fee,
    commissionBpsPerActiveDay: commissionBps, volatility, drift, policy, currency: "USD", paired: true, ...(profileReport ? { namedProfile: profileReport } : {}) },
    evaluation: { ...opts, granularity: "observed-net-equity-samples", sessionBoundary: "UTC", payoutModel: funded ? "hypothetical-first-withdrawal-only" : "not-modelled",
      fundedAssumptions: funded ? { eligibleScenarios: scenarios.filter(s => s.status === "simulated").map(s => s.id), freshAccount: true, maxDays: 20,
        targetFraction: .04, targetUsd: .04 * initial, fixedLossFraction: .04, traderShare: .8,
        extraContractFeesUsd: 0, refund: false, reset: false, market: "shared prospective timeline from the next day after each pass; alternating accounts keep non-overlapping global parity",
        tradingCommission: "same as evaluation per active day; already netted in funded PnL" } : null,
      pairSuccessDefinition: "at-least-one-evaluation-passes; two fees and independent stopping on shared tape",
      externalOffset: "hypothetical-only; same magnitude opposite gross mark with same prorated daily cost; no execution or provider validation",
      accountPnl: "simulated account marks, not withdrawable; excluded from pre-funding cash flow",
      ...(profileReport ? { namedProfileLimitations: "Cap scales synthetic exposure and model commission before every step. Synthetic equivalent units are not live order size, margin, liquidity, scaling rules, or executable contract lots. UTC last-observed marks are not provider exchange sessions or intraday breach checks. Unknown caps are not applied, not treated as provider permission. Session lock-outs are disclosed but not simulated because daily samples cannot time the remainder of an intraday session; no guaranteed floor fill is inferred. No funded payout or combinations modelled for named providers." } : {}) }, scenarios, pairedComparisons };
}
