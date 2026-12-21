// Carte de risque de modèle (hypothèse → cohorte → coûts → décision), lecture seule. Méthode : docs/MODEL_RISK_CARD.md.
//   node scripts/model_risk_card.mjs --trades=<trades.json> --hypothesis=<hypothese.json> [--out=carte.md] [--json=carte.json]
//                                    [--diagnostic-sequence]   séquence exploratoire, sans garantie, sans effet sur la décision
//   node scripts/model_risk_card.mjs --demo        fixtures synthétiques de test/fixtures/model_risk/
// trades.json : tableau de trades, ou objet { trades: [...] } ; champs lus : id (obligatoire), T, side, venue, pnl (net), fees, exec,
// entry, exit, qty, tOpen, tClose et/ou closedAt (ms, date civile ou ISO à fuseau explicite). Aucun réseau, aucune clé, aucun ordre.
// Codes de sortie : 0 carte produite (quelle que soit la décision) ; 2 entrée illisible ou hypothèse invalide.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildCard, renderCard } from "../lib/model_risk_card.mjs";

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const fx = (f) => fileURLToPath(new URL(`../test/fixtures/model_risk/${f}`, import.meta.url));
const demo = process.argv.includes("--demo");
const tradesPath = arg("trades") ?? (demo ? fx("trades.json") : null), hypPath = arg("hypothesis") ?? (demo ? fx("hypothesis.json") : null);
if (!tradesPath || !hypPath) { console.error("usage : --trades=<fichier.json> --hypothesis=<fichier.json> [--out=carte.md] [--json=carte.json] [--diagnostic-sequence] | --demo"); process.exit(2); }

let card;
try {
  const raw = JSON.parse(readFileSync(tradesPath, "utf8")), trades = Array.isArray(raw) ? raw : raw?.trades;
  if (!Array.isArray(trades)) throw new Error("trades : tableau attendu (ou { trades: [...] })");
  card = buildCard(trades, JSON.parse(readFileSync(hypPath, "utf8")), { diagnosticSequence: process.argv.includes("--diagnostic-sequence") });
} catch (e) { console.error(`erreur : ${String(e.message || e).split("\n")[0]}`); process.exit(2); }

const md = renderCard(card);
if (arg("out")) writeFileSync(arg("out"), md);
if (arg("json")) writeFileSync(arg("json"), JSON.stringify(card, (k, v) => (v === Infinity ? "Infinity" : v), 1) + "\n");
process.stdout.write(md);
