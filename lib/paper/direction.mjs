// Sens directionnel d'un candidat du livre Paper vis-à-vis de son sous-jacent (post-mortem du krach du 03/12/2026).
// +1 : haussier (LONG perp, Oui « reach / above », Non « dip / below ») ; −1 : baissier ; 0 : neutre ou inconnu (paires,
// marchés sans seuil de prix reconnu).
//
// Le sous-jacent d'un pari Polymarket : champ `underlying` (candidats xvenue), sinon le titre (Bitcoin → BTC…).

const ASSETS = [[/\b(bitcoin|btc)\b/i, "BTC"], [/\b(ethereum|eth|ether)\b/i, "ETH"], [/\b(solana|sol)\b/i, "SOL"], [/\b(xrp|ripple)\b/i, "XRP"],
  [/\b(hyperliquid|hype)\b/i, "HYPE"], [/\b(dogecoin|doge)\b/i, "DOGE"]];

// Sens du Oui d'un marché à seuil, d'après sa formulation (mêmes motifs que cross_venue.parseThreshold)
export function yesKind(title = "") {
  const q = String(title);
  if (/\bhit\s*\(low\)/i.test(q)) return "touch_down";
  if (/\b(dip|drop|fall|crash|sink)s?\s+(to|below|under)\b/i.test(q)) return "touch_down";
  if (/\b(reach|hit|touch|rise to|climb to|surpass|exceed)(es)?\b/i.test(q) && !/all.?time high/i.test(q)) return "touch_up";
  if (/\b(above|over|higher than|greater than|at least)\b/i.test(q)) return "above";
  if (/\b(below|under|less than|lower than)\b/i.test(q)) return "below";
  return null;
}
const yesSign = (kind) => (kind === "touch_up" || kind === "above" ? 1 : kind === "touch_down" || kind === "below" ? -1 : 0);

export function underlyingOf(c) {
  if (!c) return null;
  if (c.venue === "hl") return c.type === "pair" ? null : c.coin ?? null;
  if (c.underlying) return c.underlying;
  for (const [re, k] of ASSETS) if (re.test(String(c.title || ""))) return k;
  return null;
}

export function candidateDirection(c) {
  if (!c) return 0;
  if (c.venue === "hl") return c.type === "pair" ? 0 : c.side === "long" ? 1 : c.side === "short" ? -1 : 0;
  if (c.venue !== "pm") return 0;
  const s = yesSign(c.kind ?? yesKind(c.title));
  return c.outcome === "No" ? -s : c.outcome === "Yes" ? s : 0;
}
