// Journal scellé, ajout seul : une ligne JSON par enregistrement, chacune porte l'empreinte de la précédente. Toute ligne modifiée,
// retirée ou insérée casse la chaîne. Une écriture coupée par une panne n'est ni effacée ni réparée : la ligne abîmée reste, suivie
// d'un enregistrement « rupture » qui en donne l'empreinte.
import { createHash } from "node:crypto";
import { open, readFile, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
export const sha256 = (s) => createHash("sha256").update(s).digest("hex");
export const canon = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
const GENESIS = "0".repeat(64), seal = ({ hash, ...x }) => sha256(canon(x));

// texte → { records, head, seq, torn } ; torn : fin de fichier abîmée, pas encore signalée. Lève si la chaîne est fausse.
export function parseLog(text) {
  const lines = text.split("\n"), tail = lines.pop(), records = []; let head = GENESIS, seq = 0, bad = null;
  const read = (l) => { try { return JSON.parse(l); } catch { return null; } };
  for (const [i, l] of lines.entries()) {
    const r = read(l);
    if (!r?.hash) { if (bad !== null) throw new Error(`journal : ligne ${i + 1} illisible`); bad = l; continue; }
    if (r.hash !== seal(r) || r.prev !== head || r.seq !== seq || (bad !== null && (r.type !== "rupture" || r.torn !== sha256(bad)))) throw new Error(`journal : chaîne rompue à la ligne ${i + 1}`);
    bad = null; head = r.hash; seq++; records.push(r);
  }
  if (tail && bad !== null) throw new Error("journal : deux lignes abîmées de suite");
  return { records, head, seq, torn: tail || bad, open: !!tail };
}
export async function readLog(file) {
  try { return parseLog(await readFile(file, "utf8")); } catch (e) { if (e.code === "ENOENT") return parseLog(""); throw e; }
}
// Un seul écrivain : verrou exclusif, repris s'il a plus de staleMs (processus tué).
export async function withLock(file, fn, staleMs = 10 * 60e3) {
  await mkdir(path.dirname(file), { recursive: true }); const lock = file + ".lock";
  const s = await stat(lock).catch(() => null); if (s && Date.now() - s.mtimeMs > staleMs) await rm(lock, { force: true });
  let h; try { h = await open(lock, "wx"); } catch { throw new Error("journal verrouillé par un autre passage"); }
  try { return await fn(); } finally { await h.close(); await rm(lock, { force: true }); }
}
// À appeler sous verrou. → journal à jour
export async function append(file, items) {
  const cur = await readLog(file); let { head, seq } = cur, out = cur.open ? "\n" : "";
  const add = [...(cur.torn ? [{ type: "rupture", torn: sha256(cur.torn) }] : []), ...items].map((x) => { const r = { ...x, seq: seq++, prev: head }; r.hash = head = seal(r); return r; });
  if (!add.length) return cur;
  const h = await open(file, "a"); try { await h.appendFile(out + add.map((r) => canon(r) + "\n").join("")); await h.sync(); } finally { await h.close(); }
  return { records: [...cur.records, ...add], head, seq, torn: null, open: false };
}
