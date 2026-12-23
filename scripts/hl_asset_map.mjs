// Table des actifs Hyperliquid sur l'instantané public du moment : bilan agrégé sur la sortie standard, rien n'est écrit.
// Lecture seule, sans clé, aucun portefeuille interrogé. Usage : node scripts/hl_asset_map.mjs
import { fetchJson, pool } from "../lib/util.mjs";
import { buildAssetMap } from "../lib/research/hl_assets.mjs";
const post = (body) => fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeout: 20000 }, 3);
const dexs = [null, ...(await post({ type: "perpDexs" })).filter(Boolean).map((d) => d.name)];
const [spot, ...perps] = await pool([undefined, ...dexs], 4, async (dex) => {
  if (dex === undefined) return post({ type: "spotMetaAndAssetCtxs" });
  const [meta, ctxs] = await post({ type: "metaAndAssetCtxs", ...(dex ? { dex } : {}) }); return { dex, meta, ctxs };
});
const lost = perps.filter((p) => p.error).length; if (spot.error || perps[0].error) throw new Error("instantané incomplet : table non construite");
const m = buildAssetMap({ perps: perps.filter((p) => !p.error), spot, readAt: Date.now() }), P = [...m.perps.values()], T = [...m.tokens.values()], count = (a, f) => a.reduce((o, x) => ((o[f(x)] = (o[f(x)] || 0) + 1), o), {});
const shared = Object.entries(Object.groupBy([...P, ...T].filter((x) => x.base), (x) => x.base)).filter(([, a]) => a.length > 1);
console.log(JSON.stringify({ readAt: new Date(m.readAt).toISOString(), placesIllisibles: lost, perps: count(P, (x) => `${x.venue} ${x.status}${x.base ? "" : " : " + x.reason.replace(/ (que|de) (?!la cote).*/, "")}`), jetons: count(T, (x) => (x.base ? "prouvé" : x.reason.replace(/ que .*/, ""))),
  jetonsRelies: T.filter((x) => x.base && x.base !== "USDC").map((x) => `${x.name} = ${x.base} (${x.reason})`), pieges: [...P, ...T].filter((x) => /autre prix/.test(x.reason || "")).map((x) => `${x.name ?? x.id} : ${x.reason}`),
  risquesPartages: shared.length, instrumentsConcernes: shared.reduce((s, [, a]) => s + a.length, 0), exemples: shared.sort((a, b) => b[1].length - a[1].length).slice(0, 45).map(([b, a]) => `${b} : ${a.map((x) => x.name ?? x.id).join(", ")}`) }, null, 1));
