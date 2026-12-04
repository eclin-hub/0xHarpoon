// Générateur et sélecteur de plateau Shadow-Opt, hors cycle horaire (ThinkPad, Colab, diagnostic).
//   node scripts/spawn_shadow_opt.mjs [--data=dossier] [--max=1 | --all] [--no-pilot] [--dry] [--workers=N] [--budget=ms]
// Lit <data>/paper/leagues.json (branche state) et <data>/paper/shadow_opt.json, sème la paire pilote, puis génère les
// paires des stratégies D2 / D3 qui n'en ont pas encore (grille ±40 %, protocole 35 graines, plateau robuste → centroïde,
// sinon clone témoin ; lib/paper/shadow_opt.mjs). Les carnets démarrent à 10 000 $ maintenant (t₀ = exécution) ; ils
// avancent ensuite au cycle horaire de scripts/paper.mjs, qui ne lance lui-même qu'une grille par cycle.
// --dry : rapport seul, rien n'est écrit.
import path from "node:path";
import { availableParallelism } from "node:os";
import { Store, DEFAULT_DATA_DIR, FILES } from "../lib/paper/store.mjs";
import { emptyShadow, seedPilot, spawnNext, refreshQueue, SHADOW_CFG } from "../lib/paper/shadow_opt.mjs";
import { evaluateGrid } from "./research_grid.mjs";

const args = process.argv.slice(2), opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const dataDir = path.resolve(opt("data", DEFAULT_DATA_DIR)), store = new Store(dataDir), now = Date.now();
const dry = args.includes("--dry"), all = args.includes("--all");
const workers = Number(opt("workers", Math.max(1, availableParallelism() - 1))), cfg = { ...SHADOW_CFG, budgetMs: Number(opt("budget", 10 * 60e3)) };

const leagues = await store.readJson(FILES.leagues).catch(() => null);
if (!leagues?.entries) { console.error(`pas de leagues.json lisible dans ${dataDir}/paper`); process.exit(2); }
let st = (await store.readJson(FILES.shadowOpt).catch(() => null)) ?? emptyShadow();
if (!args.includes("--no-pilot")) st = seedPilot(st, leagues, { now });
st = refreshQueue(st, leagues);
const max = all ? st.queue.length : Number(opt("max", 1));
console.log(`${st.pairs.length} paire(s) existante(s) · file : ${st.queue.length} parent(s) · ${max} à traiter · ${workers} worker(s)`);
const ev = (bps, o) => evaluateGrid(bps, { ...o, workers });
const r = await spawnNext(st, leagues, ev, { now, cfg, max });
st = r.state;
for (const p of st.pairs.filter((x) => r.spawned.includes(x.parentId) || x.source === "manuel")) {
  const s = p.selection || {};
  console.log(`\n${p.parentName} [${p.division}] → ${p.source}`);
  console.log(`  ${s.reason ?? ""}${s.tried ? ` · ${s.tried} réglage(s)` : ""}${s.ms ? ` · ${(s.ms / 1000).toFixed(1)} s` : ""}`);
  if (s.base) console.log(`  base : PF hors Labo ${s.base.oosPF} (${s.base.oosTrades} trades), protocole ${s.base.pass ? "réussi" : "échoué"}`);
  if (s.chosen) console.log(`  retenu : PF hors Labo ${s.chosen.oosPF} (${s.chosen.oosTrades} trades) · plateau ${s.plateau.size} cellules, PF médian ${s.plateau.oosPF.median}`);
  console.log(`  diff : ${p.diff.map((d) => `${d.path} ${d.from} → ${d.to}`).join(", ") || "aucun (témoin)"}`);
}
if (st.queue.length) console.log(`\nencore en file : ${st.queue.join(", ")}`);
if (!dry) { await store.writeJson(FILES.shadowOpt, st); console.log(`\nécrit : ${path.join(dataDir, "paper", FILES.shadowOpt)}`); }
