// Sort réel de chaque ordre et référence sans risque, lus du journal scellé sans y toucher ni modifier le moteur de rejeu.
import { replay } from "./agentic_lab.mjs";
// Un rejeu par décision, arrêté au relevé de la décision suivante : la différence de compteurs dit ce que l'ordre est devenu.
export function orderFates(ticks, schedule, spec, keep = 24) {
  const from = Math.max(0, schedule.length - keep), upTo = (k) => (k < 0 ? { fills: 0, expired: 0 } : replay(ticks.slice(0, (schedule[k + 1]?.i ?? ticks.length - 1) + 1), schedule.slice(0, k + 1), spec));
  let a = upTo(from - 1); return schedule.map((d, k) => {
    if (k < from) return null; const b = upTo(k), f = b.fills - a.fills, x = b.expired - a.expired; a = b;
    if (d.target === null) return "maintien"; if (x > 0) return "expiré"; if (f > 0) return "exécuté";
    return ticks.slice(d.i + 1, (schedule[k + 1]?.i ?? ticks.length - 1) + 1).some((t) => t.market?.[spec.asset]?.status === "ok") ? "inchangé" : "en attente";
  });
}
// Registre des taux : chaque valeur vaut à partir du relevé qui l'a reçue, jamais avant. Dérivé d'un journal scellé, il ne peut que s'allonger.
export function rateLedger(ticks, id = "DGS3MO") {
  const L = []; let seenAt = null;
  for (const t of ticks) { const r = t.macro?.fred?.status === "ok" ? t.macro.fred.series?.find((x) => x.id === id) : null; if (!r || !Number.isFinite(r.value)) continue; seenAt = t.receivedAt; const p = L.at(-1); if (!p || p.pct !== r.value || p.observation !== r.observation) L.push({ from: t.receivedAt, pct: r.value, observation: r.observation }); }
  return L.length ? { ledger: L, seenAt } : null;
}
// Point de départ commun au gain et au taux : premier relevé où l'essai a commencé et où un taux est connu.
export function reference(ticks, schedule, spec, startAt, rates) {
  if (!rates) return null; const k = ticks.findIndex((t) => t.receivedAt >= Math.max(startAt, rates.ledger[0].from)); if (k < 0) return null;
  return { at: ticks[k].receivedAt, net: Math.round((replay(ticks.slice(0, k + 1), schedule, spec).equity.at(-1).e - spec.capital) * 100) / 100 };
}
/* ---------- du flux à la décision ---------- */
const SRC = { fed: "Fed", ecb: "BCE", boj: "BoJ", bok: "BoK", bea: "BEA" }, VAL = { macro: ["DGS3MO", "DGS2", "DGS10", "DFII10", "VIXCLS"], alfred: ["CPIAUCSL"], ecb_rate: ["DFR"] };
// Trois faits distincts par source : dernier événement publié, éléments éligibles au dernier créneau, éléments vraiment remis à un décideur qui a répondu.
export function usage(records, armsSpec) {
  const packs = records.filter((r) => r.type === "arm_pack"), p = packs.at(-1), p2 = records.findLast((r) => r.type === "pack"), said = (f) => records.some(f);
  const armOk = (block) => !!p && said((r) => r.type === "arm_decision" && r.slot === p.slot && !r.unavailable && (block === null || armsSpec?.arms[r.arm]?.includes(block))), agentOk = !!p2 && said((r) => r.type === "agent_decision" && r.slot === p2.slot);
  const out = {}, S = records.filter((r) => r.type === "sources"), at = p?.receivedAt ?? null;
  const put = (id, eligible, used, slot) => { out[id] = { ...out[id], eligible, used, slot }; };
  for (const r of S) for (const [id, s] of Object.entries(r.sources)) if (s.status === "ok" && Number.isFinite(s.lastAt) && s.lastAt <= r.receivedAt) out[id] = { ...out[id], lastEventAt: Math.max(out[id]?.lastEventAt ?? 0, s.lastAt) };
  if (p && armsSpec) {
    const o = p.blocks.officiel, ok = armOk("officiel") && o.status === "ok";
    for (const [id, name] of Object.entries(SRC)) { const seen = new Set(S.filter((r) => r.receivedAt <= at).flatMap((r) => r.sources[id]?.items ?? []).filter((x) => x.firstSeen <= at && x.publishedAt <= at && at - x.publishedAt <= armsSpec.official.lookbackHours * 3600e3).map((x) => x.id)); put(id, seen.size, ok ? o.items.filter((x) => x.src === name).length : 0, p.slot); }
    for (const [id, keys] of Object.entries(VAL)) { const n = keys.filter((k) => o.values?.[k]).length; put(id, n, ok ? n : 0, p.slot); }
  }
  if (p2) { const n = p2.pack.items.length; put("news", n, agentOk && p2.pack.status === "ok" ? n : 0, p2.slot); out.news.lastEventAt = n ? Math.max(...p2.pack.items.map((x) => x.publishedAt ?? x.t).filter(Number.isFinite)) : null; if (!Number.isFinite(out.news.lastEventAt)) out.news.lastEventAt = null; }
  return out;
}
