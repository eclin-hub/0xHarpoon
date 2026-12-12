// Journal horaire léger de microstructure des perps crypto Hyperliquid (paper/perp_micro_tape.json, privé : non publié).
// Contourne l'absence d'historique public d'open interest (l'endpoint de statistiques répond 403) : à chaque cycle
// horaire, metaAndAssetCtxs est relevé de toute façon ; on en garde, pour le top 60 du volume 24 h, une ligne par heure
// et par actif, en colonnes numériques arrondies, sur 60 jours glissants.
//   colonnes : available_ts (heure du relevé, ms), openInterest ($), funding (taux horaire), dayNtlVlm ($), markPx,
//              midPx, impactBid, impactAsk (prix d'impact Hyperliquid : coût réel d'exécution à la taille d'impact)
// Pur : le cycle paper lit le fichier, appelle updateMicroTape et le réécrit, que le livre principal soit actif ou non.

export const TAPE_CFG = Object.freeze({ topN: 60, retentionDays: 60, minDaysForOi: 7, maxAgeAlign: 2 * 3600e3 });
export const TAPE_COLUMNS = Object.freeze(["available_ts", "openInterest", "funding", "dayNtlVlm", "markPx", "midPx", "impactBid", "impactAsk"]);
const H = 3600e3, DAY = 86400e3;
const sig = (x, d = 6) => (Number.isFinite(x) && x !== 0 ? Number(x.toPrecision(d)) : x === 0 ? 0 : null);

export const emptyTape = () => ({ version: 1, columns: [...TAPE_COLUMNS], updatedAt: null, symbols: {} });

/** Ajoute le relevé `markets` (fetchMarkets) pris à `now` : top N crypto par volume 24 h, une ligne par heure et actif
 *  (un second relevé dans la même heure remplace le premier), puis purge au-delà de la rétention. */
export function updateMicroTape(tape, markets, now = Date.now(), cfg = TAPE_CFG) {
  const t = tape?.version === 1 && tape.symbols ? { ...tape, symbols: { ...tape.symbols } } : emptyTape();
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
  t.updatedAt = top.length ? new Date(now).toISOString() : t.updatedAt;
  return t;
}

/** Jours couverts par le journal pour un actif (premier → dernier relevé) ; pour tout le journal sans symbole. */
export function tapeCoverageDays(tape, symbol = null) {
  const lists = symbol ? [tape?.symbols?.[symbol] ?? []] : Object.values(tape?.symbols ?? {});
  let lo = Infinity, hi = -Infinity;
  for (const rows of lists) if (rows.length) { lo = Math.min(lo, rows[0][0]); hi = Math.max(hi, rows.at(-1)[0]); }
  return hi > lo ? (hi - lo) / DAY : 0;
}

/** Open interest aligné sur des horodatages `ts` : dernier relevé connu au plus tard à t et vieux d'au plus 2 h, sinon NaN. */
export function alignTapeOi(tape, symbol, ts, { maxAge = TAPE_CFG.maxAgeAlign } = {}) {
  const rows = tape?.symbols?.[symbol] ?? [], out = new Array(ts.length).fill(NaN);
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
  const r = tape?.symbols?.[symbol]?.at(-1);
  return r && r[6] > 0 && r[7] > r[6] ? (r[7] - r[6]) / (r[7] + r[6]) : null;
}
