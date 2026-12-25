// B5 : bougies d'une heure et financement des actions cotées sur Hyperliquid (interface publique, lecture seule), sous la moitié de la limite d'appels pour ne pas gêner le collecteur.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { DIR } from "./research_ablation_data.mjs";
import { DAY, days, FIRMS, universe } from "../lib/research/b5.mjs";
import { fetchJson, sleep } from "../lib/util.mjs";
const OUT = path.join(DIR, "b5-prix"); await mkdir(OUT, { recursive: true }); const post = (b) => fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b), timeout: 20000 }, 4), T0 = Date.UTC(2026, 5, 1), T1 = Date.UTC(2026, 11, 24, 14), B = {};
for (const s of Object.keys(FIRMS)) { const f = path.join(OUT, s + ".json"); let k = await readFile(f, "utf8").then(JSON.parse, () => null); if (!k) { k = ((await post({ type: "candleSnapshot", req: { coin: "xyz:" + s, interval: "1h", startTime: T0, endTime: T1 } })) ?? []).filter((x) => x.t < T1).map((x) => [x.t, +x.o, +x.c, Math.round(+x.v * +x.c)]); await writeFile(f, JSON.stringify(k)); await sleep(8000); } B[s] = new Map(k.map((x) => [x[0], x.slice(1)])); }
const U = [...new Set(days().flatMap((t) => universe(B, t)))]; console.log("sociétés cotées", Object.values(B).filter((x) => x.size).length, "retenues au moins un jour", U.length, U.join(" "), "| univers par jour :", days().map((t) => universe(B, t).length).join(" "));
for (const s of U) { const f = path.join(OUT, s + "-f.json"); if (await readFile(f).catch(() => null)) continue; const out = new Map(); for (let t = T0; t < T1; ) { const r = await post({ type: "fundingHistory", coin: "xyz:" + s, startTime: t, endTime: T1 }); if (!r?.length) break; for (const x of r) out.set(Math.round(x.time / 36e5) * 36e5, +x.fundingRate); t = r.at(-1).time + 1; await sleep(3000); if (r.length < 500) break; } await writeFile(f, JSON.stringify([...out])); }
console.log("fini");
