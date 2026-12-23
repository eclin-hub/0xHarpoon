// Une ouverture n'est annoncée que si la position était absente du relevé précédent, même après l'enregistrement coupé à 60.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffWhales, slimWhale, refreshPositions, SAVED } from "../lib/pm.mjs";

const pos = (i, value = 20_000 - i) => ({ cid: "0x" + String(i).padStart(64, "0").split("").reverse().join(""), outcome: "Yes", title: "M" + i, value, cost: value, price: 0.5 });
const whale = (n, x = {}) => ({ addr: "0xa", name: "A", at: 1, positions: Array.from({ length: n }, (_, i) => pos(i)), ...x });
const disk = (w) => JSON.parse(JSON.stringify(slimWhale(w)));
const opens = (a, b) => diffWhales([a], [b]).filter((e) => e.kind === "open").map((e) => e.title);

test("100 positions inchangées : aucune ouverture après passage par le disque, cycle après cycle", () => {
  let w = whale(100);
  for (let k = 0; k < 3; k++) { assert.deepEqual(opens(disk(w), whale(100)), []); w = whale(100); }
  assert.equal(disk(w).positions.length, SAVED); assert.equal(disk(w).nAll, 100);
});

test("une vraie ouverture reste annoncée une fois, y compris au-delà du 60e rang", () => {
  const next = whale(80); next.positions.push(pos(500, 6000));
  assert.deepEqual(opens(disk(whale(80)), next), ["M500"]);
  assert.deepEqual(opens(disk(next), next), []);
});

test("ancien relevé coupé sans empreintes : aucune ouverture affirmée ; relevé complet : inchangé", () => {
  const { rest, ...old } = disk(whale(100));
  assert.equal(rest.length, 40);
  assert.deepEqual(opens(old, whale(100)), []);
  assert.deepEqual(opens({ addr: "0xa", nAll: 1, positions: [pos(0)] }, whale(2)), ["M1"]);
});

test("position de poussière gardée en empreinte : sa remontée n'est pas une ouverture", () => {
  const w = whale(1); w.positions.push(pos(9, 0.4));
  assert.deepEqual(opens(disk(w), whale(1, { positions: [pos(0), pos(9, 9000)] })), []);
});

test("lecture en échec : la coupure et les empreintes survivent à deux enregistrements", async () => {
  const saved = disk(whale(100)), real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("coupé"); };
  try {
    const [w] = await refreshPositions([{ addr: "0xa", name: "A" }], [saved]);
    assert.equal(w.stale, true);
    const again = disk(w);
    assert.equal(again.nAll, 100); assert.equal(again.rest.length, 40);
    assert.deepEqual(opens(again, whale(100)), []);
  } finally { globalThis.fetch = real; }
});
