// Project Orpheus · trois capteurs non orthodoxes (JS pur, 0 dépendance, 0 appel LLM, 0 appel réseau supplémentaire).
//
// 1. Sonification harmonique du carnet L2 (computeAcousticResonance)
//    DFT d'une suite numérique centrée (fenêtre de Hann) ; pureté spectrale = puissance du pic dominant et de ses
//    harmoniques (hors composante continue) / puissance totale. Une exécution mécanique (TWAP, iceberg rechargé à intervalle
//    fixe, échelle d'ordres régulière) concentre l'énergie sur une fréquence et ses multiples. Verdict MECHANICAL quand la
//    pureté dépasse le 97,5e centile de 199 permutations aléatoires de la même suite (test de surrogats) ET 0,35.
//    Appliquée à deux suites déjà collectées :
//      - spatiale : tailles des 20 premiers niveaux bid puis ask du carnet du cycle (échelles d'ordres périodiques) ;
//      - temporelle : variations horaires du déséquilibre (bids − asks) / (bids + asks) de ecology_state.json (≥ 16 points).
// 2. Entropie lexicale et effondrement de Zipf (measureCrowdHypnosis)
//    Posts X déjà collectés (x_cache.json), par ticker : fenêtre récente (2 h) contre référence (24 h). Tokens normalisés
//    (minuscules, sans URL, mention, nombre ni mot outil). Référence comparée à taille égale (tranches de 24 h du même
//    nombre de posts que la fenêtre récente). Mesures : indice de Herfindahl des tokens (HHI = Σ pᵢ²),
//    compressibilité (taux LZW : codes émis / caractères, plus bas = plus répétitif), pente de Zipf (log fréquence contre
//    log rang, 30 premiers rangs), diversité (types / tokens).
//    CROWD_HYPNOSIS quand, sur au moins 20 posts récents, le HHI dépasse 2 × la référence ET le taux LZW chute d'au
//    moins 15 % : le discours se replie sur quelques mots répétés en boucle. Sens du troupeau : biais moyen des posts
//    (champ bias du collecteur), sinon lexique haussier / baissier.
//    Saboteur Red-Team : 6e attaque HYPNOSIS_LOCK (critique) quand on entre dans le sens du discours hypnotisé.
// 3. Convexité et monotonie inter-strikes Polymarket (findPolymarketConvexityBugs)
//    Marchés à seuil lus par cross_venue.mjs, regroupés par actif, forme et échéance. Contraintes de pure cohérence :
//      touch_down / below : P croît avec le seuil K ; touch_up / above : P décroît avec K ;
//      barrière (touch_*) : à seuil égal, P croît avec l'échéance.
//    Violation au-delà de 1 point → bug de pricing. Exemple : P(dip 55k) > P(dip 57,5k) : acheter OUI 57,5k et NON 55k
//    coûte p₅₇,₅ + (1 − p₅₅) < 1 et paie au moins 1 dans tous les scénarios. Les cotes sont des cotes affichées (moyennes),
//    pas des prix de carnet exécutables : à vérifier sur le carnet avant tout pari.
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const H = 3600e3;
export const ORPHEUS_CFG = Object.freeze({ minN: 16, purityMin: 0.35, levels: 20, recentH: 2, baseH: 24, minPosts: 20, hhiMult: 2, lzwDrop: 0.15, tol: 0.01 });

