// Horodatage bi-temporel des séries lentes (lot 3.3) : event_ts (arrêté) / available_ts (publication effective).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cftcAvailable, fredAvailable, nyToUtc, usHolidays, isBusinessDay, bitemporal } from "../lib/bitemporal.mjs";
import { fromMacro, merge } from "../lib/catalysts.mjs";
import { readFileSync } from "node:fs";

const D = (s) => Date.parse(s + "T00:00:00Z"), iso = (t) => new Date(t).toISOString().slice(0, 16);

test("heure de New York → UTC, heure d'été comprise ; jours fériés fédéraux observés", () => {
  assert.equal(iso(nyToUtc(D("2026-12-11"), 15, 30)), "2026-12-11T20:30");   // hiver : UTC−5
  assert.equal(iso(nyToUtc(D("2026-07-10"), 15, 30)), "2026-07-10T19:30");   // été : UTC−4
  assert.equal(iso(nyToUtc(D("2026-03-08"), 15, 30)), "2026-03-08T19:30");   // 2e dimanche de mars, après 2 h
  assert.equal(iso(nyToUtc(D("2026-11-01"), 15, 30)), "2026-11-01T20:30");   // 1er dimanche de novembre, après 2 h
  const h26 = usHolidays(2026);
  for (const d of ["2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-10-12", "2026-11-11", "2026-11-26", "2026-12-25"]) assert.ok(h26.has(d), d);
  assert.ok(!isBusinessDay(D("2026-11-26")) && !isBusinessDay(D("2026-12-12")) && isBusinessDay(D("2026-12-11")));
});

test("CFTC : arrêté au mardi, publié le vendredi 15 h 30 ET ; semaine fériée → jour ouvré suivant", () => {
  assert.equal(iso(cftcAvailable(D("2026-12-08")).t), "2026-12-11T20:30");
  assert.equal(iso(cftcAvailable(D("2026-11-24")).t), "2026-11-30T20:30");   // Thanksgiving (jeudi 26) : lundi 30
  assert.equal(iso(cftcAvailable(D("2026-12-22")).t), "2026-12-28T20:30");   // Noël (vendredi 25) : lundi 28
  assert.equal(iso(cftcAvailable(D("2026-06-30")).t), "2026-07-06T19:30");   // 4 juillet observé le vendredi 3 : lundi 6
  // jamais avant la fin de la semaine d'arrêté
  for (let k = 0; k < 52; k++) { const tue = D("2026-01-06") + k * 7 * 86400e3, a = cftcAvailable(tue).t; assert.ok(a >= tue + 3 * 86400e3 + 19 * 3600e3, iso(tue)); }
});

test("FRED : publication par source (H.15, H.4.1, DoL, BLS…), toujours après l'observation", () => {
  assert.equal(iso(fredAvailable("DGS10", D("2026-12-11")).t), "2026-12-14T21:15");      // vendredi → lundi 16 h 15 ET
  assert.equal(iso(fredAvailable("WALCL", D("2026-12-09")).t), "2026-12-10T21:30");      // mercredi → jeudi 16 h 30 ET
  assert.equal(iso(fredAvailable("WALCL", D("2026-11-25")).t), "2026-11-27T21:30");      // Thanksgiving : vendredi
  assert.equal(iso(fredAvailable("ICSA", D("2026-12-05")).t), "2026-12-10T13:30");       // semaine au samedi 5 → jeudi 10
  assert.equal(iso(fredAvailable("RRPONTSYD", D("2026-12-11")).t), "2026-12-11T18:15");
  assert.equal(iso(fredAvailable("DTWEXBGS", D("2026-12-04")).t), "2026-12-07T21:15");   // lundi suivant
  const cpi = fredAvailable("CPIAUCSL", D("2026-11-01"));
  assert.equal(iso(cpi.t), "2026-12-15T13:30"); assert.equal(cpi.est, true);
  assert.equal(iso(fredAvailable("UNRATE", D("2026-11-01")).t), "2026-12-11T13:30");    // 1er vendredi après le 4 décembre
  assert.equal(iso(fredAvailable("M2SL", D("2026-10-01")).t), "2026-11-24T18:00");      // 4e mardi de novembre
  for (const id of ["DFF", "DGS2", "T10Y2Y", "VIXCLS", "SP500", "WTREGEN", "NFCI", "MORTGAGE30US", "XYZ"]) {
    const o = D("2026-12-03"), a = fredAvailable(id, o); assert.ok(a.t > o && a.rule, id);
  }
});

