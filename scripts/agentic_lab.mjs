// Collecte prospective du laboratoire agentic : un relevé par appel, papier seulement, aucune clé, aucun appel de modèle.
//   node scripts/agentic_lab.mjs tick      relevé + décision si un créneau s'ouvre (moins d'une minute ; sans effet si le dernier a moins de 4 min)
//   node scripts/agentic_lab.mjs verify    chaîne intacte, décisions identiques au rejeu
//   node scripts/agentic_lab.mjs report    témoins, coûts simples et doublés, verdict
//   node scripts/agentic_lab.mjs receipt   reçu public : empreinte de tête et couverture, sans donnée
// Journal hors de Git : ~/.harpoon-lab/agentic (ou HARPOON_LAB_DIR).
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir } from "node:os";
import path from "node:path";
import { fetchJson, fetchText } from "../lib/util.mjs";
import { rss } from "../lib/news.mjs";
import { fredAvailable } from "../lib/bitemporal.mjs";
import { sha256, canon, readLog, append, withLock } from "../lib/research/sealed_log.mjs";
import { H, MIN, slotOf, schedule, evaluate, validDays } from "../lib/research/agentic_lab.mjs";
const ROOT = path.resolve(import.meta.dirname, ".."), DIR = process.env.HARPOON_LAB_DIR || path.join(homedir(), ".harpoon-lab", "agentic"), FILE = path.join(DIR, "journal.jsonl");
const COINS = ["BTC", "ETH"], SERIES = ["DGS2", "DGS10", "DFII10", "VIXCLS"], sh = promisify(execFile), num = Number;
const post = (body) => fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeout: 12000 }, 2);
const guard = async (f) => { try { return await f(); } catch (e) { return { status: "manquant", reason: String(e.message || e).slice(0, 120) }; } };
const ticksOf = (recs) => recs.filter((r) => r.type === "tick");

