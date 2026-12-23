// Construit public/agentic-bench.json depuis le moteur de rejeu et les traces publiées : aucun chiffre saisi à la main.
//   node scripts/agentic_bench.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { replay } from "../public/agentic-engine.js";
import { fusionExperiment } from "../public/agentic-fusion.js";
const at = (f) => new URL("../public/" + f, import.meta.url), rd = (f) => JSON.parse(readFileSync(at(f), "utf8")), r4 = (x) => Math.round(x * 1e4) / 1e4;
const FACTOR = { prices: "prix", macro: "macro", x_sentiment: "sentiment", wallet_net: "wallets", house_algos: "algos" };
export function buildBench() {
  const dot = rd("agentic-demo.json"), claude = rd("agentic-claude-demo.json"), fu = rd("agentic-fusion-demo.json"), options = { capital: 10000, feeBps: dot.feeBps, maxAgeMs: dot.maxAgeHours * 3600e3 };
  const a = replay(dot.tape, dot.decisions, options), b = replay(claude.tape, claude.decisions, options), f = fusionExperiment(dot.tape, fu.snapshots, { policyHash: fu.policyHash, options }).variants;
  const pct = (r) => r4(r.netReturn * 100), hold = pct(a.runs[2]), n = dot.tape.decisionSchedule.length, days = (Date.parse(a.last) - Date.parse(a.first)) / 864e5;
  // Influence : part des décisions dont la cible change quand on retire la source, poids des autres inchangés.
  const base = f[0].steps, inf = f.slice(1).map((v) => ({ s: v.omitted, net: pct(v.result.runs[0]), k: v.steps.filter((x, i) => x.target !== base[i].target).length })).sort((x, y) => y.k - x.k || x.s.localeCompare(y.s));
  const row = (name, r, x = {}) => ({ name, net: pct(r), excess: pct(r), passive: r === a.runs[2] ? null : r4(pct(r) - hold), factors: [], changed: null, decisions: n, ...x });
  return { schema: 1, groups: [{ kind: "fictif", label: "Données fictives", period: `${Math.round(days)} jours simulés`, n, days, benchmark: "liquidités",
    rows: [row("Dot", a.runs[0]), row("Claude", b.runs[0]), row("Mélange fixe", f[0].result.runs[0], { factors: inf.filter((x) => x.k).slice(0, 2).map((x) => FACTOR[x.s]), changed: r4((inf[0].k / n) * 100) }), row("Élan", a.runs[3]), row("Achat simple", a.runs[2])] }],
    params: { title: "Effet d'une source retirée, données fictives", columns: ["Source retirée", "Décisions changées", "Net %", "Effet sur le net"], rows: inf.map((x) => [FACTOR[x.s], `${x.k} sur ${n}`, x.net.toFixed(2).replace(".", ","), (x.net - pct(f[0].result.runs[0])).toFixed(2).replace(".", ",")]), note: `Mélange fixe sur ${n} décisions fictives, frais ${dot.feeBps} pb par côté. Montre le calcul, ne dit rien du marché.` } };
}
const text = () => JSON.stringify(buildBench(), null, 1) + "\n";
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) { if (readFileSync(at("agentic-bench.json"), "utf8").replace(/\r/g, "") !== text()) { console.error("public/agentic-bench.json n'est pas à jour"); process.exit(1); } }
  else writeFileSync(at("agentic-bench.json"), text());
}
