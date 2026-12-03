// Post-mortem du krach crypto du 03/12/2026 : verrous de sécurité.
// 1. En krach (RISK_OFF_CRASH, ou sous-jacent ≤ −3 % sur 4 h / 24 h), une ouverture haussière exige l'unanimité du panel
//    LLM (3/3) : pas de majorité partielle, pas d'arbitrage (pm-42 « BTC reach $67,500 » ouvert à 2 voix sur 4).
// 2. Veto PREDATOR_BLOOM étendu aux paris directionnels Polymarket xvenue (|trap_score| ≥ 0,65 dans le sens du troupeau).
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, crashContext, underlyingMoves } from "../../lib/paper/decision.mjs";
import { candidateDirection, underlyingOf, yesKind } from "../../lib/paper/direction.mjs";
import { predatorVeto, LV_CFG } from "../../lib/paper/predator_prey.mjs";
import { crossVenueCandidates } from "../../lib/paper/cross_venue.mjs";
import { CONFIG } from "../../lib/paper/config.mjs";
import { initialPortfolio } from "../../lib/paper/store.mjs";

const NOW = Date.UTC(2026, 11, 3, 3, 10);
const CRASH = { regime: "RISK_OFF_CRASH", label: "krach", reasons: ["BTC −6,1 % en 24 h"] };
const xv = (cid, title, outcome, underlying = "BTC", kind = yesKind(title)) => ({ id: `xvenue|${cid}|${outcome}`, type: "xvenue", venue: "pm", pocket: "core", cid, token: "t", outcome, title,
  category: "crypto", underlying, kind, score: 2, metrics: { price: 0.27, z_score: -1.68, delta_p: -0.15 } });
const BULL = xv("0x0141", "Will Bitcoin reach $67,500 in December?", "Yes");        // pm-42
const BEAR = xv("0x01c3", "Will Ethereum dip to $1,500 in December?", "Yes", "ETH"); // pm-43
const NO_DIP = xv("0x0752", "Will Bitcoin dip to $55,000 by December 31, 2026?", "No");
const LONG = { id: "hl|BTC|long", type: "whale", venue: "hl", coin: "BTC", side: "long", pocket: "core", score: 3, metrics: { mark: 57000, dist_atr: 0.4, z_score: -1.68, delta_p: -0.15 } };
const SHORT = { ...LONG, id: "hl|BTC|short", side: "short" };
const GOLD = { ...LONG, id: "hl|xyz:GOLD|long", coin: "xyz:GOLD" };

const vote = (id, action) => ({ candidate_id: id, action, conviction: 72, invalidation_condition: "x", horizon_hours: 24, cited_risk_metric: action === "REJECT" ? "z_score = -1.68" : "delta_p = -0.15" });
// panel simulé : actions[model][candidat] ; arbitre qui ouvre toujours (le pire cas de la nuit)
function panel(actions) {
  const calls = { arbiter: 0 };
  const router = {
    available: () => [1],
    collect: async (n, messages, check, opts = {}) => {
      if (opts.role === "arbiter") { calls.arbiter++; const id = JSON.parse(messages[1].content).candidate.id;
        return { results: [{ provider: "p", model: "arb", family: "arb", value: { candidate_id: id, action: "OPEN", conviction: 65, reason: "ok", cited_metric: "z_score = -1.68" } }], errors: [] }; }
      return { results: Object.entries(actions).map(([m, a]) => ({ provider: "p", model: m, family: m, value: { votes: Object.entries(a).map(([id, act]) => vote(id, act)) } })), errors: [] };
    },
  };
  return { router, calls };
}
const noCritic = { ...CONFIG, ai: { ...CONFIG.ai, critic: false } };
const rec = (d, id) => d.records.find((r) => r.candidate_id === id);

test("direction : haussier = LONG, Oui « reach / above », Non « dip » ; baissier = SHORT, Oui « dip » ; sous-jacent", () => {
  assert.equal(candidateDirection(BULL), 1); assert.equal(candidateDirection(NO_DIP), 1);
  assert.equal(candidateDirection(BEAR), -1); assert.equal(candidateDirection(LONG), 1); assert.equal(candidateDirection(SHORT), -1);
  assert.equal(candidateDirection({ venue: "hl", type: "pair", side: "long" }), 0);
  assert.equal(candidateDirection({ venue: "pm", outcome: "Yes", title: "Will it rain in Paris?" }), 0);
  assert.equal(underlyingOf({ venue: "pm", title: "Will Ethereum dip to $1,500?" }), "ETH"); assert.equal(underlyingOf(BULL), "BTC");
  // xvenue : le sous-jacent et le sens du Oui viennent du scan cross-venue
  const [c] = crossVenueCandidates({ top: [{ cid: "0xab", q: "Will Bitcoin reach $67,500 in December?", asset: "BTC", coin: "BTC", kind: "touch_up", side: "LONG Yes", yesToken: "y", price: 0.27, confidence: 0.8, ev: 0.1 }] });
  assert.equal(c.underlying, "BTC"); assert.equal(c.kind, "touch_up"); assert.equal(candidateDirection(c), 1);
});

