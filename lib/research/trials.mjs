// Journal des essais : une ligne par recherche enregistrée. Un fichier d'hypothèse sans ligne, ou changé depuis, fait échouer les tests.
import { sha256, canon } from "./sealed_log.mjs";
export const KEYS = ["id", "enregistré", "commit", "fichier", "empreinte", "configurations", "comparaisons", "réserve", "état", "résultat"];
export const parseTrials = (text) => text.trim().split(/\r?\n/).map((l) => JSON.parse(l));
export function auditTrials(rows, files) {
  const bad = [], last = new Map(), first = new Map(); rows.forEach((r, i) => { const miss = KEYS.filter((k) => !Object.hasOwn(r, k)); if (miss.length) bad.push(`ligne ${i + 1} : manque ${miss.join(", ")}`); for (const k of ["configurations", "comparaisons"]) if (r[k] !== null && !(Number.isInteger(r[k]) && r[k] >= 0)) bad.push(`ligne ${i + 1} : ${k}`); const f = first.get(r.id); if (f && (f.empreinte !== r.empreinte || f.commit !== r.commit)) bad.push(`${r.id} : enregistrement changé, nouvel identifiant exigé`); if (!f) first.set(r.id, r); last.set(r.id, r); });
  for (const [name, j] of Object.entries(files)) { const r = last.get(j.id); if (!r) bad.push(`${name} : absent du journal des essais`); else if (r.empreinte !== null && r.empreinte !== sha256(canon(j)).slice(0, 16)) bad.push(`${name} : contenu différent de l'enregistrement`); }
  const L = [...last.values()], known = L.filter((r) => r.configurations !== null); return { bad, essais: L.length, configurations: known.reduce((s, r) => s + r.configurations, 0), inconnues: L.length - known.length, réservesOuvertes: L.filter((r) => r.réserve === "ouverte").length };
}
