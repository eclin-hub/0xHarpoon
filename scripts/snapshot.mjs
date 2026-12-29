// Fabrique une page autonome (sans serveur) avec les données du moment.
//   node scripts/snapshot.mjs            -> dist/snapshot.html (document complet)
//   node scripts/snapshot.mjs --artifact -> dist/snapshot-fragment.html (sans <html>/<body>, pour une plateforme qui enveloppe la page)
//   node scripts/snapshot.mjs --site     -> site/ (index.html + state.json), pour GitHub Pages : la page relit state.json toute seule
// Si un serveur tourne (PORT, 8787 par défaut), il est interrogé. Sinon les sources sont collectées directement (15 à 20 s).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.PORT || 8787;
let raw;
const base = `http://localhost:${port}`;
let res = process.argv.includes("--site") ? null : await fetch(`${base}/api/refresh`, { method: "POST" }).catch(() => null);
if (process.argv.includes("--site")) res = null;           // en ligne : toujours une collecte complète et autonome
if (res && !res.ok) res = await fetch(`${base}/api/state`).catch(() => null);   // actualisé à l'instant : on prend l'état courant
const reuse = process.argv.includes("--reuse") ? await readFile(path.join(root, "site", "state.json"), "utf8").catch(() => null) : null;   // --reuse : reconstruit la page sans nouvelle collecte
if (reuse) raw = reuse;
else if (res?.ok) raw = await res.text();
else {
  const srv = await import("../server.mjs");               // n'écoute aucun port quand il est importé
  await srv.loadDisk();
  await srv.refreshAll(true);
  raw = JSON.stringify(srv.publicState());
  await srv.saveDisk();
}
const data = raw.replace(/</g, "\\u003c");
const pub = (f) => readFile(path.join(root, "public", f), "utf8");
let html = await pub("index.html");
const css = await pub("app.css"), ui = await pub("ui.css");
const files = ["vendor/d3.min.js", "vendor/topojson-client.min.js", "vendor/gsap.min.js", "motion.js", "nav.js", "crible-core.js", "crible.js", "charts.js", "charts2.js", "geodata.js", "globe.js", "core.js", "greek_text.js", "greek.js", "drawer.js", "pmapi.js", "pmwhale.js", "views1.js", "views2.js", "views3.js", "views4.js", "views6.js", "ligues.js", "cockpit.js", "baleines.js", "chimera_core.js", "chimera.js", "labo_core.js", "labo.js", "shadow_core.js", "shadow_opt.js", "zephyr_core.js", "zephyr.js", "markets.js", "portfolio_core.js", "portfolio.js", "alloc_core.js", "alloc.js", "live_feed.js", "sonar_core.js", "sonar.js", "capacity_core.js", "capacity.js", "tape.js", "judge_core.js", "judge_data.js", "judge.js", "brief.js", "main.js", "live.js", "q-model.js", "q-canvas.js", "q-tools.js", "q-hidden.js", "q-thesis.js", "q-vault.js"];
const world = (await pub("vendor/world.json")).replace(/</g, "\\u003c");
const js = (await Promise.all(files.map(pub))).map((c) => `<script>\n${c}\n</script>`).join("\n");
html = html.replace(/<link rel="stylesheet" href="app\.css">\s*<link rel="stylesheet" href="ui\.css">/, () => `<style>\n${css}\n${ui}\n</style>`)
  .replace(/<script src="vendor\/d3\.min\.js"><\/script>[\s\S]*<script src="q-vault\.js"><\/script>/, () => `<script>window.__SNAPSHOT__=${data};${process.argv.includes("--site") ? "window.__PAGES__=true;" : ""}window.__WORLD__=${world};</script>\n${js}`);
