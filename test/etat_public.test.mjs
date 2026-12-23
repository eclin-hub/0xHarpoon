// Un commentaire placé au milieu d'une ligne a longtemps retiré les liquidations, les signaux et les anomalies de l'état publié.
import test from "node:test";
import assert from "node:assert/strict";
import { publicState } from "../server.mjs";

test("l'état publié contient toutes les parties lues par les pages", () => {
  const s = publicState();
  for (const k of ["sentiment", "events", "history", "catalysts", "liq", "dirs", "edge"]) assert.ok(Array.isArray(s[k]), k);
  for (const k of ["x", "hl", "pm"]) assert.equal(typeof s[k], "object", k);
});
