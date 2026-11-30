"use strict";
/* Markets — tout le marché, lu dans le navigateur, sans clé ni LLM (explorateur de X Alpha, onglet Mon Portefeuille).
   - Hyperliquid : liste des dex (perpDexs : marché principal + dex HIP-3 déployés par des builders), puis
     metaAndAssetCtxs pour chacun : cryptos, actions, indices, matières premières ;
   - Polymarket : marchés actifs de gamma-api (une ligne par issue : cote entre 0 et 1), triés par volume 24 h.
   Clés : Hyperliquid = nom du contrat (« BTC », « xyz:NVDA ») ; Polymarket = « PM:<conditionId>|<issue> ».
   Cache 60 s ; marks(keys) relit les prix des clés demandées. */
const Markets = (() => {
  const INFO = "https://api.hyperliquid.xyz/info", GAMMA = "https://gamma-api.polymarket.com", TTL = 60e3;
  const S = { list: null, at: 0, errors: [], pending: null, pmById: new Map() };
  const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
  const post = async (body) => { const r = await fetch(INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); if (!r.ok) throw new Error("Hyperliquid HTTP " + r.status); return r.json(); };
  const json = (s, d = []) => { try { return typeof s === "string" ? JSON.parse(s) : s ?? d; } catch { return d; } };

  async function hl() {
    let dexes = [null];
    try { const d = await post({ type: "perpDexs" }); dexes = [null, ...(Array.isArray(d) ? d.filter(Boolean).map((x) => x.name).filter(Boolean) : [])]; } catch (e) { S.errors.push("dex HIP-3 : " + e.message); }
    const out = [];
    await Promise.all(dexes.map(async (dex) => {
      try {
        const [meta, ctx] = await post({ type: "metaAndAssetCtxs", ...(dex ? { dex } : {}) });
        meta.universe.forEach((u, i) => {
          const c = ctx[i]; if (!c || u.isDelisted) return;
          const mark = num(c.markPx), prev = num(c.prevDayPx);
          if (!(mark > 0)) return;
          out.push({ key: u.name, venue: "hl", dex: dex || null, group: dex ? `HIP-3 · ${dex}` : "Hyperliquid", name: u.name, mark, chg: prev ? mark / prev - 1 : 0,
            vol: num(c.dayNtlVlm), oi: num(c.openInterest) * mark, funding: num(c.funding), maxLev: u.maxLeverage || 20 });
        });
      } catch (e) { S.errors.push(`Hyperliquid ${dex || "principal"} : ${e.message}`); }
    }));
    return out;
  }
  // issue : clé d'origine (« Yes ») gardée pour les prix ; libellé affiché en français
  const FR = { yes: "Oui", no: "Non" };
  const pmRow = (m, o, i) => ({ key: `PM:${m.cid}|${o.name}`, venue: "pm", group: "Polymarket", name: m.q, outcome: FR[String(o.name).toLowerCase()] || o.name, outcomeKey: o.name,
    mark: num(o.price), chg: i === 0 ? num(m.chg24) : -num(m.chg24), vol: num(m.vol24), oi: num(m.liq), id: m.id, idx: i, token: o.token, end: m.end, slug: m.slug, hist: m.hist?.[o.name] || null });
  const fromGamma = (m) => ({ id: String(m.id), cid: m.conditionId, q: m.question, slug: m.slug, end: m.endDate, vol24: num(m.volume24hr), liq: num(m.liquidity), chg24: num(m.oneDayPriceChange),
    outcomes: json(m.outcomes).map((name, i) => ({ name, price: num(json(m.outcomePrices)[i]), token: json(m.clobTokenIds)[i] || null })) });
  // 1. catalogue relayé par le runner GitHub Actions (Polymarket est bloqué en France par l'ANJ) : copie du site et copie de
  //    la branche state (rafraîchie toutes les 10 min par le tick rapide), la plus récente gagne ;
  // 2. lecture directe de gamma-api (fetch simple, sans en-tête : pas de requête préalable CORS), qui remplace les prix si
  //    elle aboutit (hors de France, ou réseau non filtré).
  async function pmCatalog() {
    const repo = (() => { const hst = location.hostname, seg = location.pathname.split("/").filter(Boolean)[0]; return hst.endsWith(".github.io") && seg ? `${hst.split(".")[0]}/${seg}` : "eclin-hub/0xHarpoon"; })();
    const urls = [`https://raw.githubusercontent.com/${repo}/state/paper/pm_catalog.json`, App?.PAGES ? "paper/pm_catalog.json" : "/api/paper/pm_catalog.json"];
    const got = await Promise.all(urls.map((u) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    return got.filter((c) => c?.markets?.length).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] || null;
  }
  async function pm() {
    const [cat, live] = await Promise.all([pmCatalog(),
      fetch(`${GAMMA}/markets?active=true&closed=false&limit=100&order=volume24hr&ascending=false`, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
    const byCid = new Map((cat?.markets || []).map((m) => [m.cid, m]));
    if (Array.isArray(live)) for (const g of live) { const m = fromGamma(g); if (!m.cid) continue; const old = byCid.get(m.cid); byCid.set(m.cid, old ? { ...old, ...m, hist: old.hist } : m); }
    S.pmSource = Array.isArray(live) ? "direct (gamma-api)" + (cat ? ` + relais GitHub` : "") : cat ? `relais GitHub (${new Date(cat.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })})` : null;
    if (!cat && !Array.isArray(live)) throw new Error("Polymarket inaccessible (blocage ANJ en France) et relais GitHub absent");
    const rows = [...byCid.values()].flatMap((m) => m.outcomes.map((o, i) => pmRow(m, o, i))).filter((x) => x.mark > 0 && x.mark < 1).sort((a, b) => b.vol - a.vol);
    for (const x of rows) S.pmById.set(x.key, x);
    return rows;
  }
  async function all({ force = false } = {}) {
    if (!force && S.list && Date.now() - S.at < TTL) return S.list;
    if (S.pending) return S.pending;
    S.errors = [];
    S.pending = (async () => {
      const [a, b] = await Promise.all([hl().catch((e) => { S.errors.push(e.message); return []; }), pm().catch((e) => { S.errors.push(e.message); return []; })]);
      S.list = [...a.sort((x, y) => y.vol - x.vol), ...b]; S.at = Date.now(); S.pending = null;
      return S.list;
    })();
    return S.pending;
  }
  // prix courants : Hyperliquid relu en entier (une requête par dex) ; Polymarket par marché (gamma /markets/<id>)
  async function marks(items, { force = true } = {}) {
    const out = {}, list = await all({ force });
    const by = new Map(list.map((x) => [x.key, x]));
    await Promise.all(items.map(async (it) => {
      const hit = by.get(it.key);
      if (hit) { out[it.key] = hit.mark; return; }
      if (it.venue === "pm" && S.pmById.has(it.key)) { out[it.key] = S.pmById.get(it.key).mark; return; }
      if (it.venue === "pm" && it.meta?.id != null) {
        try { const r = await fetch(`${GAMMA}/markets/${encodeURIComponent(it.meta.id)}`); if (r.ok) { const p = json((await r.json()).outcomePrices)[it.meta.idx ?? 0]; if (num(p) > 0) out[it.key] = num(p); } } catch {}
      }
    }));
    return out;
  }
  // recherche : tous les mots doivent apparaître (nom, issue, groupe)
  function search(list, q, { venue = "all", limit = 60 } = {}) {
    const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    return (list || []).filter((x) => (venue === "all" || (venue === "hip3" ? x.venue === "hl" && x.dex : venue === "hl" ? x.venue === "hl" && !x.dex : x.venue === venue))
      && words.every((w) => `${x.name} ${x.outcome || ""} ${x.group}`.toLowerCase().includes(w))).slice(0, limit);
  }
  return { all, marks, search, errors: () => S.errors, at: () => S.at, pmSource: () => S.pmSource || null };
})();
if (typeof globalThis !== "undefined") globalThis.Markets = Markets;
