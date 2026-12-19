// Offline research only. EOD = last supplied observation of each UTC day.
const DAY = 86_400_000;
const finite = Number.isFinite;
export function evaluatePropPath(samples, options = {}) {
  const { target = .05, buffer = .04, floor = "fixed", trailingCap = null, dailyLoss = null, consistency = null, minWinningDays = 0, dailyLossBasis = "initial" } = options;
  if (Object.keys(options).some(k => !["target","buffer","floor","trailingCap","dailyLoss","consistency","minWinningDays","dailyLossBasis"].includes(k))) throw new RangeError("Unsupported evaluation option");
  if (!(finite(target) && target > 0 && finite(buffer) && buffer > 0 && buffer <= 1)
      || !["fixed","eod-trailing"].includes(floor)
      || !(trailingCap === null || (floor === "eod-trailing" && finite(trailingCap) && trailingCap >= -buffer))
      || !(dailyLoss === null || (finite(dailyLoss) && dailyLoss > 0 && dailyLoss <= 1))
      || !["initial","session-start"].includes(dailyLossBasis)
      || !(Number.isInteger(minWinningDays) && minWinningDays >= 0 && minWinningDays <= 366)
      || !(consistency === null || (finite(consistency) && consistency > 0 && consistency <= 1))) throw new RangeError("Invalid evaluation options");
  if (!Array.isArray(samples) || !samples.length) throw new RangeError("Equity samples required");
  let previousTime = -Infinity;
  for (const s of samples) {
    if (!Array.isArray(s) || s.length !== 2 || !Number.isSafeInteger(s[0]) || Math.abs(s[0]) > 8.64e15 || s[0] <= previousTime || !finite(s[1])) throw new RangeError("Expected strictly increasing UTC milliseconds and finite net equity");
    previousTime = s[0];
  }
  const [startTime, initial] = samples[0];
  if (!(initial > 0)) throw new RangeError("Initial equity must be positive");
  let day = Math.floor(startTime / DAY), dayStart = initial, prev = initial;
  let watermark = initial, lossFloor = initial * (1 - buffer), completedBest = 0, winningDays = 0, result;
  for (let i = 0; i < samples.length; i++) {
    const [at, equity] = samples[i], nextDay = Math.floor(at / DAY);
    if (nextDay !== day) {
      completedBest = Math.max(completedBest, prev - dayStart);
      if (prev > dayStart) winningDays++;
      watermark = Math.max(watermark, prev);
      if (floor === "eod-trailing") {
        const cap = trailingCap === null ? Infinity : initial * (1 + trailingCap);
        lossFloor = Math.max(lossFloor, Math.min(cap, watermark - initial * buffer));
      }
      day = nextDay;
      dayStart = prev;
    }
    const pnl = equity - initial, dailyPnl = equity - dayStart, bestDay = Math.max(completedBest, dailyPnl, 0);
    const effectiveTarget = Math.max(initial * target, consistency === null ? 0 : bestDay / consistency);
    const eps = 8 * Number.EPSILON * Math.max(1, initial, Math.abs(equity), Math.abs(effectiveTarget));
    let status = "unfinished", reason = "end-of-samples";
    if (i > 0 && equity <= lossFloor + eps) { status = "breached"; reason = "drawdown-floor"; }
    else if (i > 0 && dailyLoss !== null && dailyPnl <= -(dailyLossBasis === "session-start" ? Math.max(0, dayStart) : initial) * dailyLoss + eps) { status = "breached"; reason = "utc-daily-loss"; }
    else if (i > 0 && pnl >= effectiveTarget - eps && winningDays >= minWinningDays) { status = "passed"; reason = "profit-target"; }
    result = { status, reason, at, equity, floor: lossFloor, pnl, effectiveTarget, bestDay, winningDays,
      samplesObserved: i + 1, granularity: "observed-net-equity-samples", sessionBoundary: "UTC" };
    if (status !== "unfinished") break;
    prev = equity;
  }
  return result;
}
export function comparePropFloors(samples, options = {}) {
  const { trailingCap = null, ...shared } = options;
  return { fixed: evaluatePropPath(samples, { ...shared, floor: "fixed" }),
    trailing: evaluatePropPath(samples, { ...shared, floor: "eod-trailing", trailingCap }) };
}