await mkdir(path.join(root, "dist"), { recursive: true });
if (process.argv.includes("--site")) {
  const site = path.join(root, "site");
  await mkdir(site, { recursive: true });
  await writeFile(path.join(site, "index.html"), html);
  await writeFile(path.join(site, "state.json"), raw);
  await writeFile(path.join(site, ".nojekyll"), "");
  // positions complètes de la dernière collecte : la page s'en sert pour montrer ce qui a bougé depuis
  try { const last = JSON.parse(await readFile(path.join(root, "data", "last.json"), "utf8")); await writeFile(path.join(site, "positions.json"), JSON.stringify({ at: last.at, hl: last.hl })); } catch {}
  // fichiers de data/paper publiés tels quels (ligues, Zephyr, Shadow-Opt…) ; ceux du livre « Paper trading LLM » retiré le
  // 11/12/2026 restent publiés comme historiques figés, copiés seulement s'ils existent (votes limités aux 1 000 dernières lignes)
  const { PUBLIC_PAPER_FILES } = await import("../lib/paper/store.mjs");
  await mkdir(path.join(site, "paper"), { recursive: true });
  let nPaper = 0;
  for (const f of PUBLIC_PAPER_FILES) {
    try {
      let b = await readFile(path.join(root, "data", "paper", f), "utf8");
      if (f === "model_votes.jsonl") b = b.trimEnd().split(/\r?\n/).slice(-1000).join("\n") + "\n";
      await writeFile(path.join(site, "paper", f), b); nPaper++;
    } catch {}
  }
  console.log("site/paper :", nPaper, "fichiers");
  // carnet des stratégies : page autonome ouverte depuis X Alpha (nouvel onglet), avec la feuille de style du site
  for (const f of ["studio.html", "studio-core.js", "studio.js"]) await writeFile(path.join(site, f), await pub(f));
  await writeFile(path.join(site, "ledger.html"), await pub("ledger.html"));
  for (const f of ["agentic-trading.html", "agentic-live.css", "agentic-live.js", "agentic-core.js", "agentic-status.json", "agentic-bench.json", "agentic-ablation.json", "agentic-essais.html", "agentic-trading.css", "agentic-trading.js", "agentic-engine.js", "agentic-demo.json", "agentic-claude-demo.json", "agentic-fusion.js", "agentic-fusion-demo.json"]) await writeFile(path.join(site, f), await pub(f));
  for (const f of ["prop-lab.html", "prop-lab.css", "prop-lab-view.js", "prop-lab-results.json"]) {
    await writeFile(path.join(site, f), await pub(f));
  }
  await writeFile(path.join(site, "app.css"), css);
  // habillage et navigation communs aux pages autonomes ; police hébergée avec le site (Archivo, licence OFL jointe)
  await writeFile(path.join(site, "ui.css"), ui);
  for (const d of ["fonts", "vendor"]) await mkdir(path.join(site, d), { recursive: true });
  // vitrine : page de présentation, films et scène 3D ; rien n'est chargé par le terminal
  await mkdir(path.join(site, "media"), { recursive: true });
  for (const f of ["vitrine.html", "preuves.html", "vitrine.css", "vitrine.js", "vitrine-scene.js", "survey.js", "descent.css", "descent.js", "media/descent.jpg", "media/hadal-wide.webp", "media/hadal-mobile.webp", "crible-core.js", "crible.js", "vendor/three.min.js", "vendor/three.LICENSE.txt", "vendor/ScrollTrigger.min.js", "media/crible.webp", ...["signal", "decision", "validation", "m-signal", "m-decision", "m-validation"].flatMap((x) => [`media/${x}.webp`, `media/${x}.mp4`])]) await writeFile(path.join(site, f), await readFile(path.join(root, "public", f)));
  for (const f of ["nav.js", "motion.js", "vendor/gsap.min.js", "fonts/archivo.woff2", "fonts/OFL.txt"]) await writeFile(path.join(site, f), await readFile(path.join(root, "public", f)));
  console.log("site/ledger.html + app.css");
  console.log("site/index.html", (html.length / 1024) | 0, "KB · site/state.json", (raw.length / 1024) | 0, "KB");
} else if (process.argv.includes("--artifact")) {
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1].replace(/<meta charset[^>]*>\s*|<meta name="viewport"[^>]*>\s*/g, "");
  const body = html.match(/<body>([\s\S]*)<\/body>/)[1];
  html = `${head.replace("<title>", '<meta name="claude:viewport-fit-sides" content="cover">\n<title>')}\n${body}`;
  await writeFile(path.join(root, "dist/snapshot-fragment.html"), html);
  console.log("dist/snapshot-fragment.html", (html.length / 1024) | 0, "KB");
} else { await writeFile(path.join(root, "dist/snapshot.html"), html); console.log("dist/snapshot.html", (html.length / 1024) | 0, "KB"); }
process.exit(0);
