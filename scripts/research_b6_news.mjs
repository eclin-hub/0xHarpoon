// B6 : titres anglais de GDELT vus dans les 4 heures avant chaque décision, regroupés par titre avec le nombre de sites. Hors Git. Citation : The GDELT Project, https://www.gdeltproject.org/
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { DIR } from "./research_ablation_data.mjs";
import { clean } from "../lib/research/b5.mjs";
import { H, span, stamps, tags, TEST, TRAIN } from "../lib/research/b6.mjs";
const OUT = path.join(DIR, "b6-news"), iso = (t) => new Date(t).toISOString(), key = (t) => iso(t).replace(/[-:T]/g, "").slice(0, 14); await mkdir(OUT, { recursive: true }); let total = 0;
for (const d of [...span(TEST), ...span(TRAIN)]) {
  const f = path.join(OUT, iso(d).slice(0, 10) + ".json"); if (await readFile(f).catch(() => null)) continue; const q = stamps(d), G = new Map(); let files = 0, failed = 0, articles = 0, bytes = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (q.length) { const t = q.shift(); let b = null; for (let k = 0; k < 3; k++) { try { const r = await fetch(`https://data.gdeltproject.org/gdeltv3/gal/${key(t)}.gal.json.gz`, { signal: AbortSignal.timeout(40000) }); if (r.status === 404) { b = 0; break; } if (r.status === 200) { b = Buffer.from(await r.arrayBuffer()); break; } } catch {} await new Promise((ok) => setTimeout(ok, 1500 * (k + 1))); } if (b === 0) continue; if (!b) { failed++; continue; } let L; try { L = gunzipSync(b).toString("utf8").split("\n"); } catch { failed++; continue; } files++; bytes += b.length;
    for (const l of L) { if (!/"lang"\s*:\s*"en"/.test(l)) continue; articles++; let a; try { a = JSON.parse(l); } catch { continue; } const title = clean(String(a.title ?? "").replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (s, h, n) => ((h ? parseInt(h, 16) : +n) > 0x10ffff ? " " : s))); if (title.length < 20) continue; const g = tags(title); if (!g.crypto && !g.macro) continue; const date = Date.parse(a.date); if (Number.isFinite(date) && (date < t - 48 * H || date > t + H)) continue; const id = title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 50), x = G.get(id); if (x) { x.sites.add(a.domain); if (t < x.seen) x.seen = t; } else G.set(id, { seen: t, title, ...g, sites: new Set([a.domain]) }); } } }));
  const hits = [...G.values()].map((x) => ({ ...x, sites: x.sites.size })).sort((a, b) => a.seen - b.seen || (a.title < b.title ? -1 : 1)); await writeFile(f, JSON.stringify({ day: iso(d), readAt: iso(Date.now()), files, failed, articles, bytes, hits })); total += bytes; console.log(iso(d).slice(0, 10), "fichiers", files, "échecs", failed, "articles", articles, "crypto", hits.filter((x) => x.crypto).length, "macro", hits.filter((x) => x.macro).length, "Mo", Math.round(total / 1e6));
}
console.log("fini");
