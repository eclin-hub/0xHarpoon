// Table des actifs Hyperliquid : rapprochement par preuve de prix, inconnu jamais compté zéro, aucune table du futur. Données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAssetMap, mapAt, resolveAsset, exposure } from "../lib/research/hl_assets.mjs";
const ctx = (markPx, dayNtlVlm = 1e6) => ({ markPx: String(markPx), dayNtlVlm: String(dayNtlVlm) }), T1 = Date.UTC(2026, 0, 2);
const venue = (dex, o) => ({ dex, meta: { universe: o.map(([name, , , isDelisted]) => ({ name, ...(isDelisted ? { isDelisted } : {}) })) }, ctxs: o.map(([, p, v]) => ctx(p, v)) });
const PERPS = [venue("zz", [["zz:NVDA", 200.5], ["zz:STX", 700], ["zz:GOLD", 50, 10], ["zz:OLD", 5, 1e6, true]]), venue("aa", [["aa:NVDA", 200], ["aa:GOLD", 50]]),
  venue(null, [["BTC", 50000], ["kPEPE", 0.004], ["PUMP", 0.002], ["STX", 0.5], ["GONE", 1, 1e6, true], ["THIN", 3]])];
// indices volontairement différents du rang dans la liste
const tok = (index, name, fullName = null) => ({ index, name, fullName, tokenId: "t" + index });
const TOK = [tok(0, "USDC"), tok(197, "UBTC", "Unit Bitcoin"), tok(20, "PUMP"), tok(300, "UPUMP", "Unit Pump Fun"), tok(5, "THIN"), tok(6, "UFO"), tok(7, "PEPE"), tok(8, "UTHIN", "Unit Thin"), tok(9, "UBTC2", "Unit Bitcoin"), tok(10, "NOPAIR")];
const PAIRS = [["@142", 197, 50010], ["@9", 20, 0.00009], ["@50", 300, 0.002001], ["THIN/USDC", 5, 3, 200], ["@6", 6, 1], ["@7", 7, 0.0004], ["@8", 8, 3.6], ["@10", 9, 50000]];
const spot = (extra = []) => [{ tokens: TOK, universe: [...PAIRS.map(([name, t]) => ({ name, tokens: [t, 0] })), ...extra.map(([name, t, q]) => ({ name, tokens: [t, q] }))] }, [...PAIRS, ...extra.map(([n, t, , p, v]) => [n, t, p, v])].map(([coin, , p, v]) => ({ coin, ...ctx(p, v) })).reverse()];
const map = (x = {}) => buildAssetMap({ perps: PERPS, spot: spot(), readAt: T1, ...x }), base = (m, r) => resolveAsset(m, r).base;

test("un nom ne prouve rien : jeton homonyme à un autre prix, inconnu ; jeton vérifié par le prix, relié", () => {
  const m = map(); assert.deepEqual([base(m, "@142"), base(m, { token: 197 }), base(m, "@50"), base(m, "@9")], ["BTC", "BTC", "PUMP", null]);
  assert.match(resolveAsset(m, "@9").reason, /même nom, autre prix que PUMP/);
  assert.deepEqual(["THIN/USDC", "@6", "@7", "@8", "@10"].map((k) => base(m, k)), Array(5).fill(null)); assert.match(resolveAsset(m, "THIN/USDC").reason, /volume trop faible/); assert.match(resolveAsset(m, { token: 10 }).reason, /sans paire/);
});
test("unités, actifs retirés, noms absents ; nom nu : toujours un perp", () => {
  const m = map(), k = resolveAsset(m, "kPEPE"); assert.deepEqual([k.base, k.unit], ["PEPE", 1000]); assert.ok(Math.abs(k.px - 4e-6) < 1e-15);
  for (const x of ["GONE", "zz:OLD", "NEVER", "UBTC", "@999"]) assert.equal(base(m, x), null, x); assert.equal(resolveAsset(m, "PUMP").venue, "perp");
});
test("même nom sur deux places : un seul risque si les prix concordent, sinon inconnu ; ordre des réponses sans effet", () => {
  const m = map(), r = map({ perps: [...PERPS].reverse() });
  assert.deepEqual([base(m, "aa:NVDA"), base(m, "zz:NVDA"), base(m, "zz:STX"), base(m, "zz:GOLD")], ["aa:NVDA", "aa:NVDA", null, null]);
  assert.deepEqual([...r.perps], [...m.perps]); assert.deepEqual([...r.tokens], [...m.tokens]);
});
test("paires multiples : la plus échangée contre USDC ; autre monnaie de cotation ignorée", () => {
  const m = map({ spot: spot([["@200", 197, 0, 40000, 2000], ["@201", 197, 3, 1, 1e9]]) }); assert.equal(m.tokens.get(197).px, 50010); assert.equal(base(m, "@200"), "BTC");
});
test("comptant acheté et perp vendu : exposition nette nulle, une seule ligne de risque ; liquidités à part", () => {
  const e = exposure([map()], [{ ref: { token: 197 }, size: 2 }, { ref: "BTC", size: -2 }, { ref: { token: 0 }, size: 500 }, { ref: "kPEPE", size: 10 }, { ref: "zz:NVDA", size: 1 }, { ref: "aa:NVDA", size: 1 }], T1);
  assert.deepEqual([e.risks.BTC.qty, e.risks.BTC.legs, e.cashUsd, e.complete], [0, 2, 500, true]); assert.ok(Math.abs(e.risks.BTC.usd) <= 2 * 50000 * 0.01);
  assert.equal(e.risks.PEPE.qty, 10000); assert.ok(Math.abs(e.risks.PEPE.usd - 0.04) < 1e-12); assert.deepEqual([e.risks["aa:NVDA"].legs, e.risks["aa:NVDA"].usd], [2, 400.5]);
});
test("inconnu listé à part et total déclaré incomplet ; compte vide : connu et sans position", () => {
  const e = exposure([map()], [{ ref: "@9", size: 100 }, { ref: "NEVER", size: 1 }, { ref: "BTC", size: NaN }, { ref: "BTC", size: 0 }], T1);
  assert.deepEqual([e.complete, e.unknown.length, e.grossUsd, e.unknown[1].usd, e.unknown[2].reason], [false, 3, 0, null, "taille illisible"]); assert.ok(Math.abs(e.unknown[0].usd - 0.009) < 1e-12);
  assert.deepEqual([exposure([map()], [], T1).complete, exposure([map()], [], T1).grossUsd], [true, 0]);
});
test("causalité : jamais une table lue après la position ; heure de lecture obligatoire", () => {
  const a = map(), b = map({ readAt: T1 + 5000 }); assert.equal(mapAt([b, a], T1 + 4999), a); assert.equal(mapAt([a, b], T1 + 5000), b);
  const e = exposure([a, b], [{ ref: "BTC", size: 1 }], T1 - 1); assert.deepEqual([e.complete, e.tableAt, e.grossUsd, e.unknown.length], [false, null, null, 1]);
  assert.throws(() => map({ readAt: undefined }), /heure de lecture/); assert.throws(() => map({ perps: [...PERPS, PERPS[2]] }), /perp en double/);
});
