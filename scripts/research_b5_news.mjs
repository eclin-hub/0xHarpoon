// B5 : titres anglais de GDELT (Article List), par tranches de fichiers datés. Seuls les titres citant une société suivie sont gardés, hors Git. Citation : The GDELT Project, https://www.gdeltproject.org/
import { readFile, writeFile, mkdir, appendFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { DIR } from "./research_ablation_data.mjs";
import { clean, days, match, stamps } from "../lib/research/b5.mjs";
const OUT = path.join(DIR, "b5-news"), iso = (t) => new Date(t).toISOString(), key = (t) => iso(t).replace(/[-:T]/g, "").slice(0, 14); await mkdir(OUT, { recursive: true }); let total = 0;
for (const d of days()) {
  const f = path.join(OUT, iso(d).slice(0, 10) + ".json"); if (await readFile(f).catch(() => null)) continue; const q = stamps(d), hits = []; let files = 0, articles = 0, bytes = 0, failed = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (q.length) { const t = q.shift(); let b = null; for (let k = 0; k < 3; k++) { try { const r = await fetch(`https://data.gdeltproject.org/gdeltv3/gal/${key(t)}.gal.json.gz`, { signal: AbortSignal.timeout(40000) }); if (r.status === 404) { b = 0; break; } if (r.status === 200) { b = Buffer.from(await r.arrayBuffer()); break; } } catch {} await new Promise((ok) => setTimeout(ok, 1500 * (k + 1))); } if (b === 0) continue; if (!b) { failed++; continue; } files++; bytes += b.length; let L; try { L = gunzipSync(b).toString("utf8").split("\n"); } catch { failed++; continue; } for (const l of L) { if (!/"lang"\s*:\s*"en"/.test(l)) continue; articles++; let a; try { a = JSON.parse(l); } catch { continue; } const title = clean(a.title), m = title.length >= 15 ? match(title) : []; if (m.length && m.length <= 3) hits.push({ seen: t, date: Number.isFinite(Date.parse(a.date)) ? Date.parse(a.date) : null, domain: String(a.domain ?? "").slice(0, 60), title, firms: m }); } } }));
  hits.sort((a, b) => a.seen - b.seen || (a.title < b.title ? -1 : 1)); await writeFile(f, JSON.stringify({ day: iso(d), readAt: iso(Date.now()), files, failed, articles, bytes, hits })); total += bytes; console.log(iso(d).slice(0, 10), "fichiers", files, "échecs", failed, "articles", articles, "titres gardés", hits.length, "Mo", Math.round(bytes / 1e6), "total", Math.round(total / 1e6));
}
console.log("fini");