test("crashContext : RISK_OFF_CRASH ou chute ≤ −3 % sur 4 h / 24 h ; jamais pour un pari baissier ni un actif HIP-3", () => {
  assert.match(crashContext(BULL, { regime: CRASH }), /RISK_OFF_CRASH/);
  assert.equal(crashContext(BEAR, { regime: CRASH }), null); assert.equal(crashContext(SHORT, { regime: CRASH }), null);
  assert.equal(crashContext(GOLD, { regime: CRASH }), null);
  assert.match(crashContext(LONG, { moves: { BTC: { ret4: -0.031, ret24: -0.01 } } }), /BTC -3\.1 % en 4 h/);
  assert.match(crashContext(NO_DIP, { moves: { BTC: { ret4: 0, ret24: -0.05 } } }), /en 24 h/);
  assert.equal(crashContext(LONG, { regime: { regime: "TREND_RISK_ON" }, moves: { BTC: { ret4: -0.02, ret24: -0.029 } } }), null);
  const s = { BTC: { c: [100, ...Array(23).fill(100), 97, 96, 95, 94] } };
  assert.deepEqual(underlyingMoves(s), { BTC: { ret4: -0.06, ret24: -0.06 } });
});

test("krach : un pari haussier à 2 voix sur 4 n'est jamais arbitré ; 3/3 LLM passe ; les paris baissiers suivent le panel", async () => {
  // la nuit du 03/12 : 2 OPEN, 2 REJECT chiffrés sur pm-42 → arbitre (qui ouvrait)
  const split = { m1: { [BULL.id]: "OPEN", [BEAR.id]: "OPEN" }, m2: { [BULL.id]: "OPEN", [BEAR.id]: "OPEN" }, m3: { [BULL.id]: "REJECT", [BEAR.id]: "REJECT" }, m4: { [BULL.id]: "REJECT", [BEAR.id]: "REJECT" } };
  let { router, calls } = panel(split);
  let d = await decide({ router, dossier: { candidates: [BULL, BEAR] }, portfolio: initialPortfolio(), now: NOW, regime: CRASH }, noCritic);
  assert.equal(rec(d, BULL.id).decision, "REJECT"); assert.match(rec(d, BULL.id).via, /haussier en krach \(régime RISK_OFF_CRASH\) : unanimité LLM requise \(2\/4\)/);
  assert.equal(rec(d, BEAR.id).decision, "OPEN"); assert.equal(rec(d, BEAR.id).via, "arbitre");          // baissier : arbitrage normal
  assert.equal(calls.arbiter, 1); assert.deepEqual(d.decisions.map((x) => x.id), [BEAR.id]);
  // hors krach : le même vote partagé va à l'arbitre, comme avant
  ({ router, calls } = panel(split));
  d = await decide({ router, dossier: { candidates: [BULL, BEAR] }, portfolio: initialPortfolio(), now: NOW, regime: { regime: "RANGE_COMPRESSION", reasons: [] } }, noCritic);
  assert.equal(rec(d, BULL.id).via, "arbitre"); assert.equal(calls.arbiter, 2);
  // chute de BTC ≤ −3 % sur 4 h sans régime de krach : même verrou (LONG perp, majorité pondérée 3/4 ≥ 0,75 comprise)
  ({ router, calls } = panel({ m1: { [LONG.id]: "OPEN" }, m2: { [LONG.id]: "OPEN" }, m3: { [LONG.id]: "OPEN" }, m4: { [LONG.id]: "REJECT" } }));
  d = await decide({ router, dossier: { candidates: [LONG] }, portfolio: initialPortfolio(), now: NOW, moves: { BTC: { ret4: -0.04, ret24: -0.02 } } }, noCritic);
  assert.equal(rec(d, LONG.id).decision, "REJECT"); assert.match(rec(d, LONG.id).via, /BTC -4\.0 % en 4 h.*\(3\/4\)/); assert.equal(calls.arbiter, 0);
  // unanimité 3/3 du panel LLM : ouverture permise en krach
  ({ router, calls } = panel({ m1: { [BULL.id]: "OPEN" }, m2: { [BULL.id]: "OPEN" }, m3: { [BULL.id]: "OPEN" } }));
  d = await decide({ router, dossier: { candidates: [BULL] }, portfolio: initialPortfolio(), now: NOW, regime: CRASH }, noCritic);
  assert.equal(rec(d, BULL.id).decision, "OPEN"); assert.equal(rec(d, BULL.id).via, "unanimité");
  // unanimité à 2 votants seulement : insuffisant (3 votants LLM au moins)
  ({ router } = panel({ m1: { [BULL.id]: "OPEN" }, m2: { [BULL.id]: "OPEN" } }));
  d = await decide({ router, dossier: { candidates: [BULL] }, portfolio: initialPortfolio(), now: NOW, regime: CRASH }, noCritic);
  assert.equal(rec(d, BULL.id).decision, "REJECT"); assert.match(rec(d, BULL.id).via, /\(2\/2\)/);
  // SHORT unanime en krach : ouvert normalement
  ({ router } = panel({ m1: { [SHORT.id]: "OPEN" }, m2: { [SHORT.id]: "OPEN" }, m3: { [SHORT.id]: "OPEN" } }));
  d = await decide({ router, dossier: { candidates: [SHORT] }, portfolio: initialPortfolio(), now: NOW, regime: CRASH }, noCritic);
  assert.deepEqual(d.decisions.map((x) => x.id), [SHORT.id]);
  assert.equal(CONFIG.ai.crashDrop, -0.03); assert.equal(CONFIG.ai.crashBullUnanimity, 3);
});

