// Journal horaire léger de microstructure des perps crypto Hyperliquid (paper/perp_micro_tape.json, privé : non publié).
// Contourne l'absence d'historique public d'open interest (l'endpoint de statistiques répond 403) : à chaque cycle
// horaire, metaAndAssetCtxs est relevé de toute façon ; on en garde, pour le top 60 du volume 24 h, une ligne par heure
// et par actif, en colonnes numériques arrondies, sur 60 jours glissants.
//   colonnes logiques : available_ts (heure du relevé), openInterest ($), funding (taux horaire), dayNtlVlm ($), markPx,
//              midPx, impactBid, impactAsk
// Pur : le cycle paper lit le fichier, appelle updateMicroTape et le réécrit, que le livre principal soit actif ou non.
//
// Stockage v2 (compact, 43,6 o par ligne contre 80,6 en v1 sur 60 jours simulés à partir d'un relevé réel : −46 %) :
//   hours   : horodatages des relevés en secondes, une seule fois par cycle (partagés par tous les actifs)
//   symbols : { SYM: [[indice d'heure, OI en k$, funding × 1e8, volume 24 h en k$, midPx (6 chiffres significatifs),
//                     markPx, impactBid, impactAsk en millionièmes d'écart au mid (0,01 pb)]] }
//   Sans midPx, la colonne mid vaut null et la colonne markPx porte le prix brut. Le v1 (lignes brutes en ms) déjà écrit
//   sur la branche state est relu tel quel et réécrit en v2 au cycle suivant ; rowsOf rend toujours des lignes logiques.
//
// impactPxs (metaAndAssetCtxs) = [bidImpact, askImpact], chaînes décimales, bidImpact < midPx < askImpact : prix moyens
// d'un ordre au marché de la « taille d'impact » de Hyperliquid (de l'ordre de 6 000 $ hors BTC/ETH, 20 000 $ pour
// BTC/ETH, selon la documentation du funding). Le prix moyen d'exécution d'un ordre au marché ne peut que se dégrader quand
// la taille croît : le coût calculé à partir d'impactPxs est donc un MAJORANT prudent du coût réel d'un ticket de
// 1 000 € ≈ 1 078 $, jamais une sous-estimation.

export const TAPE_CFG = Object.freeze({ topN: 60, retentionDays: 60, minDaysForOi: 7, maxAgeAlign: 2 * 3600e3 });
export const TAPE_COLUMNS = Object.freeze(["available_ts", "openInterest", "funding", "dayNtlVlm", "markPx", "midPx", "impactBid", "impactAsk"]);
const H = 3600e3, DAY = 86400e3;
const sig = (x, d = 6) => (Number.isFinite(x) && x !== 0 ? Number(x.toPrecision(d)) : x === 0 ? 0 : null);
const fin = (x) => Number.isFinite(x);
export const TAPE_STORAGE_V2 = Object.freeze(["hourIndex", "openInterestK", "funding1e8", "dayNtlVlmK", "midPx", "markOff1e6", "impactBidOff1e6", "impactAskOff1e6"]);

export const emptyTape = () => ({ version: 2, columns: [...TAPE_STORAGE_V2], hours: [], updatedAt: null, symbols: {} });

const encodeRow = (r, hIdx) => {
  const [ts, oi, f, vol, mark, mid, ib, ia] = r, off = (p) => (fin(p) && mid > 0 ? Math.round((p / mid - 1) * 1e6) : null);
  return [hIdx, fin(oi) ? Math.round(oi / 1e3) : null, fin(f) ? Math.round(f * 1e8) : null, fin(vol) ? Math.round(vol / 1e3) : null,
    mid > 0 ? sig(mid) : null, mid > 0 ? off(mark) : sig(mark), off(ib), off(ia)];
};
const decodeRow = (e, hours) => {
  const mid = e[4], px = (o) => (fin(o) && mid > 0 ? sig(mid * (1 + o / 1e6)) : null);
  return [hours[e[0]] * 1000, fin(e[1]) ? e[1] * 1e3 : null, fin(e[2]) ? e[2] / 1e8 : null, fin(e[3]) ? e[3] * 1e3 : null,
    mid > 0 ? px(e[5]) : e[5] ?? null, mid ?? null, px(e[6]), px(e[7])];
};

/** Lignes logiques [available_ts (ms), openInterest, funding, dayNtlVlm, markPx, midPx, impactBid, impactAsk] d'un actif,
 *  quel que soit le format stocké (v1 brut ou v2 compact). */
