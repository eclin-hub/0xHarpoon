// Données publiques du rejeu d'ablation : bougies 4 h, financement horaire, FRED. Écrites hors Git (~/.harpoon-lab/cache). Lecture seule, cadence sous la limite de l'API.
import { writeFile, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fetchJson, fetchText, sleep } from "../lib/util.mjs";
export const COINS = ["BTC", "ETH", "xyz:GOLD", "xyz:CL", "xyz:SP500", "xyz:XYZ100", "xyz:NVDA"], DIR = path.join(homedir(), ".harpoon-lab", "cache");
const post = (b) => fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b), timeout: 15000 }, 3), END = Number(process.argv[2]) || Date.UTC(2026, 11, 23);
const file = (c) => path.join(DIR, `ablation-${c.replace(":", "_")}-${END}.json`);
if (process.argv[1] === import.meta.filename) {
  for (const id of ["DGS2", "VIXCLS", "DGS3MO"]) await writeFile(file(id), JSON.stringify((await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=2023-06-01`, {}, 3)).trim().split(/\r?\n/).slice(1).map((l) => l.split(",")).filter((x) => x[1] && x[1] !== ".").map(([d, v]) => [Date.parse(d), Number(v)]).filter(([t]) => t < END)));
  for (const coin of COINS) {
    if (await readFile(file(coin)).catch(() => null)) { console.log(coin, "déjà là"); continue; }
    const k = (await post({ type: "candleSnapshot", req: { coin, interval: "4h", startTime: END - 900 * 864e5, endTime: END - 1 } })).filter((x) => x.t + 4 * 3600e3 <= END).map((x) => [x.t, +x.o, +x.h, +x.l, +x.c, +x.v]), f = new Map();
    for (let t = k[0][0]; t < END; ) { const r = await post({ type: "fundingHistory", coin, startTime: t, endTime: END - 1 }); if (!r.length) break; for (const x of r) f.set(Math.round(x.time / 3600e3) * 3600e3, +x.fundingRate); t = r.at(-1).time + 1; if (r.length < 500) break; await sleep(3200); }
    await writeFile(file(coin), JSON.stringify({ coin, end: END, candles: k, funding: [...f] })); console.log(coin, k.length, f.size, new Date(k[0][0]).toISOString().slice(0, 10));
  }
}
export const load = async (c) => JSON.parse(await readFile(file(c), "utf8"));
