// Fraîcheur d'un portefeuille relevé. refreshPositions garde les dernières positions connues après un échec (stale, at =
// dernier relevé réussi) : admises 45 min (comme CONFIG.data.snapshotMaxAgeMin), écartées ensuite, datées du futur, ou tout
// de suite si leur date est inconnue. Une seule règle pour tous les agrégats (sentiment, marchés suivis, cotes, candidats).
export const WHALE_MAX_AGE_MIN = 45;
export const staleWhale = (w, now = Date.now(), maxAgeMin = WHALE_MAX_AGE_MIN) => (Number.isFinite(w?.at) ? w.at > now || now - w.at > maxAgeMin * 60e3 : !!w?.stale);
