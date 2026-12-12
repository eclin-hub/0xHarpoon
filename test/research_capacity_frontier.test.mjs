// Banc frontière de capacité sur un cache synthétique (--offline) : forme du rapport, strates, découpage, reproductibilité.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { HL_BASE_FUNDING } from "../lib/capacity_frontier.mjs";

const H = 3600e3, DAY = 86400e3, AT = Date.UTC(2026, 11, 12, 12), DAYS = 40, START = AT - DAYS * DAY;
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// 5 perps très liquides, 3 intermédiaires, 3 creux ; excès de funding plantés tous les 4 jours, dégonflés 3 h plus tard
const COINS = [["AAA", 2e9], ["BBB", 1e9], ["CCC", 6e8], ["DDD", 4e8], ["EEE", 3e8], ["MID1", 4e7], ["MID2", 2.5e7], ["MID3", 1.5e7], ["LOW1", 2e6], ["LOW2", 8e5], ["LOW3", 3e5]];

function makeCache(dir) {
  mkdirSync(join(dir, "coins"), { recursive: true });
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ at: AT, eurusd: 1.1, coins: COINS.map(([coin, v]) => ({ coin, delisted: false, dayNtlVlm: v })) }));
  writeFileSync(join(dir, "books.json"), JSON.stringify(Object.fromEntries(COINS.map(([c], i) => [c, i < 8 ? 0.0002 : 0.004]))));
  COINS.forEach(([coin, vDay], k) => {
    const u = rng(k + 1), candles = [], funding = [];
    let p = 100;
    for (let t = START; t < AT; t += H) {
      p *= Math.exp((u() - 0.5) * 0.02 * (k < 5 ? 1 : 2));
      candles.push([t, p, vDay / 24 / p]);
      const h = Math.round((t - START) / H), phase = (h + 7 * k) % 96;
      funding.push([t + H + 7, phase >= 30 && phase < 34 ? 8 * HL_BASE_FUNDING * (k % 2 ? 1 : -1) : HL_BASE_FUNDING]);
    }
    writeFileSync(join(dir, "coins", coin + ".json"), JSON.stringify({ coin, start: START, end: Math.floor(AT / H) * H, candles, funding }));
  });
}

test("banc hors ligne : strates, découpage chronologique, coûts croissants vers la queue, verdict et reproductibilité", () => {
  const dir = mkdtempSync(join(tmpdir(), "capfront-"));
  try {
    makeCache(dir);
    const run = (out) => execFileSync(process.execPath, ["scripts/research_capacity_frontier.mjs", "--offline", `--days=${DAYS}`, `--cache=${dir}`, `--out=${out}`], { encoding: "utf8" });
    const o1 = join(dir, "r1.json"), o2 = join(dir, "r2.json");
    const stdout = run(o1); run(o2);
    const r = JSON.parse(readFileSync(o1, "utf8")), r2 = JSON.parse(readFileSync(o2, "utf8"));
    assert.match(stdout, /verdict : (PROMOUVOIR EN D1|EN OBSERVATION|REJETER)/);
    assert.equal(r.apiCalls, 0); assert.equal(r.universe.perps, 11); assert.equal(r.ticket.usd, 1100);
    assert.deepEqual(r.universe.stratumDaysMean, { top5: 5, midFrontier: 3, illiquidTail: 3 });
    for (const k of ["top5", "midFrontier", "illiquidTail"]) for (const p of ["inSample", "oos"]) assert.ok(r.result[p][k].n > 0, `${p} ${k}`);
    assert.ok(r.trades.every((t) => t.oos === (t.t >= Date.parse(r.window.cut + "Z"))));
    assert.ok(r.trades.every((t) => (t.stratum === "top5") === (t.rank <= 5)));
    assert.ok(r.result.oos.top5.meanCost < r.result.oos.midFrontier.meanCost && r.result.oos.midFrontier.meanCost < r.result.oos.illiquidTail.meanCost);
    assert.ok(r.trades.every((t) => Math.abs(t.net - (t.gross - t.cost)) < 1e-5));
    assert.equal(r.signal.oiProxy.includes("funding"), true);
    const strip = (x) => JSON.stringify({ ...x, generatedAt: 0, ms: 0 });
    assert.equal(strip(r), strip(r2));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
