// Horaires par lieu de cotation. Une fermeture prévue n'est pas une panne ; un lieu ouvert sans cotation en est une.
// Calendrier NYSE limité aux dates vérifiées sur https://www.nyse.com/trade/hours-calendars (lu le 24/12/2026) ; hors plage : « inconnu ».
const MIN = 60e3, ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" });
const NYSE = { from: "2026-12-24", to: "2026-12-25", closed: ["2026-12-25"], early: { "2026-12-24": 13 * 60 } };
// Chaque instrument suit l'horloge de son propre lieu : un contrat Hyperliquid sur Nvidia ne ferme pas avec le NYSE.
export const VENUES = { "hyperliquid": "continu", "hyperliquid:xyz": "continu", "nyse": "nyse" };
export function venueState(venue, t) {
  const kind = VENUES[venue]; if (!kind || !Number.isFinite(t)) return "inconnu"; if (kind === "continu") return "ouvert";
  const p = Object.fromEntries(ny.formatToParts(t).map((x) => [x.type, x.value])), d = `${p.year}-${p.month}-${p.day}`, m = Number(p.hour) * 60 + Number(p.minute);
  if (d < NYSE.from || d > NYSE.to) return "inconnu"; if (NYSE.closed.includes(d) || p.weekday === "Sat" || p.weekday === "Sun") return "fermé";
  return m >= 570 && m < (NYSE.early[d] ?? 960) ? "ouvert" : "fermé";
}
// Le silence d'un lieu à l'instant t : « coté », « fermeture prévue », « panne » ou « inconnu ».
export function silence(venue, quotes, t, maxAgeMin = 60) {
  const s = venueState(venue, t); if (s === "fermé") return "fermeture prévue"; if (s === "inconnu") return "inconnu";
  return quotes.some((q) => q <= t && t - q <= maxAgeMin * MIN) ? "coté" : "panne";
}
// Prix d'exécution : seulement un carnet à deux côtés du même lieu, lieu ouvert. Un cours de règlement ou de clôture n'est jamais une exécution.
export const fillable = (q, venue) => q?.kind === "carnet" && q.venue === venue && q.bid > 0 && q.ask >= q.bid && venueState(venue, q.at) === "ouvert";
