// Construit public/agentic-bench.json depuis le moteur de rejeu, les traces publiées et le résultat du rejeu d'ablation : aucun chiffre saisi à la main.
//   node scripts/agentic_bench.mjs [--check]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { replay } from "../public/agentic-engine.js";
import { fusionExperiment } from "../public/agentic-fusion.js";
const at = (f) => new URL("../public/" + f, import.meta.url), rd = (f) => JSON.parse(readFileSync(at(f), "utf8")), r4 = (x) => Math.round(x * 1e4) / 1e4;
const FACTOR = { prices: "prix", macro: "macro", x_sentiment: "sentiment", wallet_net: "wallets", house_algos: "algos" };
const ASSET = { BTC: "Bitcoin", ETH: "Ether", "xyz:GOLD": "Or", "xyz:CL": "Pétrole WTI", "xyz:SP500": "S&P 500", "xyz:XYZ100": "Nasdaq 100", "xyz:NVDA": "Nvidia" }, GROUP = { prix: "prix", volatilite: "volatilité", macro: "macro", financement: "financement" };
const my = (s) => s.slice(5, 7) + "/" + s.slice(2, 4), fr = (x, d = 2) => (Number.isFinite(x) ? (x > 0 ? "+" : "") + x.toFixed(d).replace(".", ",") : "ND");
// Rejeu d'ablation : une ligne par actif, règle à poids égaux, réserve jamais mélangée au reste.
export function replayParts(A) {
  if (!A) return { groups: [], tables: [] }; const L = Object.entries(A.history.assets), n = L.reduce((s, [, a]) => s + a.base.decisions, 0);
  const rows = L.map(([c, a]) => { const top = Object.entries(a.groups).sort((x, y) => y[1].signChangedPct - x[1].signChangedPct); return { name: ASSET[c], net: a.base.net, excess: r4(a.base.net - a.base.riskFree), passive: r4(a.base.net - a.passive), factors: top.slice(0, 1).map(([g]) => GROUP[g]), changed: top[0][1].signChangedPct, decisions: a.base.decisions, days: a.base.days }; });
  const SRC = Object.values(GROUP).map((g) => g[0].toUpperCase() + g.slice(1)), pivot = (f) => L.map(([c, a]) => [ASSET[c], ...Object.keys(GROUP).map((g) => f(a.groups[g]))]), cells = L.flatMap(([, a]) => Object.values(a.groups)), low = Math.min(...cells.map((x) => x.holmP));
  return { groups: [{ kind: "rejeu", label: "Rejeu, poids égaux", period: `${my(L[0][1].periods.dev[0])} à ${my(L[0][1].periods.validation[1])}, moins hors crypto`, n, days: Math.min(...rows.map((r) => r.days)), benchmark: "taux", rows }],
    tables: [
      { title: "Rejeu : gain dû à chaque source", columns: ["Actif", ...SRC], rows: pivot((x) => fr(x.effectBpDay)), note: `Points de base par jour, avec la source moins sans elle, après coûts. ${low < 0.05 ? "Au moins une mesure passe" : "Aucune mesure ne passe"} la correction pour ${cells.length} mesures : la plus basse vaut ${low.toFixed(2).replace(".", ",")}, il faudrait moins de 0,05. Actualités, réseaux et algos maison : ND, aucune archive datée à la première réception.` },
      { title: "Rejeu : intervalle à 95 % de ce gain", columns: ["Actif", ...SRC], rows: pivot((x) => x.ci95BpDay.map((v) => fr(v, 1)).join(" à ")), note: "Points de base par jour, blocs de 7 jours tirés au sort. Avant correction." },
      { title: "Rejeu : décisions changées par chaque source", columns: ["Actif", ...SRC, "Décisions"], rows: L.map(([c, a], i) => [...pivot((x) => `${Math.round(x.signChangedPct)} %`)[i], String(a.base.decisions)]), note: "Part des décisions dont le sens change quand la source est retirée. Changer une décision ne veut pas dire l'améliorer." },
      { title: "Rejeu : meilleurs poids, relus plus tard", columns: ["Actif", "Choix %", "Relecture %", "Coûts doublés %", "Achat simple %", "Hasard"], rows: L.map(([c, a]) => [ASSET[c], fr(a.selection.dev.net), fr(a.selection.validation.net), fr(a.selection.validation.net2), fr(a.passive), a.selection.realityP.toFixed(2).replace(".", ",")]), note: `Meilleure de ${A.history.variants} combinaisons de poids sur la première moitié, relue sur le quart suivant. Hasard : chance qu'une règle sans avantage fasse aussi bien. ${A.history.reserveOpened ? "" : "Le dernier quart n'a pas été ouvert : rien ne le mérite. "}Variantes d'une même règle, pas des essais d'agent. Achat simple : moitié du capital, sur les deux périodes.` },
      ...(A.model ? [{ title: "Influence sur un modèle, heures et actif masqués", columns: ["Question", "Décisions changées", "Score déplacé", "Abstentions"], rows: Object.entries(A.model.conditions).filter(([k]) => k !== "complet").map(([k, x]) => [MODEL[k] ?? k, `${Math.round(x.changedPct)} % de ${x.n}`, fr(x.meanMove).replace("+", ""), `${Math.round(x.abstainPct)} %`]), note: `${A.model.answers} réponses de ${A.model.model}. La première ligne donne le bruit du modèle : seul ce qui le dépasse est une influence. Rien ici ne mesure un gain.` }] : []) ] };
}
const MODEL = { "complet bis": "Même question, deux fois", "sans prix": "Sans prix", "sans volatilite": "Sans volatilité", "sans macro": "Sans macro", "sans financement": "Sans financement", "etiquettes neutres": "Noms des sources cachés", "prix melange": "Prix d'une autre heure" };
export function buildBench() {
  const R = replayParts(existsSync(at("agentic-ablation.json")) ? rd("agentic-ablation.json") : null);
  const dot = rd("agentic-demo.json"), claude = rd("agentic-claude-demo.json"), fu = rd("agentic-fusion-demo.json"), options = { capital: 10000, feeBps: dot.feeBps, maxAgeMs: dot.maxAgeHours * 3600e3 };
  const a = replay(dot.tape, dot.decisions, options), b = replay(claude.tape, claude.decisions, options), f = fusionExperiment(dot.tape, fu.snapshots, { policyHash: fu.policyHash, options }).variants;
  const pct = (r) => r4(r.netReturn * 100), hold = pct(a.runs[2]), n = dot.tape.decisionSchedule.length, days = (Date.parse(a.last) - Date.parse(a.first)) / 864e5;
  // Influence : part des décisions dont la cible change quand on retire la source, poids des autres inchangés.
  const base = f[0].steps, inf = f.slice(1).map((v) => ({ s: v.omitted, net: pct(v.result.runs[0]), k: v.steps.filter((x, i) => x.target !== base[i].target).length })).sort((x, y) => y.k - x.k || x.s.localeCompare(y.s));
  const row = (name, r, x = {}) => ({ name, net: pct(r), excess: pct(r), passive: r === a.runs[2] ? null : r4(pct(r) - hold), factors: [], changed: null, decisions: n, ...x });
  return { schema: 1, groups: [...R.groups, { kind: "fictif", label: "Données fictives", period: `${Math.round(days)} jours simulés`, n, days, benchmark: "liquidités",
    rows: [row("Dot", a.runs[0]), row("Claude", b.runs[0]), row("Mélange fixe", f[0].result.runs[0], { factors: inf.filter((x) => x.k).slice(0, 2).map((x) => FACTOR[x.s]), changed: r4((inf[0].k / n) * 100) }), row("Élan", a.runs[3]), row("Achat simple", a.runs[2])] }],
    tables: [...R.tables, { title: "Effet d'une source retirée, données fictives", columns: ["Source retirée", "Décisions changées", "Net %", "Effet sur le net"], rows: inf.map((x) => [FACTOR[x.s], `${x.k} sur ${n}`, x.net.toFixed(2).replace(".", ","), (x.net - pct(f[0].result.runs[0])).toFixed(2).replace(".", ",")]), note: `Mélange fixe sur ${n} décisions fictives, frais ${dot.feeBps} pb par côté. Montre le calcul, ne dit rien du marché.` }] };
}
const text = () => JSON.stringify(buildBench(), null, 1) + "\n";
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) { if (readFileSync(at("agentic-bench.json"), "utf8").replace(/\r/g, "") !== text()) { console.error("public/agentic-bench.json n'est pas à jour"); process.exit(1); } }
  else writeFileSync(at("agentic-bench.json"), text());
}
