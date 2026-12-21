// Régénère les fixtures synthétiques de la carte de risque de modèle (déterministe, graine fixe) :
//   node scripts/gen_model_risk_fixtures.mjs   (écrit dans test/fixtures/model_risk/ ; hors de test/ pour que node --test ne le lance pas)
// trades.json : 70 trades perp BTC/ETH (venue « hl ») à coûts journalisés, plus 6 trades hors cohorte (hors fenêtre ou SOL) au PnL
// énorme, qui ne doivent jamais influencer la carte ; 3 trades Polymarket sans coûts, hors fenêtre de hypothesis.json,
// dans la fenêtre de hypothesis_pm.json (cohorte → non concluant).
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const r = rng(20261221), gauss = (sd) => sd * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const H = 3600e3, T0 = Date.UTC(2026, 10, 1), round = (x) => Math.round(x * 100) / 100;

const trades = [];
for (let i = 0; i < 70; i++) {
  const fees = round(3.5 + r()), exec = round(2.5 + r()), gross = round(18 + gauss(40)), tOpen = T0 + i * 8 * H;
  trades.push({ id: `S${String(i).padStart(3, "0")}`, T: i % 2 ? "ETH" : "BTC", venue: "hl", side: "long", entry: 100, exit: 100 + gross / 100, pnl: round(gross - fees - exec), fees, exec, tOpen, tClose: tOpen + 6 * H });
}
// hors cohorte : avant la fenêtre, après la fenêtre, autre actif
trades.push({ id: "X-AVANT", T: "BTC", side: "long", pnl: 5000, fees: 1, exec: 1, tOpen: T0 - 48 * H, tClose: T0 - 40 * H });
trades.push({ id: "X-APRES", T: "ETH", side: "long", pnl: -5000, fees: 1, exec: 1, tOpen: Date.UTC(2026, 11, 2), tClose: Date.UTC(2026, 11, 2) + H });
for (let k = 0; k < 4; k++) trades.push({ id: `X-SOL${k}`, T: "SOL", side: "long", pnl: -900, fees: 2, exec: 2, tOpen: T0 + k * 24 * H, tClose: T0 + k * 24 * H + 2 * H });
// Polymarket antérieurs sans spread journalisé : coûts inconnus
for (let k = 0; k < 3; k++) trades.push({ id: `PM${k}`, T: `PM:0xdemo${k}|Yes`, side: "long", entry: 0.4, exit: 0.55, pnl: 30, closedAt: new Date(Date.UTC(2026, 11, 10 + k)).toISOString() });
trades.push({ id: "OUVERT", T: "BTC", side: "long", entry: 100, tOpen: T0 + 2 * H });

const out = (f, v) => writeFileSync(fileURLToPath(new URL(`../test/fixtures/model_risk/${f}`, import.meta.url)), JSON.stringify(v, null, 1) + "\n");
out("trades.json", trades);
out("hypothesis.json", { id: "H1-perp-long-novembre", statement: "Les longs BTC/ETH clos en novembre 2026 gagnent après frais et glissement (PF net ≥ 1,1).",
  filter: { symbols: ["BTC", "ETH"], side: "long", from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" }, minNetPF: 1.1, minTrades: 30, capital: 10000 });
out("hypothesis_pm.json", { id: "H2-pm-decembre", statement: "Les paris Polymarket clos en décembre 2026 gagnent après coûts.",
  filter: { from: "2026-12-05T00:00:00Z", to: "2026-12-31T00:00:00Z" }, minNetPF: 1, minTrades: 3 });

// ---------- qa/ : défauts reproduits par la QA indépendante (chaque fichier contient UN défaut) ----------
mkdirSync(fileURLToPath(new URL("../test/fixtures/model_risk/qa/", import.meta.url)), { recursive: true });
const btc = trades.filter((t) => t.T === "BTC" && /^S/.test(t.id));          // 35 perps propres, clôtures distinctes
const iso = (ms) => new Date(ms).toISOString();
const at = (i, patch) => btc.map((t, k) => (k === i ? { ...t, ...patch } : t));
out("qa/hypothesis_qa.json", { id: "QA-btc-long-novembre", statement: "Les longs BTC clos en novembre 2026 gagnent après coûts.",
  filter: { symbols: ["BTC"], side: "long", from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" }, minNetPF: 1, minTrades: 30 });
out("qa/hypothesis_null_filter.json", { id: "QA-filtre-null", statement: "Tous les trades clos gagnent après coûts.", filter: null, minTrades: 1 });
// 100 copies du même trade économique (identifiants distincts) + une petite perte : l'ancienne carte les promouvait
const tDup = Date.UTC(2026, 10, 15, 12);
out("qa/dup_signature.json", [
  ...Array.from({ length: 100 }, (_, k) => ({ id: `D${String(k).padStart(3, "0")}`, T: "BTC", venue: "hl", side: "long", entry: 100, exit: 101, qty: 100, pnl: 90, fees: 7, exec: 3, tOpen: tDup - H, tClose: tDup })),
  { id: "L", T: "BTC", venue: "hl", side: "long", entry: 100, exit: 99.99, qty: 100, pnl: -11, fees: 7, exec: 3, tOpen: tDup, tClose: tDup + H },
]);
// plusieurs trades économiquement distincts à la même clôture : décrits, mais signalés et sans diagnostic séquentiel
out("qa/shared_close.json", [...btc, { ...btc[0], id: "SC1", exit: 100.5, pnl: 40 }, { ...btc[0], id: "SC2", exit: 99.7, pnl: -35 }]);
// tClose ISO et closedAt contradictoires
out("qa/close_conflict.json", at(5, { tClose: iso(btc[5].tClose), closedAt: iso(btc[5].tClose + H) }));
// date-heure sans fuseau
out("qa/implicit_zone.json", at(5, { tClose: iso(btc[5].tClose).replace(/\.000Z$/, "") }));
// clôtures en ISO à fuseau explicite, closedAt redondant et cohérent sur une ligne sur deux : même carte que les ms
out("qa/iso_close.json", btc.map((t, k) => ({ ...t, tClose: iso(t.tClose), ...(k % 2 ? { closedAt: iso(t.tClose).replace("Z", "+00:00") } : {}) })));