test("Dionysos : PREDATOR_BLOOM, trap_score ≤ −0,65 → pari xvenue haussier refusé sur ce sous-jacent ; symétrique à +0,65", () => {
  assert.equal(LV_CFG.pmVeto, 0.65);
  const dossier = { candidates: [BULL, BEAR, NO_DIP, LONG] };
  const open = (id) => ({ id, action: "OPEN", conviction: 70, via: "arbitre" });
  const bloom = (trap) => ({ trap_score: trap, crowd: trap < 0 ? "long" : "short", dynamic: true, phase: "PREDATOR_BLOOM" });
  // nuit du 03/12 : BTC −0,92 en PREDATOR_BLOOM ; ETH calme
  let r = predatorVeto([open(BULL.id), open(BEAR.id), open(NO_DIP.id)], dossier, { BTC: bloom(-0.92) });
  assert.deepEqual(r.vetoed.map((x) => x.id), [BULL.id, NO_DIP.id]); assert.match(r.vetoed[0].reason, /PREDATOR_BLOOM sur BTC \(trap_score -0\.92\).*haussier/);
  assert.deepEqual(r.decisions.map((x) => x.id), [BEAR.id]);
  // seuil : −0,65 refusé, −0,64 passe ; autre phase ou lecture statique : jamais de veto
  assert.equal(predatorVeto([open(BULL.id)], dossier, { BTC: bloom(-0.65) }).vetoed.length, 1);
  assert.equal(predatorVeto([open(BULL.id)], dossier, { BTC: bloom(-0.64) }).vetoed.length, 0);
  assert.equal(predatorVeto([open(BULL.id)], dossier, { BTC: { ...bloom(-0.9), phase: "GRAZING" } }).vetoed.length, 0);
  assert.equal(predatorVeto([open(BULL.id)], dossier, { BTC: { ...bloom(-0.9), dynamic: false } }).vetoed.length, 0);
  // symétrique : squeeze de shorts (+0,7) → pari baissier sur ETH refusé, haussier sur ETH permis
  const ethBull = xv("0x99", "Will Ethereum reach $2,000 in December?", "Yes", "ETH");
  r = predatorVeto([open(BEAR.id), open(ethBull.id)], { candidates: [BEAR, ethBull] }, { ETH: bloom(0.7) });
  assert.deepEqual(r.vetoed.map((x) => x.id), [BEAR.id]); assert.match(r.vetoed[0].reason, /baissier/);
  // Hyperliquid : règle d'origine inchangée (veto dès |trap| ≥ 0,6 dans le sens du troupeau)
  r = predatorVeto([open(LONG.id)], dossier, { BTC: bloom(-0.62) });
  assert.deepEqual(r.vetoed.map((x) => x.id), [LONG.id]); assert.match(r.vetoed[0].reason, /Lotka-Volterra/);
  // une fermeture n'est jamais concernée
  assert.equal(predatorVeto([{ id: BULL.id, action: "CLOSE" }], dossier, { BTC: bloom(-0.95) }).vetoed.length, 0);
});