/* ---------------- 1. DFT et pureté spectrale ---------------- */
export function dft(xs) {
  const n = xs.length, m = Math.floor(n / 2), out = [];
  for (let k = 0; k <= m; k++) { let re = 0, im = 0; for (let t = 0; t < n; t++) { const a = (2 * Math.PI * k * t) / n; re += xs[t] * Math.cos(a); im -= xs[t] * Math.sin(a); } out.push(re * re + im * im); }
  return out;   // puissance par fréquence k = 0 … N/2
}
// Pureté harmonique : énergie de la fondamentale k₀ et de ses harmoniques (2k₀, 3k₀, 4k₀ au plus ; ±1 fréquence voisine pour la fuite de
// la fenêtre de Hann) / énergie totale hors composante continue. Un iceberg rechargé tous les 4 niveaux est un train
// d'impulsions : son énergie se répartit sur une fréquence ET ses harmoniques.
function harmonicPurity(P) {
  const body = P.slice(1), m = body.length, tot = body.reduce((a, b) => a + b, 0);
  if (!(tot > 0)) return { purity: 0, k: null };
  // fondamentale : celle dont le jeu d'harmoniques (4 au plus, ±1 voisin) porte le plus d'énergie EN EXCÈS de ce qu'un
  // spectre plat y mettrait (taille du jeu / m) — le pic le plus haut peut être une harmonique (ex. Nyquist)
  let best = { purity: 0, k: null, excess: -Infinity };
  const top = Math.max(...body);
  for (let k0 = 1; k0 <= m; k0++) {
    if (Math.max(body[k0 - 2] ?? 0, body[k0 - 1], body[k0] ?? 0) < 0.2 * top) continue;   // la fondamentale doit porter de l'énergie
    const used = new Set();
    for (let h = k0, c = 0; h <= m && c < 4; h += k0, c++) for (const j of [h - 1, h, h + 1]) if (j >= 1 && j <= m) used.add(j);
    const e = [...used].reduce((a, j) => a + body[j - 1], 0) / tot, excess = e - used.size / m;
    if (excess > best.excess) best = { purity: e, k: k0, excess };
  }
  return { purity: best.purity, k: best.k, tot };
}
const hann = (v) => { const n = v.length, mean = v.reduce((a, b) => a + b, 0) / n; return v.map((x, t) => (x - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / (n - 1)))); };
// xs : suite numérique → { purity, peakBin, period, noiseLevel, pValue, verdict } ; null si trop courte.
// Significativité sans hypothèse de longueur : la même suite est permutée 199 fois (générateur déterministe) ; la pureté
// observée doit dépasser le 97,5e centile des permutations (noiseLevel) ET 0,35 pour conclure à une exécution mécanique.
export function computeAcousticResonance(xs, cfg = ORPHEUS_CFG) {
  const v = (xs || []).filter((x) => Number.isFinite(x));
  if (v.length < cfg.minN) return null;
  const n = v.length, obs = harmonicPurity(dft(hann(v)));
  if (!(obs.tot > 0)) return { purity: 0, peakBin: null, period: null, noiseLevel: null, pValue: null, verdict: "FLAT", n };
  let a = 0x9e3779b9 ^ n; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const sur = [];
  for (let r = 0; r < 199; r++) { const w = [...v]; for (let i = w.length - 1; i > 0; i--) { const j = Math.floor(u() * (i + 1)); [w[i], w[j]] = [w[j], w[i]]; } sur.push(harmonicPurity(dft(hann(w))).purity); }
  sur.sort((x, y) => x - y);
  const q95 = sur[Math.floor(0.975 * (sur.length - 1))], pValue = (sur.filter((x) => x >= obs.purity).length + 1) / (sur.length + 1);
  return { purity: r4(obs.purity), peakBin: obs.k, period: r4(n / obs.k), noiseLevel: r4(q95), pValue: r4(pValue), n,
    verdict: obs.purity > q95 && obs.purity >= cfg.purityMin ? "MECHANICAL" : "ORGANIC" };
}
// carnet L2 → suite spatiale (tailles des niveaux bid du plus proche au plus loin, puis ask) ; ecology → déséquilibre
export function acousticMap({ books = {}, ecology = null, cfg = ORPHEUS_CFG } = {}) {
  const out = {};
  for (const [coin, b] of Object.entries(books)) {
    const seq = [...(b?.bids || []).slice(0, cfg.levels).map(([, sz]) => sz), ...(b?.asks || []).slice(0, cfg.levels).map(([, sz]) => sz)];
    const r = computeAcousticResonance(seq, cfg);
    if (r) (out[coin] ??= {}).spatial = r;
  }
  for (const [coin, pts] of Object.entries(ecology?.coins || {})) {
    const imb = pts.filter((p) => p[2] > 0 && p[3] > 0).map((p) => (p[2] - p[3]) / (p[2] + p[3]));
    const d = imb.slice(1).map((x, i) => x - imb[i]);
    const r = computeAcousticResonance(d, cfg);
    if (r) (out[coin] ??= {}).temporal = r;
  }
  for (const v of Object.values(out)) v.mechanical = v.spatial?.verdict === "MECHANICAL" || v.temporal?.verdict === "MECHANICAL";
  return out;
}