test("frise : relevés CFTC posés à la publication (event_ts gardé), calendrier inchangé, anciens relevés migrés à la fusion", () => {
  const tue = D("2026-12-08"), NOW = D("2026-12-12");
  const out = fromMacro({ calendar: { events: [{ title: "CPI m/m", cur: "USD", t: D("2026-12-10") + 13.5 * 3600e3, impact: "High" }] },
    cot: { markets: [{ topic: "GOLD", code: "088691", name: "Or", date: tue, net: 0.21, spark: [0.18, 0.2, 0.21] }] } });
  const cot = out.filter((c) => c.kind === "cftc"), cal = out.find((c) => c.kind === "calendar");
  assert.equal(cot[0].event_ts, tue); assert.equal(iso(cot[0].t), "2026-12-11T20:30"); assert.equal(cot[0].available_ts, cot[0].t);
  assert.equal(cot[0].id, `cot:088691:${tue}`);                                                    // id inchangé (mardi)
  assert.equal(cal.event_ts, cal.t); assert.equal(cal.available_ts, cal.t);
  // historique d'avant le correctif : relevé daté du mardi → replacé à la publication, sans doublon
  const old = { id: `cot:088691:${tue}`, t: tue, layer: "macro", kind: "cftc", title: "CFTC · Or", assets: ["GOLD"], net: 0.21 };
  const m = merge([old], out, NOW).filter((c) => c.kind === "cftc" && c.id === old.id);
  assert.equal(m.length, 1); assert.equal(m[0].t, cot[0].t); assert.equal(m[0].event_ts, tue);
  assert.deepEqual(bitemporal(m[0]), m[0]);                                                         // idempotent
  assert.equal(bitemporal({ layer: "news", t: 1 }).event_ts, undefined);
});

test("publication : l'historique stocké avant le correctif est servi bi-temporel même sans nouvelle collecte", async () => {
  const srv = await import("../server.mjs");                                                       // importé : aucun port ouvert
  const tue = D("2026-12-08"), keep = srv.state.catalysts;
  srv.state.catalysts = [{ id: `cot:088691:${tue}`, t: tue, layer: "macro", kind: "cftc", title: "CFTC · Or", assets: ["GOLD"] }];
  try {
    const c = srv.publicState().catalysts.find((x) => x.kind === "cftc");
    assert.equal(c.event_ts, tue); assert.equal(iso(c.t), "2026-12-11T20:30");
    assert.equal(srv.state.catalysts[0].t, tue);                                                    // l'état stocké n'est pas modifié
  } finally { srv.state.catalysts = keep; }
});

test("CFTC : arrêté lu dans un fuseau local (mardi 00:00 Paris = lundi 23:00 UTC) → même publication du vendredi", () => {
  const fri = cftcAvailable(D("2026-12-08")).t;
  assert.equal(iso(fri), "2026-12-11T20:30");
  assert.equal(cftcAvailable(D("2026-12-08") - 3600e3).t, fri);                                    // UTC+1
  assert.equal(cftcAvailable(D("2026-12-08") + 5 * 3600e3).t, fri);                                // UTC−5
  // lecture de l'API Socrata : horodatage sans fuseau, interprété en UTC
  const src = readFileSync(new URL("../lib/alt.mjs", import.meta.url), "utf8");
  assert.match(src, /report_date_as_yyyy_mm_dd\)\.slice\(0, 10\) \+ "T00:00:00Z"/);
});
