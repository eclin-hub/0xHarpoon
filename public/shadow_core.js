"use strict";
/* Shadow-Opt vs Classique · modèle de présentation (pur, sans DOM : testé dans test/paper/shadow_opt.test.mjs).
   Source : paper/shadow_opt.json (scripts/paper.mjs, lib/paper/shadow_opt.mjs). Une paire = jumeau (paramètres gelés du
   parent D2 / D3) et challenger (centroïde de plateau, clone témoin ou réglage manuel), deux carnets neufs de 10 000 $ au
   même t₀, mêmes actifs, mêmes garde-fous. */
const ShadowCore = (() => {
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const fr = (x, d = 2) => (num(x) == null ? "—" : x.toFixed(d).replace(".", ","));
  const pct = (x, d = 1) => (num(x) == null ? "—" : (x * 100).toFixed(d).replace(".", ",") + " %");
  const sgn = (x, d = 2) => (num(x) == null ? "—" : (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d).replace(".", ","));
  const pts = (x, d = 1) => (num(x) == null ? "—" : (x >= 0 ? "+" : "−") + Math.abs(x * 100).toFixed(d).replace(".", ",") + " pt");
  const LABEL = { score_above: "seuil d'entrée", stop_atr: "stop (ATR)", take_profit_atr: "objectif (ATR)", max_hold_hours: "max_hold", horizon_hours: "horizon" };
  const isHours = (p) => /hours$/.test(p);
  // « lookback : 5 → 14 » ; heures suffixées ; bloc rappelé quand deux blocs ont le même paramètre
  function diffText(diff, blueprint) {
    const d = Array.isArray(diff) ? diff : [];
    const keyOf = (p) => p.split(".").at(-1), dup = (k) => d.filter((x) => keyOf(x.path) === k).length > 1;
    return d.map((x) => {
      const k = keyOf(x.path), m = x.path.match(/^blocks\.(\d+)\./), blk = m ? blueprint?.blocks?.[+m[1]]?.type : null;
      const name = (LABEL[k] || k) + (blk && dup(k) ? ` (${blk})` : ""), u = isHours(x.path) ? " h" : "";
      const f = (v) => (num(v) == null ? String(v ?? "—") : String(v).replace(".", ","));
      return { name, block: blk, from: f(x.from) + u, to: f(x.to) + u, text: `${name} : ${f(x.from)}${u} → ${f(x.to)}${u}` };
    });
  }
  const SOURCE = { plateau: { label: "challenger · plateau", tone: "cyan" }, "témoin": { label: "clone témoin", tone: "neutral" }, manuel: { label: "manuel (pilote)", tone: "violet" } };
  // courbe d'équité ramenée à ≤ n points (t, équité)
  const thin = (c, n = 120) => { const a = Array.isArray(c) ? c.filter((x) => Array.isArray(x) && num(x[1]) != null) : []; if (a.length <= n) return a; const s = (a.length - 1) / (n - 1); return Array.from({ length: n }, (_, k) => a[Math.round(k * s)]); };
  function verdict(pr, b, o) {
    const n = Math.min(b?.trades ?? 0, o?.trades ?? 0);
    if (n < 5) return { text: `trop tôt (${n} trade${n > 1 ? "s" : ""} au moins d'un côté)`, tone: "neutral" };
    const up = (pr?.dReturn ?? 0) > 0 && (pr?.dPF ?? 0) > 0, down = (pr?.dReturn ?? 0) < 0 && (pr?.dPF ?? 0) < 0;
    return up ? { text: "challenger devant", tone: "up" } : down ? { text: "référence devant", tone: "down" } : { text: "équivalent", tone: "warn" };
  }
  function pairsModel(data, { now = Date.now() } = {}) {
    const P = Array.isArray(data?.pairs) ? data.pairs : [];
    const day = (t) => (t ? new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
    const rows = P.map((p) => {
      const b = p.base?.metrics || {}, o = p.opt?.metrics || {}, pr = p.paired || {}, s = p.selection || {}, src = SOURCE[p.source] || SOURCE["témoin"];
      const hours = p.t0 ? Math.max(0, Math.round((now - Date.parse(p.t0)) / 3600e3)) : null;
      const sel = p.source === "plateau" ? `plateau de ${s.plateau?.size ?? "?"} cellules · PF hors Labo ${fr(s.base?.oosPF)} → ${fr(s.chosen?.oosPF)} (${s.chosen?.oosTrades ?? "?"} trades) · ${s.tried ?? "?"} réglages`
        : p.source === "manuel" ? String(s.reason || "réglage manuel") : `${s.reason || "aucun plateau"}${s.tried ? ` · ${s.tried} réglages` : ""}`;
      const arm = (m) => ({ pf: fr(m.profitFactor), ret: pct(m.totalReturn, 2), retTone: num(m.totalReturn) == null ? "" : m.totalReturn >= 0 ? "up" : "down", dd: pct(m.maxDrawdown), trades: m.trades ?? 0, win: pct(m.winRate, 0), equity: num(m.equity) });
      return { id: String(p.id), parent: String(p.parentName || p.parentId), parentId: String(p.parentId), division: p.division || "—", live: p.status === "live",
        status: p.status === "live" ? "en cours" : `gelée${p.frozenReason ? ` · ${p.frozenReason}` : ""}`, source: src.label, sourceTone: src.tone,
        t0: day(p.t0), hours, diff: diffText(p.diff, p.base?.blueprint), selection: sel, base: arm(b), opt: arm(o),
        delta: { pf: sgn(pr.dPF), pfTone: num(pr.dPF) == null ? "" : pr.dPF >= 0 ? "up" : "down", ret: pts(pr.dReturn, 2), retTone: num(pr.dReturn) == null ? "" : pr.dReturn >= 0 ? "up" : "down",
          dd: pts(pr.dMaxDD), ddTone: num(pr.dMaxDD) == null ? "" : pr.dMaxDD <= 0 ? "up" : "down", corr: fr(pr.corr), corrTitle: num(pr.corr) == null ? "corrélation : moins de 10 heures communes" : "corrélation des rendements horaires référence / challenger" },
        verdict: verdict(pr, b, o), curves: { base: thin(p.base?.book?.curve), opt: thin(p.opt?.book?.curve) } };
    }).sort((x, y) => (y.live - x.live) || (y.division === "D3") - (x.division === "D3") || (x.source === "témoin") - (y.source === "témoin"));
    const live = rows.filter((r) => r.live);
    return { empty: !rows.length, rows, queue: Array.isArray(data?.queue) ? data.queue.map(String) : [], at: data?.updatedAt || null,
      stats: { pairs: live.length, challengers: live.filter((r) => r.source !== "clone témoin").length, ahead: live.filter((r) => r.verdict.tone === "up").length, behind: live.filter((r) => r.verdict.tone === "down").length },
      log: (Array.isArray(data?.log) ? data.log : []).slice(-8).reverse().map((x) => ({ at: day(x.at), text: String(x.text || "") })) };
  }
  return { pairsModel, diffText, verdict };
})();
if (typeof globalThis !== "undefined") globalThis.ShadowCore = ShadowCore;