/* ---------------- 2. Entropie lexicale et hypnose de foule ---------------- */
const STOP = new Set("the a an and or of to in on for is are was be by with at as it this that from will you we i my our your has have just now not but if so its it's they them their what when who how all more new today about after over than into out up down get got can could would should rt via amp le la les de des du et un une est en pour sur dans pas que qui".split(" "));
export function tokens(text) {
  return String(text || "").toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/[@#]\w+/g, (m) => (m[0] === "#" ? m.slice(1) : " "))
    .replace(/[^\p{L}\p{N}\s$]/gu, " ").split(/\s+/).filter((w) => w.length >= 2 && !STOP.has(w) && !/^\d+$/.test(w));
}
// taux LZW : nombre de codes émis / nombre de caractères (1 = incompressible, → 0 = boucle répétée)
export function lzwRate(s) {
  const str = String(s || ""); if (str.length < 2) return 1;
  const dict = new Set(); let w = "", codes = 0;
  for (const ch of str) { const wc = w + ch; if (dict.has(wc) || wc.length === 1) w = wc; else { dict.add(wc); codes++; w = ch; } }
  return (codes + (w ? 1 : 0)) / str.length;
}
export function lexicalStats(texts) {
  const toks = texts.flatMap(tokens), n = toks.length;
  if (!n) return null;
  const f = new Map(); for (const t of toks) f.set(t, (f.get(t) || 0) + 1);
  const freq = [...f.values()].sort((a, b) => b - a), hhi = freq.reduce((a, c) => a + (c / n) ** 2, 0);
  const top = freq.slice(0, 30), xs = top.map((_, i) => Math.log(i + 1)), ys = top.map((c) => Math.log(c));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0), zipf = den > 0 ? -xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den : null;
  return { tokens: n, types: f.size, hhi: r4(hhi), lzw: r4(lzwRate(toks.join(" "))), zipf: r4(zipf), diversity: r4(f.size / n),
    top: [...f.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w, c]) => [w, c]) };
}
const BULL = /\b(pump|moon|ath|breakout|bull\w*|rally|send|squeeze|long|buy|surge|rocket)\b/i, BEAR = /\b(dump|crash|rekt|bear\w*|liquidat\w*|short|sell|plunge|capitulat\w*|collapse)\b/i;
// posts : [{ t, text, tickers?, bias? }] → { état par ticker }
export function measureCrowdHypnosis(posts, { now = Date.now(), cfg = ORPHEUS_CFG } = {}) {
  const by = {};
  for (const p of posts || []) {
    const t = typeof p.t === "number" ? p.t : Date.parse(p.t ?? p.at ?? "");
    if (!Number.isFinite(t) || now - t > cfg.baseH * H || t > now + 5 * 60e3) continue;
    for (const k of p.tickers?.length ? p.tickers : ["_ALL"]) (by[k] ??= []).push({ ...p, t });
  }
  const out = {};
  for (const [k, ps] of Object.entries(by)) {
    const recent = ps.filter((p) => now - p.t <= cfg.recentH * H), older = ps.filter((p) => now - p.t > cfg.recentH * H).sort((a, b) => a.t - b.t);
    if (recent.length < 5) continue;
    const R = lexicalStats(recent.map((p) => p.text));
    // Référence à taille égale : HHI et taux LZW dépendent de la longueur du corpus (24 h de texte se compressent mieux
    // que 2 h). Les 22 h précédentes sont découpées en tranches chronologiques du même nombre de posts que la fenêtre
    // récente ; la référence est la médiane des tranches.
    const chunks = [];
    for (let i = 0; i + recent.length <= older.length; i += recent.length) { const st = lexicalStats(older.slice(i, i + recent.length).map((p) => p.text)); if (st) chunks.push(st); }
    if (!R || chunks.length < 2) continue;
    const med = (f) => { const v = chunks.map(f).sort((a, b) => a - b); return v[v.length >> 1]; };
    const B = { hhi: med((c) => c.hhi), lzw: med((c) => c.lzw), zipf: med((c) => c.zipf ?? 0) }, base = older;
    const hhiRatio = B.hhi > 0 ? R.hhi / B.hhi : null, lzwDrop = B.lzw > 0 ? 1 - R.lzw / B.lzw : null;
    const biases = recent.map((p) => (Number.isFinite(p.bias) ? p.bias : BULL.test(p.text) && !BEAR.test(p.text) ? 1 : BEAR.test(p.text) && !BULL.test(p.text) ? -1 : 0));
    const bias = biases.reduce((a, b) => a + b, 0) / biases.length;
    const hypnosis = recent.length >= cfg.minPosts && hhiRatio >= cfg.hhiMult && lzwDrop >= cfg.lzwDrop;
    out[k] = { state: hypnosis ? "CROWD_HYPNOSIS" : "LUCID", posts: recent.length, basePosts: base.length, baseChunks: chunks.length, hhi: R.hhi, hhiBase: B.hhi, hhiRatio: r4(hhiRatio), lzw: R.lzw, lzwBase: B.lzw,
      lzwDrop: r4(lzwDrop), zipf: R.zipf, zipfBase: B.zipf, diversity: R.diversity, bias: r4(bias), top: R.top };
  }
  return out;
}

