// Table canonique des actifs Hyperliquid : quel risque porte chaque instrument (perp principal, perp HIP-3, jeton au comptant) ?
// Module pur, alimenté par les seules métadonnées publiques. Aucun portefeuille, aucun branchement au moteur.
//
// Un nom ne prouve rien : le jeton comptant PUMP n'est pas l'actif du perp PUMP. Un rapprochement demande un nom candidat ET,
// dans le même instantané, un prix à maxGap près avec assez de volume. Sinon « inconnu » avec son motif, jamais zéro.
export const ASSET_CFG = Object.freeze({ maxGap: 0.01, minVolumeUsd: 1000 });
const num = (x) => (x === null || x === undefined || x === "" ? NaN : Number(x));
const gapOf = (a, b) => (a > 0 && b > 0 ? Math.abs(a / b - 1) : NaN);

// perps : [{ dex: null | "xyz", meta, ctxs }] (metaAndAssetCtxs) ; spot : [spotMeta, ctxs] (spotMetaAndAssetCtxs) ; readAt : heure de
// réception de la dernière réponse. → { readAt, perps, tokens, pairs } ; chaque instrument :
// { id, venue, base | null, unit (unités de base par contrat), px (prix d'une unité de base), status, reason }
export function buildAssetMap({ perps, spot, readAt }, cfg = ASSET_CFG) {
  if (!Number.isFinite(readAt)) throw new Error("heure de lecture absente");
  const P = new Map(), T = new Map(), pairs = new Map();
  const put = (id, x) => { if (P.has(id)) throw new Error(`perp en double : ${id}`); P.set(id, { id, ...x }); };
  for (const { dex, meta, ctxs } of [...perps].sort((a, b) => (a.dex ? 1 : 0) - (b.dex ? 1 : 0) || String(a.dex).localeCompare(String(b.dex)))) meta.universe.forEach((u, i) => {
    const px = num(ctxs?.[i]?.markPx), vol = num(ctxs?.[i]?.dayNtlVlm);
    if (!dex) {
      const k = /^k[A-Z]/.test(u.name), unit = k ? 1000 : 1, base = k ? u.name.slice(1) : u.name, ok = !u.isDelisted && px > 0;
      return put(u.name, { venue: "perp", base: ok ? base : null, unit, px: px / unit, status: ok ? "prouvé" : "inconnu", reason: ok ? null : u.isDelisted ? "retiré de la cote" : "sans prix" });
    }
    const name = u.name.includes(":") ? u.name.split(":").slice(1).join(":") : u.name, id = `${dex}:${name}`;
    if (u.isDelisted || !(px > 0)) return put(id, { venue: "hip3", base: null, unit: 1, px, status: "inconnu", reason: u.isDelisted ? "retiré de la cote" : "sans prix" });
    // même nom sur une autre place : un seul risque si les prix concordent. Homonyme non vérifiable (volume faible) ou à un autre prix
    // (autre échelle, autre échéance, autre chose) : inconnu, car le compter à part ferait croire à un second pari.
    const same = [...P.values()].filter((x) => x.base && x.px > 0 && (x.id === name || (x.venue === "hip3" && x.id.split(":")[1] === name)));
    const twin = vol >= cfg.minVolumeUsd ? same.find((x) => gapOf(px, x.px) <= cfg.maxGap) : null;
    if (same.length && !twin) return put(id, { venue: "hip3", base: null, unit: 1, px, status: "inconnu", reason: vol >= cfg.minVolumeUsd ? `même nom, autre prix que ${same[0].id}` : `homonyme de ${same[0].id}, volume trop faible pour vérifier` });
    put(id, { venue: "hip3", base: twin ? twin.base : id, unit: 1, px, status: "prouvé", reason: twin ? `même nom et même prix que ${twin.id}` : null });
  });
  const [sm, sc] = spot, ctx = new Map((sc || []).map((c) => [c.coin, c])), market = new Map();
  // l'indice d'un jeton n'est pas son rang dans la liste ; plusieurs paires : la plus échangée contre USDC fait foi
  for (const u of sm.universe) {
    const c = ctx.get(u.name), [tok, quote] = u.tokens, x = { px: num(c?.midPx ?? c?.markPx), vol: num(c?.dayNtlVlm) };
    pairs.set(u.name, tok);
    if (quote === 0 && !((market.get(tok)?.vol ?? -1) >= x.vol)) market.set(tok, x);
  }
  for (const t of sm.tokens) {
    const row = { id: `spot:${t.index}`, venue: "spot", name: t.name, tokenId: t.tokenId ?? null, unit: 1 }, no = (reason, px = NaN) => T.set(t.index, { ...row, base: null, px, status: "inconnu", reason });
    if (T.has(t.index)) throw new Error(`jeton en double : ${t.index}`);
    if (t.index === 0) { T.set(0, { ...row, base: "USDC", px: 1, status: "prouvé", reason: "monnaie de règlement" }); continue; }
    const m = market.get(t.index), unit = /^U[A-Z]/.test(t.name) && /^Unit /.test(t.fullName ?? "") ? t.name.slice(1) : null;
    const cand = [...P.values()].filter((x) => x.venue === "perp" && x.base && (x.base === t.name || x.base === unit));
    if (!m || !(m.px > 0)) { no("sans paire USDC cotée"); continue; }
    if (!cand.length) { no("aucun perp de ce nom", m.px); continue; }
    if (!(m.vol >= cfg.minVolumeUsd)) { no("volume trop faible pour vérifier le prix", m.px); continue; }
    const hit = cand.filter((x) => gapOf(m.px, x.px) <= cfg.maxGap);
    if (hit.length !== 1) { no(hit.length ? "plusieurs perps possibles" : `même nom, autre prix que ${cand[0].id}`, m.px); continue; }
    T.set(t.index, { ...row, base: hit[0].base, px: m.px, status: "prouvé", reason: `prix à ${(gapOf(m.px, hit[0].px) * 1e4).toFixed(0)} pb de ${hit[0].id}` });
  }
  return { readAt, perps: P, tokens: T, pairs };
}

