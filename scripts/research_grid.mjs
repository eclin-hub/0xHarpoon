// Recherche alpha hors GitHub Actions (ThinkPad, Colab avec Node) : grille de paramètres d'un Blueprint jugée sur le moteur
// exact du Labo D1, en parallèle sur tous les cœurs, puis protocole 35 graines sur les seuls meilleurs. Aucune dépendance.
//   node scripts/research_grid.mjs grid.json [--top=4] [--workers=N] [--out=resultats.json]
// grid.json : { "blueprint": { …Blueprint complet… }, "grid": { "blocks.0.params.lookback": [48, 96, 168], "entry.score_above": [0.25, 0.4] } }
// Discipline anti-surapprentissage (docs/ALPHA_RESEARCH_BLUEPRINT.md) : le classement n'utilise QUE les 5 graines du Labo ;
// les jeux hors échantillon du protocole (bases 1000 / 5000 / 13000) ne servent qu'au verdict final des top-k ; le nombre de
// réglages essayés est imprimé avec le résultat (à reporter dans le commentaire de l'équipe Quant Vault).
// evaluateGrid (exporté) : même pool de workers pour Shadow-Opt (lib/paper/shadow_opt.mjs, scripts/spawn_shadow_opt.mjs),
// en mode « p35 » (protocole 35 graines complet par réglage, Labo = jeu « lab ») avec budget de temps.
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";

const setPath = (o, p, v) => { const k = p.split("."); let x = o; for (let i = 0; i < k.length - 1; i++) x = x[/^\d+$/.test(k[i]) ? +k[i] : k[i]]; x[k.at(-1)] = v; return o; };
export function expandGrid(base, grid) {
  let out = [{ bp: structuredClone(base), params: {} }];
  for (const [path, values] of Object.entries(grid || {})) out = out.flatMap(({ bp, params }) => values.map((v) => ({ bp: setPath(structuredClone(bp), path, v), params: { ...params, [path]: v } })));
  return out;
}

// Évalue des Blueprints en parallèle. mode « lab » : 5 graines du Labo ; « p35 » : protocole 35 graines complet.
// → tableau aligné sur bps (null pour un réglage non évalué faute de temps : budgetMs dépassé) ; timedOut : vrai si coupé.
export async function evaluateGrid(bps, { workers = Math.max(1, availableParallelism() - 1), mode = "lab", budgetMs = Infinity } = {}) {
  const res = new Array(bps.length).fill(null), nW = Math.max(1, Math.min(workers, bps.length));
  if (!bps.length) return { results: res, timedOut: false, ms: 0 };
  const t0 = Date.now();
  let timedOut = false;
  await new Promise((resolve, reject) => {
    let next = 0, busy = 0;
    const pool = [];
    const finish = () => { for (const w of pool) w.terminate(); resolve(); };
    for (let w = 0; w < nW; w++) {
      const wk = new Worker(fileURLToPath(import.meta.url));
      pool.push(wk);
      const feed = () => {
        if (Date.now() - t0 > budgetMs && next < bps.length) timedOut = true;
        if (next < bps.length && !timedOut) { const i = next++; busy++; wk.postMessage({ i, bp: bps[i], mode }); }
        else if (!busy) finish();
      };
      wk.on("message", (m) => { res[m.i] = m.r; busy--; feed(); });
      wk.on("error", (e) => { for (const x of pool) x.terminate(); reject(e); });
      feed();
    }
  });
  return { results: res, timedOut, ms: Date.now() - t0 };
}

if (!isMainThread) {
  const { runSyntheticBenchmark, runProtocol35 } = await import("../lib/paper/synthetic_market.mjs");
  const { inferFamily } = await import("../lib/paper/blueprint.mjs");
  parentPort.on("message", ({ i, bp, mode }) => {
    const b = { ...bp, family: bp.family ?? inferFamily(bp) };
    if (mode === "p35") {
      const p = runProtocol35(b);
      parentPort.postMessage({ i, r: { pass: p.pass, why: p.why, labPF: p.sets.lab.profitFactor, labTrades: p.sets.lab.trades, oosPF: p.oosPooled.profitFactor, oosTrades: p.oosPooled.trades,
        maxDrawdown: p.maxDrawdown, survival: p.survival } });
    } else {
      const r = runSyntheticBenchmark(b, 5);
      parentPort.postMessage({ i, r: { trades: r.trades, pf: r.profitFactor, dd: r.maxDrawdown, survival: r.stressSurvivalRate, sharpe: r.sharpe } });
    }
  });
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) { console.error("usage : node scripts/research_grid.mjs grid.json [--top=4] [--workers=N] [--out=f.json]"); process.exit(2); }
  const spec = JSON.parse(await readFile(file, "utf8"));
  const { validateBlueprint, inferFamily } = await import("../lib/paper/blueprint.mjs");
  const { runProtocol35 } = await import("../lib/paper/synthetic_market.mjs");
  const cands = expandGrid(spec.blueprint, spec.grid).filter((c) => validateBlueprint(c.bp).ok);
  const nW = Math.max(1, Math.min(Number(opt("workers", availableParallelism() - 1)), cands.length)), top = Number(opt("top", 4));
  console.log(`${cands.length} réglage(s) valides, ${nW} worker(s)`);
  const { results: res, ms } = await evaluateGrid(cands.map((c) => c.bp), { workers: nW, mode: "lab" });
  const ranked = cands.map((c, i) => ({ ...c, lab: res[i] })).sort((a, b) => (b.lab.pf ?? 0) - (a.lab.pf ?? 0));
  const pfs = ranked.map((r) => r.lab.pf ?? 0).sort((a, b) => a - b);
  console.log(`Labo : ${(ms / 1000).toFixed(1)} s · PF médian ${pfs[pfs.length >> 1]?.toFixed(3)} · meilleur ${pfs.at(-1)?.toFixed(3)}`);
  const final = ranked.slice(0, top).map((r) => { const p = runProtocol35({ ...r.bp, family: inferFamily(r.bp) });
    return { params: r.params, lab: r.lab, protocol35: { pass: p.pass, oosPF: p.oosPooled.profitFactor, oosTrades: p.oosPooled.trades, maxDrawdown: p.maxDrawdown, survival: p.survival, why: p.why } }; });
  console.table(final.map((f) => ({ ...f.params, labPF: f.lab.pf?.toFixed(3), oosPF: f.protocol35.oosPF?.toFixed(3), DD: f.protocol35.maxDrawdown.toFixed(3), pass: f.protocol35.pass })));
  const out = opt("out", null);
  if (out) await writeFile(out, JSON.stringify({ at: new Date().toISOString(), tried: cands.length, final }, null, 1));
}