async function collect(ticks) {
  const startedAt = Date.now(), last = (f) => ticks.findLast((t) => f(t)), market = {}, candles = {}, fundings = {};
  const ctx = await guard(async () => { const [m, c] = await post({ type: "metaAndAssetCtxs" }); return Object.fromEntries(m.universe.map((u, i) => [u.name, c[i]])); });
  await Promise.all(COINS.map(async (coin) => {
    market[coin] = await guard(async () => {
      const b = await post({ type: "l2Book", coin }), receivedAt = Date.now(), lv = (s) => s.slice(0, 10).map((x) => [num(x.px), num(x.sz)]), c = ctx[coin] ?? {};
      const bids = lv(b.levels[0]), asks = lv(b.levels[1]), age = receivedAt - b.time;
      if (!(bids[0]?.[0] > 0 && asks[0]?.[0] > bids[0][0])) throw new Error("carnet croisé ou vide");
      return { status: Math.abs(age) <= MIN ? "ok" : "périmé", exchangeAt: b.time, receivedAt, bids, asks, mark: num(c.markPx) || null, oracle: num(c.oraclePx) || null, fundingNow: c.funding ?? null, openInterest: c.openInterest ?? null, volume24h: c.dayNtlVlm ?? null };
    });
    const known = Math.max(0, ...ticks.flatMap((t) => (t.candles?.[coin] ?? []).map((k) => k[0]))), paid = Math.max(0, ...ticks.flatMap((t) => (t.fundings?.[coin] ?? []).map((k) => k[0])));
    const k = await guard(async () => (await post({ type: "candleSnapshot", req: { coin, interval: "1h", startTime: known ? known + H : startedAt - 200 * H, endTime: startedAt } })).filter((x) => x.t > known && x.t + H + 5000 <= Date.now()).map((x) => [x.t, num(x.o), num(x.h), num(x.l), num(x.c), num(x.v)]));
    candles[coin] = Array.isArray(k) ? k : [];
    const f = await guard(async () => (await post({ type: "fundingHistory", coin, startTime: paid ? paid + 1 : startedAt - 2 * H })).filter((x) => x.time > paid).map((x) => [x.time, num(x.fundingRate)]));
    fundings[coin] = Array.isArray(f) ? f : [];
  }));
  // macro : valeur telle que vue à cette heure. Notre première lecture tient lieu de millésime ; les révisions passées ne sont pas connues.
  const due = (f, h) => { const t = last((x) => x.macro?.[f]?.status === "ok"); return !t || startedAt - t.receivedAt >= h * H; }, seen = new Set(ticks.flatMap((t) => (t.macro?.fed?.items ?? []).map((x) => x.id)));
  const macro = {
    fed: !due("fed", 1) ? { status: "déjà lu" } : await guard(async () => ({ status: "ok", items: rss(await fetchText("https://www.federalreserve.gov/feeds/press_monetary.xml", {}, 2), "Fed", 25).map((x) => ({ id: sha256(`${x.t}|${x.title}`).slice(0, 16), publishedAt: x.t, firstSeen: Date.now(), title: x.title })).filter((x) => !seen.has(x.id)) })),
    fred: !due("fred", 6) ? { status: "déjà lu" } : await guard(async () => ({ status: "ok", series: await Promise.all(SERIES.map(async (id) => {
      const csv = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${new Date(startedAt - 20 * 24 * H).toISOString().slice(0, 10)}`, {}, 2), row = csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(",")).filter((x) => x[1] && x[1] !== ".").at(-1), a = fredAvailable(id, Date.parse(row[0]));
      return { id, observation: row[0], value: num(row[1]), releaseRuleAt: a.t, releaseEstimated: a.est, observedAt: Date.now() };
    })) })),
  };
  const house = await guard(async () => {
    await sh("git", ["fetch", "-q", "--no-write-fetch-head", "origin", "+refs/heads/state:refs/remotes/origin/state"], { cwd: ROOT, timeout: 30000 });
    const L = JSON.parse((await sh("git", ["show", "origin/state:paper/leagues.json"], { cwd: ROOT, maxBuffer: 1 << 26 })).stdout), at = Date.parse(L.updatedAt), e = L.entries.filter((x) => (x.division === "D2" || x.division === "D3") && x.d2?.book);
    const net = Object.fromEntries(COINS.map((c) => { const d = e.map((x) => x.d2.book.positions?.[c]?.dir ?? 0); return [c, { long: d.filter((x) => x > 0).length, short: d.filter((x) => x < 0).length, flat: d.filter((x) => !x).length }]; }));
    return { status: Date.now() - at <= 90 * MIN && at <= Date.now() ? "ok" : "périmé", updatedAt: at, observedAt: Date.now(), strategies: e.length, net };
  });
  return { type: "tick", startedAt, market, candles, fundings, macro, house,
    x: { status: "manquant", reason: "désactivé : ni accès payant ni cookies" }, cohort: { status: "manquant", reason: "cohorte gelée non fournie à ce poste" }, polymarket: { status: "exclu", reason: "exécution bid/ask/frais non validée" },
    modelCalls: 0, receivedAt: Date.now(), code: sha256(await readFile(path.join(ROOT, "lib/research/agentic_lab.mjs"), "utf8")).slice(0, 16) };
}
const specFile = JSON.parse(await readFile(path.join(ROOT, "docs/research/agentic_h1.json"), "utf8"));
const specOf = (recs) => { const r = recs.find((x) => x.type === "registration" && x.spec.id === specFile.id); if (r && r.specHash !== sha256(canon(specFile))) throw new Error("hypothèse modifiée après enregistrement : nouvel identifiant exigé"); return r ? { ...r.spec, startAt: r.startAt } : null; };
const view = (d) => ({ slot: d.slot, target: d.target, why: d.why, z: d.z });
function verify(log) {
  const spec = specOf(log.records), mine = spec ? schedule(ticksOf(log.records), spec) : [], said = log.records.filter((r) => r.type === "decision" && r.hypothesis === spec?.id);
  const diff = mine.filter((d, i) => canon(view(d)) !== canon(said[i] ? view(said[i]) : null)).length + Math.max(0, said.length - mine.length);
  return { spec, chain: "intacte", torn: !!log.torn, records: log.seq, head: log.head, decisions: said.length, decisionsDifferentes: diff };
}
const cmd = process.argv[2] || "tick";
if (cmd === "tick") await withLock(FILE, async () => {
  let log = await readLog(FILE);
  if (!specOf(log.records)) { const now = Date.now(); log = await append(FILE, [{ type: "registration", at: now, spec: specFile, specHash: sha256(canon(specFile)), startAt: slotOf(now, specFile) + specFile.slotHours * H }]); }
  const spec = specOf(log.records), before = ticksOf(log.records);
  if (before.length && Date.now() - before.at(-1).receivedAt < 4 * MIN) return console.log(JSON.stringify({ skipped: "relevé de moins de 4 min", seq: log.seq }));
  log = await append(FILE, [await collect(before)]);
  const ticks = ticksOf(log.records), t = ticks.at(-1), d = schedule(ticks, spec).at(-1);
  if (d?.i === ticks.length - 1) log = await append(FILE, [{ type: "decision", hypothesis: spec.id, at: Date.now(), tick: t.hash, ...view(d), sources: { marché: t.market[spec.asset].status, macro: "lue, non utilisée", algos: `${t.house.status}, non utilisée`, x: "manquante", cohorte: "manquante" }, model: null }]);
  console.log(JSON.stringify({ seq: log.seq, head: log.head.slice(0, 16), durationMs: t.receivedAt - t.startedAt, market: Object.fromEntries(COINS.map((c) => [c, t.market[c].status])), newCandles: t.candles.BTC.length, fundings: t.fundings.BTC.length, macro: [t.macro.fed.status, t.macro.fred.status], house: t.house.status, decision: d?.i === ticks.length - 1 ? view(d) : null, startAt: new Date(spec.startAt).toISOString() }));
});
else {
  const log = await readLog(FILE), v = verify(log), ticks = ticksOf(log.records); if (!v.spec) throw new Error("aucune hypothèse enregistrée");
  if (cmd === "verify") console.log(JSON.stringify({ ...v, spec: v.spec.id }));
  else if (cmd === "report") console.log(JSON.stringify(evaluate(ticks, v.spec), null, 1));
  else if (cmd === "receipt") console.log(JSON.stringify({ at: new Date().toISOString(), hypothesis: v.spec.id, specHash: sha256(canon(specFile)), startAt: new Date(v.spec.startAt).toISOString(), seq: log.seq, head: log.head, ticks: ticks.length, from: new Date(ticks[0].receivedAt).toISOString(), to: new Date(ticks.at(-1).receivedAt).toISOString(), decisions: v.decisions, validDays: validDays(ticks, v.spec).length, marketOk: ticks.filter((t) => t.market.BTC.status === "ok").length, modelCalls: 0 }));
  else throw new Error("commande inconnue");
  if (v.decisionsDifferentes) { console.error("décisions du journal différentes du rejeu"); process.exitCode = 1; }
}