// Table utilisable à l'heure t : la dernière lue au plus tard à t. Une position passée n'utilise jamais une table postérieure.
export const mapAt = (maps, t) => maps.filter((m) => m.readAt <= t).sort((a, b) => b.readAt - a.readAt)[0] ?? null;

// coin : nom de l'API (BTC, xyz:NVDA, @142, PURR/USDC) ; { token } : indice d'un solde au comptant. Un nom nu désigne toujours un perp :
// HYPE au comptant se demande par son indice.
export function resolveAsset(map, ref) {
  const token = typeof ref === "object" ? ref?.token : map.pairs.get(ref);
  return (token !== undefined ? map.tokens.get(token) : map.perps.get(ref)) ?? { id: String(token ?? ref), base: null, status: "inconnu", reason: "absent de l'instantané" };
}

// positions : [{ ref, size }], size signée, au même instant t. Un risque par actif de base, toutes places confondues.
// → { at, tableAt, cashUsd, risks: { base → { qty, usd, legs } }, netUsd, grossUsd, unknown: [{ id, reason, usd | null }], complete }
// complete = false : l'exposition totale n'est pas connue, la lire comme un minimum de lignes et non comme « sans position ».
export function exposure(maps, positions, t) {
  const map = mapAt(maps, t);
  if (!map) return { at: t, tableAt: null, cashUsd: null, risks: {}, netUsd: null, grossUsd: null, unknown: positions.map((p) => ({ id: JSON.stringify(p.ref), reason: "aucune table à cette date", usd: null })), complete: false };
  const risks = {}, unknown = []; let cashUsd = 0;
  for (const { ref, size } of positions) {
    const a = resolveAsset(map, ref);
    if (!Number.isFinite(size)) { unknown.push({ id: a.id, reason: "taille illisible", usd: null }); continue; }
    if (size === 0) continue;
    if (!a.base) { unknown.push({ id: a.id, reason: a.reason, usd: a.px > 0 ? size * a.px * (a.unit ?? 1) : null }); continue; }
    if (a.base === "USDC") { cashUsd += size; continue; }
    const r = (risks[a.base] ??= { qty: 0, usd: 0, legs: 0 }), qty = size * a.unit;
    r.qty += qty; r.usd += qty * a.px; r.legs++;
  }
  const usd = Object.values(risks).map((r) => r.usd);
  return { at: t, tableAt: map.readAt, cashUsd, risks, netUsd: usd.reduce((s, x) => s + x, 0), grossUsd: usd.reduce((s, x) => s + Math.abs(x), 0), unknown, complete: !unknown.length };
}