/* ---------------- 3. Convexité et monotonie inter-strikes ---------------- */
// scan : sortie de crossVenueScan (markets : { cid, q, asset, kind, K, pPM, end }) → bugs triés par ampleur
export function findPolymarketConvexityBugs(scan, cfg = ORPHEUS_CFG) {
  const ms = (scan?.markets || []).filter((a) => a && a.K > 0 && a.pPM != null && a.end);
  const day = (iso) => String(iso).slice(0, 10), bugs = [];
  // a) monotonie en strike, même actif / forme / échéance (au jour près)
  const groups = {};
  for (const a of ms) (groups[`${a.asset}|${a.kind}|${day(a.end)}`] ??= []).push(a);
  for (const g of Object.values(groups)) {
    const s = [...g].sort((x, y) => x.K - y.K);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const lo = s[i], hi = s[j];
      if (hi.K === lo.K) continue;
      // touch_down / below : P(K bas) ≤ P(K haut) ; touch_up / above : P(K bas) ≥ P(K haut)
      const inc = lo.kind === "touch_down" || lo.kind === "below";
      const gap = inc ? lo.pPM - hi.pPM : hi.pPM - lo.pPM;
      if (gap > cfg.tol + 1e-9) {
        const rich = inc ? lo : hi, cheap = inc ? hi : lo;   // rich : surpayé (acheter NON), cheap : sous-payé (acheter OUI)
        bugs.push({ type: "strike_monotonicity", asset: lo.asset, kind: lo.kind, end: day(lo.end), gap: r4(gap), cost: r4(cheap.pPM + (1 - rich.pPM)), minPayoff: 1,
          trade: `OUI « ${cheap.q} » + NON « ${rich.q} »`, rich: { q: rich.q, K: rich.K, p: rich.pPM, cid: rich.cid }, cheap: { q: cheap.q, K: cheap.K, p: cheap.pPM, cid: cheap.cid } });
      }
    }
  }
  // b) monotonie temporelle des barrières : même actif / forme / seuil, échéance plus lointaine → P plus haute
  const byK = {};
  for (const a of ms.filter((x) => x.kind.startsWith("touch"))) (byK[`${a.asset}|${a.kind}|${a.K}`] ??= []).push(a);
  for (const g of Object.values(byK)) {
    const s = [...g].sort((x, y) => Date.parse(x.end) - Date.parse(y.end));
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const early = s[i], late = s[j];
      if (day(early.end) === day(late.end)) {   // même seuil, même échéance, deux marchés : écart incohérent
        const gap = Math.abs(early.pPM - late.pPM);
        if (gap > cfg.tol + 1e-9) { const rich = early.pPM > late.pPM ? early : late, cheap = rich === early ? late : early;
          bugs.push({ type: "duplicate_divergence", asset: early.asset, kind: early.kind, end: day(early.end), gap: r4(gap), cost: r4(cheap.pPM + (1 - rich.pPM)), minPayoff: 1,
            trade: `OUI « ${cheap.q} » + NON « ${rich.q} » (si les règles de résolution sont identiques)`, rich: { q: rich.q, K: rich.K, p: rich.pPM, cid: rich.cid }, cheap: { q: cheap.q, K: cheap.K, p: cheap.pPM, cid: cheap.cid } }); }
        continue;
      }
      const gap = early.pPM - late.pPM;
      if (gap > cfg.tol + 1e-9) bugs.push({ type: "calendar_monotonicity", asset: early.asset, kind: early.kind, K: early.K, gap: r4(gap), cost: r4(late.pPM + (1 - early.pPM)), minPayoff: 1,
        trade: `OUI « ${late.q} » + NON « ${early.q} »`, rich: { q: early.q, end: day(early.end), p: early.pPM, cid: early.cid }, cheap: { q: late.q, end: day(late.end), p: late.pPM, cid: late.cid } });
    }
  }
  return bugs.sort((a, b) => b.gap - a.gap);
}