export function rowsOf(tape, symbol) {
  const rows = tape?.symbols?.[symbol];
  if (!Array.isArray(rows)) return [];
  return tape.version === 2 ? rows.map((e) => decodeRow(e, tape.hours)) : rows;
}

/** Encode des lignes logiques par actif en v2 (heures partagées à la seconde, indices compacts). */
export function encodeTape(bySymbol, updatedAt = null) {
  const secs = [...new Set(Object.values(bySymbol).flatMap((rows) => rows.map((r) => Math.round(r[0] / 1000))))].sort((a, b) => a - b);
  const idx = new Map(secs.map((s, i) => [s, i])), symbols = {};
  for (const [k, rows] of Object.entries(bySymbol)) if (rows.length) symbols[k] = rows.map((r) => encodeRow(r, idx.get(Math.round(r[0] / 1000))));
  return { version: 2, columns: [...TAPE_STORAGE_V2], hours: secs, updatedAt, symbols };
}

/** Ajoute le relevé `markets` (fetchMarkets) pris à `now` : top N crypto par volume 24 h, une ligne par heure et actif
 *  (un second relevé dans la même heure remplace le premier), puis purge au-delà de la rétention. */
export function updateMicroTape(tape, markets, now = Date.now(), cfg = TAPE_CFG) {
  const ok = (tape?.version === 1 || tape?.version === 2) && tape.symbols;
  const by = {}; if (ok) for (const k of Object.keys(tape.symbols)) by[k] = rowsOf(tape, k);
  const t = { updatedAt: ok ? tape.updatedAt ?? null : null, symbols: by };
  const top = Object.values(markets || {}).filter((m) => m?.coin && !String(m.coin).includes(":") && m.vol > 0 && m.mark > 0)
    .sort((a, b) => b.vol - a.vol).slice(0, cfg.topN);
  const hour = Math.floor(now / H);
  for (const m of top) {
    const imp = Array.isArray(m.impact) && m.impact[0] > 0 && m.impact[1] > 0 ? m.impact : [null, null];
    const row = [now, sig(m.oi), sig(m.funding, 5), sig(m.vol), sig(m.mark), sig(m.mid ?? null), sig(imp[0]), sig(imp[1])];
    const rows = (t.symbols[m.coin] ?? []).slice();
    if (rows.length && Math.floor(rows.at(-1)[0] / H) === hour) rows[rows.length - 1] = row; else rows.push(row);
    t.symbols[m.coin] = rows;
  }
  const cut = now - cfg.retentionDays * DAY;
  for (const [k, rows] of Object.entries(t.symbols)) { const kept = rows.filter((r) => r[0] >= cut); if (kept.length) t.symbols[k] = kept; else delete t.symbols[k]; }
  return encodeTape(t.symbols, top.length ? new Date(now).toISOString() : t.updatedAt);
}

/** Jours couverts par le journal pour un actif (premier → dernier relevé) ; pour tout le journal sans symbole. */
export function tapeCoverageDays(tape, symbol = null) {
  const keys = symbol ? [symbol] : Object.keys(tape?.symbols ?? {});
  let lo = Infinity, hi = -Infinity;
  for (const k of keys) { const rows = rowsOf(tape, k); if (rows.length) { lo = Math.min(lo, rows[0][0]); hi = Math.max(hi, rows.at(-1)[0]); } }
  return hi > lo ? (hi - lo) / DAY : 0;
}

/** Open interest aligné sur des horodatages `ts` : dernier relevé connu au plus tard à t et vieux d'au plus 2 h, sinon NaN. */
export function alignTapeOi(tape, symbol, ts, { maxAge = TAPE_CFG.maxAgeAlign } = {}) {
  const rows = rowsOf(tape, symbol), out = new Array(ts.length).fill(NaN);
  let j = 0;
  for (let i = 0; i < ts.length; i++) {
    while (j + 1 < rows.length && rows[j + 1][0] <= ts[i]) j++;
    const r = rows[j];
    if (r && r[0] <= ts[i] && ts[i] - r[0] <= maxAge && Number.isFinite(r[1])) out[i] = r[1];
  }
  return out;
}

/** Demi-spread effectif à la taille d'impact du dernier relevé : (impactAsk − impactBid) / (impactAsk + impactBid). */
export function impactHalfSpread(tape, symbol) {
  const r = rowsOf(tape, symbol).at(-1);
  return r && r[6] > 0 && r[7] > r[6] ? (r[7] - r[6]) / (r[7] + r[6]) : null;
}
