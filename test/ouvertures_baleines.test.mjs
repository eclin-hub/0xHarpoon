// Une ouverture n'est annoncée que si la position était absente du relevé précédent, même après l'enregistrement coupé à 60.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffWhales, slimWhale, refreshPositions, SAVED } from "../lib/pm.mjs";
import { recentEntries, isHistoricalOpen } from "../lib/paper/loader.mjs";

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

/* ---------- top-N incomplet : fermé par défaut (contre-expertise du 23/12/2026) ---------- */
const row = (i, value = 20_000 - i) => ({ token_id: "t" + i, condition_id: pos(i).cid, outcome: "Yes", title: "M" + i, current_value: value, total_cost_usdc: value, current_price: 0.5 });
const reading = async (rows, pagination, prev = []) => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ data: rows, ...(pagination ? { pagination } : {}) }), { status: 200 });
  try { return (await refreshPositions([{ addr: "0xa", name: "A" }], prev))[0]; } finally { globalThis.fetch = real; }
};
const rows = (n) => Array.from({ length: n }, (_, i) => row(i));

test("montée du 101e rang dans un top 100 incomplet : entrée inconnue, aucun événement", async () => {
  const before = await reading(rows(100), { has_more: true, next_cursor: "c" });
  const after = await reading([...rows(99), row(700, 9000)], { has_more: true, next_cursor: "c" });
  for (const b of [before, disk(before)]) {
    const unknown = [], ev = diffWhales([b], [after], undefined, unknown);
    assert.deepEqual(ev, []);
    assert.deepEqual(unknown.map((u) => u.cid), [row(700).condition_id]);
  }
});

test("complétude : dite par la source, jamais déduite d'une page pleine muette ni d'une page courte qui annonce une suite", async () => {
  assert.equal((await reading(rows(100), { has_more: false })).partial, false);
  assert.equal((await reading(rows(100))).partial, true);
  assert.equal((await reading(rows(5))).partial, false);
  assert.equal((await reading(rows(5), { has_more: true })).partial, true);
  const full = await reading(rows(100), { has_more: false }), next = await reading([...rows(99), row(700, 9000)], { has_more: true, next_cursor: "c" });
  assert.deepEqual(diffWhales([disk(full)], [next]).map((e) => [e.kind, e.proof]), [["open", "releve_complet"]]);
});

test("relevé court annonçant une suite : une absence n'est pas une fermeture", async () => {
  const b = await reading(rows(5), { has_more: false }), a = await reading(rows(4), { has_more: true });
  assert.deepEqual(diffWhales([b], [a]), []);
});

test("un relevé incomplet le reste après un échec de lecture et un passage par le disque", async () => {
  const saved = disk(await reading(rows(5), { has_more: true })), real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("coupé"); };
  try { assert.equal(disk((await refreshPositions([{ addr: "0xa" }], [saved]))[0]).partial, true); } finally { globalThis.fetch = real; }
});

test("ouvertures Polymarket sans preuve : historiques, jamais déclencheuses ; perps inchangés", () => {
  const e = (src, kind, proof) => ({ src, kind, t: 10, ...(proof ? { proof } : {}) });
  const l = [e("pm", "open"), e("pm", "open", "releve_complet"), e("pm", "add"), e("hl", "open")];
  assert.deepEqual(recentEntries(l, 0), l.slice(1)); assert.equal(isHistoricalOpen(l[0]), true);
});
