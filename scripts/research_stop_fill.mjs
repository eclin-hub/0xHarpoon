// Le prix de sortie des stops et objectifs officiels était-il négociable ? Lecture seule : carnets publiés + bougies
// publiques Hyperliquid (candleSnapshot, sans clé). N'écrit rien dans l'état ; rapport agrégé sur la sortie standard.
// Usage : node scripts/research_stop_fill.mjs --leagues=<leagues.json>
import { readFile } from "node:fs/promises";
import { fetchJson, pool } from "../lib/util.mjs";
import { normalizeCandles } from "../lib/hl.mjs";
import { SIM } from "../lib/paper/blueprint_eval.mjs";
import { COIN } from "../lib/paper/league_engine.mjs";
import { auditExit, summarize, replayExit, compareCadences } from "../lib/research/stop_fill.mjs";
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const L = JSON.parse(await readFile(arg("leagues"), "utf8")), now = Date.now(), DAY = 864e5;
const trades = L.entries.flatMap((e) => [e.d2, e.d3].flatMap((d) => d?.book?.trades || []).map((t) => ({ id: e.id, ...t }))).filter((t) => (t.reason === "stop" || t.reason === "objectif") && !/^PM:/i.test(t.T));
let seed = 20261223; const rng = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const out = { at: new Date(now).toISOString(), leaguesUpdatedAt: L.updatedAt, exits: trades.length, windows: {} };
// cadences figées avant lecture des résultats ; « actuelle » = cycle horaire :10 et ticks :35, :45, :55
const every = (n) => Array.from({ length: 60 / n }, (_, i) => i * n), CAD = { actuelle: [10, 35, 45, 55], "60 min": [10], "30 min": every(30), "15 min": every(15), "10 min": every(10), "5 min": every(5), "ordre déposé": null };
// l'API garde environ 5 000 bougies : 3,4 jours en 1 min, 17 jours en 5 min
for (const [interval, step, days] of [["1m", 60e3, 3.4], ["5m", 300e3, 17]]) {
  const mine = trades.filter((t) => t.tOpen > now - days * DAY), rows = [], lost = new Set(); let missing = 0;
  await pool(Object.entries(Object.groupBy(mine, (t) => t.T)), 4, async ([T, list]) => {
    let k = [];
    try { k = normalizeCandles(await fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "candleSnapshot", req: { coin: COIN[T] ?? T, interval, startTime: Math.floor(Math.min(...list.map((t) => t.tOpen)) - step), endTime: now } }), timeout: 20000 }, 2)); }
    catch { /* actif sans bougies : compté inconnu */ }
    for (const t of list) { const r = auditExit(t, k, step, SIM); if (r) rows.push({ ...t, ...r, cad: Object.fromEntries(Object.entries(CAD).map(([n, m]) => [n, replayExit(t, k, step, SIM, m)])) }); else { missing++; lost.add(T); } }
  });
  rows.sort((a, b) => a.tClose - b.tClose || (a.T < b.T ? -1 : 1));   // ordre fixe : même tirage à chaque passage
  out.windows[interval] = { eligible: mine.length, missing, sansBougies: [...lost], stop: summarize(rows.filter((r) => r.reason === "stop"), { rng }), objectif: summarize(rows.filter((r) => r.reason === "objectif"), { rng }) };
  if (interval === "5m") out.cadences = Object.fromEntries(["stop", "objectif"].map((x) => [x, compareCadences(rows.filter((r) => r.reason === x), Object.keys(CAD), "actuelle", { rng })]));
}
console.log(JSON.stringify(out, (_, v) => (typeof v === "number" && !Number.isInteger(v) ? +v.toFixed(2) : v), 1));
