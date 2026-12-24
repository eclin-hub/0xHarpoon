// Archive publique Binance (data.binance.vision, sans clé) : bougies d'un jour et financement des contrats perpétuels USDT. Hors Git, lecture seule.
// Cohorte fixée au départ : tout contrat présent en août 2020, y compris ceux retirés depuis. node scripts/research_b2_data.mjs
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import path from "node:path";
import { sha256 } from "../lib/research/sealed_log.mjs";
import { DIR } from "./research_ablation_data.mjs";
const FROM = "2020-08", TO = "2024-09", S3 = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision", OUT = path.join(DIR, "b2-binance.json"), RAW = path.join(DIR, "b2");
const months = []; for (let [y, m] = FROM.split("-").map(Number); ; m++) { if (m > 12) { y++; m = 1; } const s = `${y}-${String(m).padStart(2, "0")}`; months.push(s); if (s === TO) break; }
const get = async (u, bin) => { for (let k = 0; ; k++) try { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (r.status === 404) return null; if (!r.ok) throw new Error("HTTP " + r.status); return bin ? Buffer.from(await r.arrayBuffer()) : await r.text(); } catch (e) { if (k >= 3) throw e; await new Promise((ok) => setTimeout(ok, 500 * 2 ** k)); } };
export function unzip(b) { if (b.readUInt32LE(0) !== 0x04034b50) throw new Error("zip attendu"); const cd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2])), size = b.readUInt32LE(cd + 20), at = 30 + b.readUInt16LE(26) + b.readUInt16LE(28), raw = b.subarray(at, at + size); return (b.readUInt16LE(8) === 8 ? inflateRawSync(raw) : raw).toString("utf8"); }
export const loadB2 = async () => JSON.parse(await readFile(OUT, "utf8"));
if (process.argv[1] === import.meta.filename) {
  await mkdir(RAW, { recursive: true }); const list = async (prefix) => { const out = []; let mk = ""; for (;;) { const x = await get(`${S3}?delimiter=/&prefix=${prefix}${mk && "&marker=" + encodeURIComponent(mk)}`), L = [...x.matchAll(/<CommonPrefixes><Prefix>([^<]+)</g)].map((m) => m[1]); out.push(...L); if (!/<IsTruncated>true/.test(x)) return out; mk = x.match(/<NextMarker>([^<]+)/)?.[1] ?? L.at(-1); } };
  const all = (await list("data/futures/um/monthly/klines/")).map((p) => p.split("/").at(-2)).filter((s) => /^[A-Z0-9]+USDT$/.test(s)); console.log(all.length, "contrats USDT dans l'archive");
  const pool = async (L, n, f) => { const q = L.slice(); await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = q.shift()); ) await f(x); })); };
  const file = async (u) => { const f = path.join(RAW, u.split("/").at(-1).replace(".zip", ".csv")), old = await readFile(f, "utf8").catch(() => null); if (old !== null) return old; const b = await get(`https://data.binance.vision/data/futures/um/monthly/${u}`, true), t = b ? unzip(b) : ""; await writeFile(f, t); return t; }, k = (s, m) => `klines/${s}/1d/${s}-1d-${m}.zip`, fr = (s, m) => `fundingRate/${s}/${s}-fundingRate-${m}.zip`;
  const cohort = []; await pool(all, 24, async (s) => { if (await file(k(s, FROM))) cohort.push(s); }); cohort.sort(); console.log(cohort.length, "contrats présents en", FROM);
  const out = Object.fromEntries(cohort.map((s) => [s, { days: [], funding: [] }])), ms = (v) => Number(v) > 1e14 ? Number(v) / 1000 : Number(v), rows = (t) => t.split(/\r?\n/).filter((l) => /^\d/.test(l)).map((l) => l.split(","));
  await pool(cohort.flatMap((s) => months.map((m) => [s, m])), 32, async ([s, m]) => { const [a, b] = await Promise.all([file(k(s, m)), file(fr(s, m))]); for (const r of rows(a)) out[s].days.push([ms(r[0]), +r[1], +r[2], +r[3], +r[4], +r[7]]); for (const r of rows(b)) out[s].funding.push([Math.round(ms(r[0]) / 36e5) * 36e5, +r[2]]); });
  for (const s of cohort) for (const q of ["days", "funding"]) out[s][q] = [...new Map(out[s][q].map((r) => [r[0], r])).values()].sort((a, b) => a[0] - b[0]);
  const t = JSON.stringify(out); await writeFile(OUT, t); console.log("empreinte", sha256(t).slice(0, 16), "jours", cohort.reduce((n, s) => n + out[s].days.length, 0), "financements", cohort.reduce((n, s) => n + out[s].funding.length, 0)); for (const s of cohort) if (out[s].days.at(-1)[0] < Date.UTC(2024, 8, 29)) console.log("retiré :", s, new Date(out[s].days.at(-1)[0]).toISOString().slice(0, 10));
}
