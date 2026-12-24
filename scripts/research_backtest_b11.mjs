// B1.1 : recalcule B1 à partir des réponses gardées. Aucun appel possible : ce script ne sait pas interroger un modèle. node scripts/research_backtest_b11.mjs [--write]
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { load, DIR } from "./research_ablation_data.mjs";
import { rng, scores } from "../lib/research/ablation.mjs";
import { cut } from "../lib/research/null_replay.mjs";
import { account, batches, calendar, DAY_BARS, outcome, permuted, sigma4h, SIZING } from "../lib/research/backtest.mjs";
import { sha256, canon } from "../lib/research/sealed_log.mjs";
const root = new URL("../docs/research/", import.meta.url), rd = async (f) => JSON.parse(await readFile(new URL(f, root), "utf8")), P = await rd("backtest_b1.json"), B1 = await rd("backtest_b1_result.json"), r2 = (x, k = 100) => Math.round(x * k) / k, sum = (a) => a.reduce((s, x) => s + x, 0);
const raw = await load("BTC"), n = raw.candles.length, a0 = raw.candles.findIndex((k) => k[0] === Date.UTC(2024, 9, 11, 12)), d1 = a0 + Math.floor((n - a0) * 0.5), v1 = a0 + Math.floor((n - a0) * 0.75), D = cut(raw, v1), C = D.candles.map((k) => k[4]);
D.rate = scores(D, []).rate; D.sig = C.map((_, i) => (i > 42 ? sigma4h(C, i) : NaN)); const bill = await load("DGS3MO"); D.rf = D.candles.map(([t]) => bill.findLast(([d]) => d + 2 * 864e5 <= t)[1] / 100 / 365 / DAY_BARS);
const kept = (await readFile(path.join(DIR, "backtest_b1.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l)), out = { id: "B1.1-recalcul", appels: 0 };
for (const phase of ["dev", "validation"]) {
  const cal = phase === "dev" ? calendar(a0, d1, P) : calendar(d1, v1, P), days = cal.flat(), lots = batches(cal, P.agent.seed), F = {}, proofs = new Set(B1[phase].appels.preuves); if (new Date(D.candles[days[0]][0]).toISOString().slice(0, 10) !== B1[phase].périodes[0][0]) throw new Error("calendrier différent de B1");
  // chaque réponse relue doit être celle publiée dans B1 : même empreinte, même lot
  for (const r of kept.filter((q) => q.phase === phase)) { if (sha256(canon(r.answers)).slice(0, 16) !== r.answerHash || !proofs.has([r.cell, r.lot, r.at, r.commit, r.model, r.promptHash, r.systemHash, r.inputHash, r.answerHash, r.tokens].join(" "))) throw new Error("réponse différente de la preuve publiée"); F[r.cell] ??= new Map(); for (const q of r.answers) F[r.cell].set(lots[r.lot][q.id - 1], q); }
  const side = P.costs.feeBp + P.costs.slipBp, ctx = (i, was) => ({ sd: D.sig[i] * Math.sqrt(DAY_BARS) * 1e4, fund: sum(D.rate.slice(i - DAY_BARS + 1, i + 1)) * 1e4, side, max: P.maxSize, was }), by = (f, k) => (i, w) => SIZING[k](f.get(i), ctx(i, w)), z = (i) => Math.log(C[i] / C[i - 6]) / (D.sig[i] * Math.sqrt(6)), go = (f, interest = "libre") => account(D, cal, f, { side, interest }), vol = (a) => { const m = sum(a.daily) / a.daily.length; return Math.sqrt(sum(a.daily.map((x) => (x - m) ** 2)) / (a.daily.length - 1)); };
  const cash = go(() => 0), all = go(() => 0, "tout"), buy = go(() => P.maxSize), rules = { liquidités: () => 0, "achat simple 50 %": () => P.maxSize, "tendance 24 h": (i) => (Math.abs(z(i)) > P.simple.deadZone ? Math.sign(z(i)) * P.maxSize : 0) }, rows = {};
  for (const q of P.accounts.slice(3)) rules[q] = F[q[0]]?.size === days.length ? by(F[q[0]], q.slice(2)) : null;
  for (const [q, f] of Object.entries(rules)) {
    if (!f) { rows[q] = { état: "non joué : non retenu sur dev, aucun appel" }; continue; } const a = go(f), old = account(D, cal, f, { side }), ref = B1[phase].comptes[q]; if (ref && q !== "liquidités" && r2(old.net) !== ref.net) throw new Error(`${q} : ${old.net} au lieu de ${ref.net}`);
    rows[q] = { état: "joué", net: r2(a.net), écart: r2(a.net - cash.net), dd: r2(a.dd), frais: r2(a.fees), intérêts: r2(a.interest), ops: a.trades, écartToutRémunéré: r2(go(f, "tout").net - all.net) }; if (!F[q[0]] || q.startsWith("achat")) continue;
    const mp = sum(a.pos) / a.pos.length, k = Math.min(1, (P.maxSize * vol(a)) / vol(buy)), e = go(() => mp), v = go(() => k); Object.assign(rows[q], { positionMoyenne: r2(mp, 1e3), témoinExposition: r2(e.net - cash.net), achatMêmeRisque: r2(k), témoinRisque: r2(v.net - cash.net), contreExposition: r2(a.net - e.net), contreRisque: r2(a.net - v.net) });
    const g = F[q[0]], rule = q.slice(2); rows[q].p = r2(permuted(days, g, (h) => go(by(h, rule)).net, a.net - 1e-12, 2000, rng(P.agent.seed + 1)), 1e4); if (rule !== "bande") rows[q].écartSiNeutre = r2(go((i, w) => (g.get(i).p === 0.5 ? 0 : by(g, rule)(i, w))).net - cash.net);
  }
  const hits = Object.fromEntries(Object.entries(F).map(([k, f]) => { const L = days.map((i) => [f.get(i).p, outcome(D, i) > 0]), use = L.filter(([p]) => p !== 0.5); return [k, { avis: use.length, neutres: L.length - use.length, justesPct: r2((100 * use.filter(([p, y]) => p > 0.5 === y).length) / use.length, 10) }]; }));
  out[phase] = { comptes: rows, sens: hits }; console.log("\n" + phase); console.table(rows); console.table(hits);
}
const f = out.validation.comptes["A fraction"]; out.verdict = f.écart <= 0 || f.contreExposition <= 0 || f.contreRisque <= 0 ? "rejet de B1 confirmé" : "rejet affaibli, toujours non prouvé"; console.log(out.verdict); if (process.argv.includes("--write")) await writeFile(new URL("backtest_b1_1_result.json", root), JSON.stringify(out, null, 1) + "\n");
