// Horodatage bi-temporel des séries lentes (11/12/2026) : event_ts (date d'arrêté de la donnée) et available_ts (date à
// laquelle elle est effectivement publiée, donc connue du marché). Les repères de la frise et toute mesure d'impact se
// placent à available_ts : un relevé CFTC arrêté au mardi n'est connu que le vendredi 15 h 30 (heure de New York), une
// observation FRED quotidienne le jour ouvré suivant, etc. Sinon la variation « +1 h / +4 h / +24 h » serait mesurée avant
// que quiconque ait pu lire la donnée (biais d'anticipation).
// Règles volontairement prudentes : en cas de doute (jour férié, calendrier variable), la date retenue est la plus tardive
// plausible, jamais plus tôt que la publication réelle. Pur, sans réseau : testé dans test/bitemporal.test.mjs.

const DAY = 86400e3;
const ymd = (t) => new Date(t).toISOString().slice(0, 10);
const utcDate = (y, m, d) => Date.UTC(y, m - 1, d);
const dow = (t) => new Date(t).getUTCDay();   // 0 dimanche … 6 samedi (t : minuit UTC d'une date)
const midnight = (t) => Math.floor(t / DAY) * DAY;

// n-ième jour de semaine wd (0–6) du mois (n = -1 : le dernier)
function nthWeekday(y, m, wd, n) {
  if (n > 0) { const first = utcDate(y, m, 1), off = (wd - dow(first) + 7) % 7; return first + (off + (n - 1) * 7) * DAY; }
  const last = utcDate(y, m + 1, 0), off = (dow(last) - wd + 7) % 7; return last - off * DAY;
}
// jour férié fixe observé : samedi → vendredi précédent, dimanche → lundi suivant
const observed = (t) => (dow(t) === 6 ? t - DAY : dow(t) === 0 ? t + DAY : t);
const HOL = new Map();
// jours fériés fédéraux américains (marchés et agences fermés) → ensemble de « AAAA-MM-JJ »
export function usHolidays(y) {
  if (HOL.has(y)) return HOL.get(y);
  const s = new Set([
    observed(utcDate(y, 1, 1)), nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), nthWeekday(y, 5, 1, -1), observed(utcDate(y, 6, 19)), observed(utcDate(y, 7, 4)),
    nthWeekday(y, 9, 1, 1), nthWeekday(y, 10, 1, 2), observed(utcDate(y, 11, 11)), nthWeekday(y, 11, 4, 4), observed(utcDate(y, 12, 25)),
  ].map(ymd));
  if (dow(utcDate(y + 1, 1, 1)) === 6) s.add(ymd(utcDate(y, 12, 31)));   // 1er janvier un samedi : férié le 31 décembre
  HOL.set(y, s);
  return s;
}
export const isBusinessDay = (t) => { const d = dow(midnight(t)); return d !== 0 && d !== 6 && !usHolidays(new Date(t).getUTCFullYear()).has(ymd(t)); };
const nextBusinessDay = (t, strict = true) => { let x = midnight(t) + (strict ? DAY : 0); while (!isBusinessDay(x)) x += DAY; return x; };

// heure de New York → instant UTC (heure d'été : du 2e dimanche de mars au 1er dimanche de novembre, à 2 h locales)
export function nyToUtc(dayTs, hh, mm = 0) {
  const d = new Date(dayTs), y = d.getUTCFullYear();
  const start = nthWeekday(y, 3, 0, 2), end = nthWeekday(y, 11, 0, 1), day = midnight(dayTs);
  const dst = day > start && day < end || (day === start && hh >= 2) || (day === end && hh < 2);
  return day + ((hh + (dst ? 4 : 5)) * 60 + mm) * 60e3;
}

// CFTC (Commitments of Traders) : positions arrêtées au mardi, publiées le vendredi 15 h 30 ET. Jour férié fédéral entre le
// mercredi et le vendredi : publication décalée au jour ouvré suivant le vendredi (cas de Thanksgiving, Noël, 4 juillet).
export function cftcAvailable(reportTs) {
  const tue = midnight(reportTs + DAY / 2), fri = tue + 3 * DAY;   // jour UTC le plus proche : tolère un arrêté lu dans un fuseau local
  const shifted = [1, 2, 3].some((k) => !isBusinessDay(tue + k * DAY));
  return { t: nyToUtc(shifted ? nextBusinessDay(fri) : fri, 15, 30), rule: shifted ? "CFTC : vendredi férié ou semaine écourtée → jour ouvré suivant, 15 h 30 ET" : "CFTC : vendredi 15 h 30 ET", est: false };
}

// FRED : date de publication de l'observation datée obsTs (minuit UTC de la date FRED), selon la source de la série
const H15 = new Set(["DFF", "DGS3MO", "DGS1", "DGS2", "DGS5", "DGS10", "DGS30", "T10Y2Y", "T10Y3M", "DFII10", "T10YIE"]);
const NEXT_DAY = new Set(["VIXCLS", "SP500", "DCOILWTICO", "BAMLH0A0HYM2"]);
export function fredAvailable(id, obsTs) {
  const d = midnight(obsTs), dt = new Date(d), y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1;
  const at = (day, hh, mm, rule, est = false) => ({ t: nyToUtc(day, hh, mm), rule, est });
  if (H15.has(id)) return at(nextBusinessDay(d), 16, 15, "Fed H.15 : jour ouvré suivant, 16 h 15 ET");
  if (NEXT_DAY.has(id)) return at(nextBusinessDay(d), 16, 15, "quotidienne : jour ouvré suivant (mise à jour FRED)");
  if (id === "RRPONTSYD") return at(nextBusinessDay(d, false), 13, 15, "Fed de New York : même jour, 13 h 15 ET");
  if (id === "WALCL" || id === "WTREGEN") return at(nextBusinessDay(d), 16, 30, "Fed H.4.1 : jeudi 16 h 30 ET (niveau du mercredi)");
  if (id === "DTWEXBGS") { let x = d + DAY; while (dow(x) !== 1) x += DAY; return at(nextBusinessDay(x, false), 16, 15, "Fed H.10 : lundi suivant, 16 h 15 ET"); }
  if (id === "ICSA") return at(nextBusinessDay(d + 4 * DAY), 8, 30, "DoL : jeudi suivant la semaine, 8 h 30 ET");
  if (id === "NFCI") return at(nextBusinessDay(d + 4 * DAY), 8, 30, "Fed de Chicago : mercredi suivant, 8 h 30 ET");
  if (id === "MORTGAGE30US") return at(nextBusinessDay(d, false), 12, 0, "Freddie Mac : jeudi midi ET");
  // mensuelles (observation datée du 1er du mois M) : publication estimée au plus tard dans le mois M + 1
  const m1 = m === 12 ? [y + 1, 1] : [y, m + 1];
  if (id === "CPIAUCSL" || id === "CPIYOY") return at(nextBusinessDay(utcDate(m1[0], m1[1], 15), false), 8, 30, "BLS : vers le 15 du mois suivant, 8 h 30 ET (estimée)", true);
  if (id === "UNRATE") { let x = utcDate(m1[0], m1[1], 5); while (dow(x) !== 5) x += DAY; return at(nextBusinessDay(x, false), 8, 30, "BLS : premier vendredi après le 4 du mois suivant, 8 h 30 ET (estimée)", true); }
  if (id === "M2SL") return at(nextBusinessDay(nthWeekday(m1[0], m1[1], 2, 4), false), 13, 0, "Fed H.6 : 4e mardi du mois suivant, 13 h ET (estimée)", true);
  return { t: nextBusinessDay(d) + DAY, rule: "règle par défaut : deux jours après l'observation (estimée)", est: true };
}

// catalyseur de la frise → horodatage bi-temporel : t = available_ts (placement et mesure d'impact), event_ts gardé pour
// l'infobulle. Relevés CFTC : t d'origine = mardi d'arrêté. Calendrier : la donnée est connue à l'heure de publication.
// Idempotent : un catalyseur déjà normalisé est rendu tel quel.
export function bitemporal(c) {
  if (!c || c.layer !== "macro" || Number.isFinite(c.event_ts)) return c;
  if (c.kind === "cftc") { const ev = c.t, av = cftcAvailable(ev); return { ...c, event_ts: ev, available_ts: av.t, t: av.t }; }
  if (c.kind === "calendar") return { ...c, event_ts: c.t, available_ts: c.t };
  return c;
}
