// Collecte prospective du laboratoire agentic : un relevé par appel, papier seulement, aucune clé. Seule la commande arms appelle un modèle.
//   node scripts/agentic_lab.mjs collect   relevé déterministe, H1 (règle fixe) et résumé public, sans modèle : tâche planifiée Windows, voir docs/research/COLLECTEUR_WINDOWS.md
//   node scripts/agentic_lab.mjs creneau   côté agent : bras de H3 et attente de H2 si un créneau est ouvert ; ne collecte que si le collecteur manque
//   node scripts/agentic_lab.mjs tick      collect sans publication, puis creneau (sans nouveau relevé si le dernier a moins de 4 min)
//   node scripts/agentic_lab.mjs verify    chaîne intacte, décisions identiques au rejeu
//   node scripts/agentic_lab.mjs report    témoins, coûts simples et doublés, verdict
//   node scripts/agentic_lab.mjs receipt   reçu public : empreinte de tête et couverture, sans donnée
//   node scripts/agentic_lab.mjs brief     paquet de dépêches scellé du créneau en cours, à lire par l'agent (hypothèse n° 2)
//   node scripts/agentic_lab.mjs decide <score> <confiance> "<raison>"   décision de l'agent, une par créneau, 30 min au plus
//   node scripts/agentic_lab.mjs arms      quatre bras de l'hypothèse n° 3 (appelé par tick à l'ouverture du créneau) : sessions neuves, sans outil
//   node scripts/agentic_lab.mjs publish   résumé public sans donnée privée, sur la branche agentic-public
//   node scripts/agentic_lab.mjs noter "<lien | actif | fait ou opinion | langue | résumé>"   ajoute une observation humaine au carnet de veille
//   node scripts/agentic_lab.mjs carnet    dernier carnet scellé ; refusé tant que la décision de H2 est attendue
// Journal hors de Git : ~/.harpoon-lab/agentic (ou HARPOON_LAB_DIR).
import { readFile, writeFile, appendFile, mkdtemp, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fetchJson, fetchText } from "../lib/util.mjs";
import { rss } from "../lib/news.mjs";
import { fredAvailable } from "../lib/bitemporal.mjs";
import { sha256, canon, readLog, append, withLock } from "../lib/research/sealed_log.mjs";
import { packOf, refusal, agentSchedule, evaluateAgent, targetOf } from "../lib/research/agentic_sentiment.mjs";
import { collectSources, seenIds } from "../lib/research/source_registry.mjs";
import { marketBlock, officialBlock, socialBlock, question, armTarget, armRefusal, evaluateArms } from "../lib/research/agentic_arms.mjs";
import { watchPass, notebookFor } from "../lib/research/watch.mjs";
import { publicStatus } from "../lib/research/agentic_public.mjs";
import { H, MIN, slotOf, schedule, evaluate, validDays } from "../lib/research/agentic_lab.mjs";
const ROOT = path.resolve(import.meta.dirname, ".."), DIR = process.env.HARPOON_LAB_DIR || path.join(homedir(), ".harpoon-lab", "agentic"), FILE = path.join(DIR, "journal.jsonl"), VEILLE = path.join(DIR, "..", "veille");
const COINS = ["BTC", "ETH"], SERIES = ["DGS3MO", "DGS2", "DGS10", "DFII10", "VIXCLS"], sh = promisify(execFile), num = Number;
const post = (body) => fetchJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeout: 12000 }, 2);
const guard = async (f) => { try { return await f(); } catch (e) { return { status: "manquant", reason: String(e.message || e).slice(0, 120) }; } };
const ticksOf = (recs) => recs.filter((r) => r.type === "tick");

async function collect(ticks, by) {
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
    modelCalls: 0, by, receivedAt: Date.now(), code: sha256(await readFile(path.join(ROOT, "lib/research/agentic_lab.mjs"), "utf8")).slice(0, 16) };
}
const specFile = JSON.parse(await readFile(path.join(ROOT, "docs/research/agentic_h1.json"), "utf8"));
const specOf = (recs) => { const r = recs.find((x) => x.type === "registration" && x.spec.id === specFile.id); if (r && r.specHash !== sha256(canon(specFile))) throw new Error("hypothèse modifiée après enregistrement : nouvel identifiant exigé"); return r ? { ...r.spec, startAt: r.startAt } : null; };
const agentFile = JSON.parse(await readFile(path.join(ROOT, "docs/research/agentic_h2.json"), "utf8"));
const agentSpecOf = (recs) => { const r = recs.find((x) => x.type === "registration" && x.spec.id === agentFile.id); if (r && r.specHash !== sha256(canon(agentFile))) throw new Error("hypothèse n° 2 modifiée après enregistrement"); return r ? { ...r.spec, startAt: r.startAt } : null; };
const armsFile = JSON.parse(await readFile(path.join(ROOT, "docs/research/agentic_h3.json"), "utf8"));
const armsSpecOf = (recs) => { const r = recs.find((x) => x.type === "registration" && x.spec.id === armsFile.id); if (r && r.specHash !== sha256(canon(armsFile))) throw new Error("hypothèse n° 3 modifiée après enregistrement"); return r ? { ...r.spec, startAt: r.startAt } : null; };
const ANSWER = JSON.stringify({ type: "object", properties: { score: { type: "number", minimum: -1, maximum: 1 }, pUp: { type: "number", minimum: 0, maximum: 1 }, reason: { type: "string" }, factors: { type: "array", items: { type: "string" }, maxItems: 2 } }, required: ["score", "pUp", "reason", "factors"] });
// Une question, une session neuve : dossier vide, aucun outil, aucune clé transmise.
async function ask(text, h3, cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE)/i.test(k))), t0 = Date.now();
  const c = sh("claude", ["-p", "--safe-mode", "--model", h3.model, "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--system-prompt", h3.system, "--json-schema", ANSWER, "--output-format", "json"], { cwd, env, timeout: 90000, maxBuffer: 1 << 24 }); c.child.stdin.end(text);
  const r = JSON.parse((await c).stdout), a = r.structured_output; if (r.is_error || !a) throw new Error("réponse sans structure"); return { score: a.score, pUp: a.pUp, rationale: String(a.reason).slice(0, 300), factors: a.factors.slice(0, 2).map((x) => String(x).slice(0, 40)), latencyMs: Date.now() - t0, tokens: Object.values(r.modelUsage ?? {}).reduce((s, u) => s + u.inputTokens + u.cacheCreationInputTokens + u.cacheReadInputTokens + u.outputTokens, 0), models: Object.keys(r.modelUsage ?? {}) };
}
async function arms() {
  let log = await readLog(FILE); const h3 = armsSpecOf(log.records), slot = slotOf(Date.now(), h3); if (slot < h3.startAt || Date.now() - slot > h3.maxDelayMin * MIN) return { rien: "hors créneau" };
  const done = () => log.records.filter((r) => r.type === "arm_decision"), left = Object.keys(h3.arms).filter((a) => !done().some((d) => d.slot === slot && d.arm === a)); if (!left.length) return { rien: "déjà décidé" };
  let p = log.records.find((r) => r.type === "arm_pack" && r.slot === slot);
  if (!p) { const s = await guard(() => fetchJson(STATE_URL + "?t=" + Date.now(), { timeout: 20000 }, 2)), now = Date.now(); log = await append(FILE, [{ type: "arm_pack", hypothesis: h3.id, slot, receivedAt: now, blocks: { marche: marketBlock(ticksOf(log.records), now, h3), officiel: officialBlock(log.records, now, h3), reseaux: socialBlock(s, now, h3) } }]); p = log.records.at(-1); }
  const cwd = await mkdtemp(path.join(tmpdir(), "harpoon-bras-")), base = { type: "arm_decision", hypothesis: h3.id, slot, pack: p.hash, model: h3.model };
  const got = await Promise.all(left.map(async (arm) => { const q = question(arm, p, h3); if (q.unavailable) return { ...base, arm, at: Date.now(), score: null, pUp: null, target: null, unavailable: q.unavailable };
    try { const a = await ask(q.text, h3, cwd); return { ...base, arm, at: Date.now(), inputHash: sha256(q.text), ...a, target: armTarget(a.score, h3) }; } catch (e) { return { arm, failed: String(e.message || e).slice(0, 160) }; } }));
  await rm(cwd, { recursive: true, force: true });
  const packs = log.records.filter((r) => r.type === "arm_pack"), keep = [], lost = [];   // panne technique : pas de décision, nouvel essai au relevé suivant s'il reste du temps
  for (const d of got) { const no = d.failed ?? armRefusal(d, packs, [...done(), ...keep], h3); no ? lost.push(`${d.arm} : ${no}`) : keep.push(d); }
  // ni score ni cible à l'écran : l'agent de H2 lit cette sortie avant de décider
  log = await append(FILE, keep); return { slot: new Date(slot).toISOString(), bras: Object.fromEntries(keep.map((d) => [d.arm, d.unavailable ?? { répondu: true, ms: d.latencyMs, jetons: d.tokens }])), échecs: lost };
}
const STATE_URL = "https://eclin-hub.github.io/0xHarpoon/state.json";
const view = (d) => ({ slot: d.slot, target: d.target, why: d.why, z: d.z });
function verify(log) {
  const spec = specOf(log.records), mine = spec ? schedule(ticksOf(log.records), spec) : [], said = log.records.filter((r) => r.type === "decision" && r.hypothesis === spec?.id);
  const h2 = agentSpecOf(log.records), packs = log.records.filter((r) => r.type === "pack"), agent = log.records.filter((r) => r.type === "agent_decision"), bad = agent.filter((d, i) => !h2 || refusal(d, packs, agent.slice(0, i), h2) || d.target !== targetOf(d.score, h2)).length;
  const h3 = armsSpecOf(log.records), ap = log.records.filter((r) => r.type === "arm_pack"), ad = log.records.filter((r) => r.type === "arm_decision"), bad3 = ad.filter((d, i) => !h3 || armRefusal(d, ap, ad.slice(0, i), h3)).length;
  const diff = bad + bad3 + mine.filter((d, i) => canon(view(d)) !== canon(said[i] ? view(said[i]) : null)).length + Math.max(0, said.length - mine.length);
  return { spec, chain: "intacte", torn: !!log.torn, records: log.seq, head: log.head, decisions: said.length, decisionsAgent: agent.length, decisionsBras: ad.length, decisionsDifferentes: diff };
}
const cmd = process.argv[2] || "tick";
const FRESH = 4 * MIN, SILENT = 20 * MIN;   // rien de neuf avant 4 min ; au-delà de 20 min sans relevé, l'agent collecte à la place du collecteur
// Verrou unique du journal : attendre son tour, jamais passer outre. Un second passage trouve alors un relevé récent et n'écrit rien.
async function turn(file, fn, waitMs = 150e3) { for (const t0 = Date.now(); ; await new Promise((ok) => setTimeout(ok, 1500))) { let mine = false; try { return await withLock(file, () => { mine = true; return fn(); }); } catch (e) { if (mine || !/verrouillé/.test(e.message) || Date.now() - t0 > waitMs) throw e; } } }
// Relevé, décision de la règle fixe H1 et lecture horaire des sources. Aucun modèle. Sous verrou.
async function gather(by) {
  let log = await readLog(FILE);
  for (const [of, file] of [[specOf, specFile], [agentSpecOf, agentFile], [armsSpecOf, armsFile]]) if (!of(log.records)) { const now = Date.now(); log = await append(FILE, [{ type: "registration", at: now, spec: file, specHash: sha256(canon(file)), startAt: slotOf(now, file) + file.slotHours * H }]); }
  const spec = specOf(log.records), before = ticksOf(log.records);
  if (before.length && Date.now() - before.at(-1).receivedAt < FRESH) return { skipped: "relevé de moins de 4 min", seq: log.seq };
  log = await append(FILE, [await collect(before, by)]);
  const ticks = ticksOf(log.records), t = ticks.at(-1), d = schedule(ticks, spec).at(-1);
  if (d?.i === ticks.length - 1) log = await append(FILE, [{ type: "decision", hypothesis: spec.id, at: Date.now(), tick: t.hash, ...view(d), sources: { marché: t.market[spec.asset].status, macro: "lue, non utilisée", algos: `${t.house.status}, non utilisée`, x: "manquante", cohorte: "manquante" }, model: null }]);
  // registre des sources : une lecture par heure au plus, après le relevé de marché et sans pouvoir l'empêcher
  let sources = "déjà lues"; const lastSrc = log.records.findLast((r) => r.type === "sources"); if (!lastSrc || Date.now() - lastSrc.receivedAt >= 55 * MIN) { const r = await collectSources(seenIds(log.records)); log = await append(FILE, [r]); const v = Object.entries(r.sources); sources = `${v.filter(([, x]) => x.status === "ok").length} sur ${v.length}${v.some(([, x]) => x.status !== "ok") ? ", manquent " + v.filter(([, x]) => x.status !== "ok").map(([k]) => k).join(" ") : ""}`; }
  return { seq: log.seq, head: log.head.slice(0, 16), par: by, durationMs: t.receivedAt - t.startedAt, market: Object.fromEntries(COINS.map((c) => [c, t.market[c].status])), newCandles: t.candles.BTC.length, fundings: t.fundings.BTC.length, macro: [t.macro.fed.status, t.macro.fred.status], house: t.house.status, sources, decision: d?.i === ticks.length - 1 ? view(d) : null };
}
// Créneau de décision, côté agent. Un relevé manquant depuis l'ouverture du créneau, ou depuis plus de 20 min, est fait ici.
async function creneau() {
  let log = await readLog(FILE); const h2 = agentSpecOf(log.records), h3 = armsSpecOf(log.records), last = () => ticksOf(log.records).at(-1), open = (h) => { const s = slotOf(Date.now(), h); return s >= h.startAt && Date.now() - s < h.maxDelayMin * MIN ? s : null; };
  let secours = null; if (Date.now() - (last()?.receivedAt ?? 0) > SILENT || (open(h2) && last().receivedAt < open(h2))) secours = await gather("agent, secours");
  const quatre = await guard(arms); if (quatre.bras || quatre.status) console.log(JSON.stringify(quatre));
  log = await readLog(FILE); const slot = open(h2);
  // preuve d'ordre seulement : heure et empreinte du carnet déjà scellé, jamais son contenu (il ne fait partie ni de H2 ni de H3)
  const c = await notebookFor(VEILLE, Date.now()).catch(() => null);
  return { agentAttendu: slot !== null && !log.records.some((r) => r.type === "agent_decision" && r.slot === slot), seq: log.seq, dernierRelevé: new Date(last().receivedAt).toISOString(), par: last().by ?? "agent", collecteSecours: secours, carnet: c?.status === "ok" ? { scellé: new Date(c.at).toISOString(), empreinte: c.hash.slice(0, 16), x: c.x } : "manquant" };
}
// Résumé calculé et envoyé sous un verrou à part : le plus ancien ne peut pas remplacer le plus récent, et le journal reste libre pendant l'envoi.
const publish = (target) => turn(FILE + ".publication", async () => {
  if (!target && process.env.HARPOON_LAB_DIR) return { publié: "non, dossier d'essai" };
  const log = await turn(FILE, () => readLog(FILE)), v = verify(log); if (v.decisionsDifferentes) throw new Error("journal à contrôler : rien n'est publié");
  const ticks = ticksOf(log.records), h2 = agentSpecOf(log.records), body = JSON.stringify(publicStatus({ log, ticks, spec: v.spec, h1: evaluate(ticks, v.spec), h1Schedule: schedule(ticks, v.spec), agentSpec: h2, h2: evaluateAgent(ticks, log.records, h2, v.spec), armsSpec: armsSpecOf(log.records), h3: armsSpecOf(log.records) && evaluateArms(ticks, log.records, armsSpecOf(log.records)), days: validDays(ticks, v.spec), veille: (await notebookFor(VEILLE, Date.now()).catch(() => null)) }), null, 1) + "\n";
  if (/0x[0-9a-f]{40}/i.test(body)) throw new Error("adresse dans le résumé public");
  if (target) { await writeFile(target, body); return { écrit: target }; }
    // branche à un seul fichier, ajout de commits, jamais de force : un refus laisse la version précédente en ligne
    let ID = {}; const git = async (args, input) => { const c = sh("git", args, { cwd: ROOT, timeout: 60000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", ...ID } }); if (input !== undefined) c.child.stdin.end(input); return (await c).stdout.trim(); };
    const mail = await git(["log", "-1", "--format=%ae", "origin/main"]); ID = { GIT_AUTHOR_NAME: "0xHarpoon lab", GIT_COMMITTER_NAME: "0xHarpoon lab", GIT_AUTHOR_EMAIL: mail, GIT_COMMITTER_EMAIL: mail };
    await git(["fetch", "-q", "--no-write-fetch-head", "origin", "+refs/heads/agentic-public:refs/remotes/origin/agentic-public"]).catch(() => null);
    const parent = await git(["rev-parse", "-q", "--verify", "refs/remotes/origin/agentic-public"]).catch(() => null), blob = await git(["hash-object", "-w", "--stdin"], body), tree = await git(["mktree"], `100644 blob ${blob}\tagentic-status.json\n`);
    const commit = await git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", "Relevé public " + new Date().toISOString().slice(0, 16) + "Z"]);
    await git(["push", "-q", "origin", `${commit}:refs/heads/agentic-public`]); return { publié: commit.slice(0, 8), octets: body.length };
});
if (cmd === "tick") await turn(FILE, async () => { console.log(JSON.stringify(await gather("agent"))); console.log(JSON.stringify(await creneau())); });
else if (cmd === "creneau") await turn(FILE, async () => console.log(JSON.stringify(await creneau())));
else if (cmd === "collect") {
  // une ligne par exécution, hors de Git : heure UTC, résultat, code de sortie (0 fait ou déjà fait, 1 relevé impossible, 2 relevé fait mais non publié)
  const startedAt = new Date().toISOString(), run = { startedAt, pid: process.pid }; let code = 0;
  try { Object.assign(run, await turn(FILE, () => gather("tâche Windows"))); } catch (e) { code = 1; run.error = String(e.message || e).slice(0, 200); }
  // carnet de veille : registres et verrou à part ; une panne ici n'empêche ni le relevé ni sa publication
  if (!code && !run.skipped) run.veille = await guard(() => watchPass(VEILLE));
  if (!code && !run.skipped) try { run.publié = (await publish()).publié; } catch (e) { code = 2; run.error = String(e.message || e).slice(0, 200); }
  const line = JSON.stringify({ ...run, endedAt: new Date().toISOString(), exit: code }); await appendFile(path.join(DIR, "..", "collecteur.log"), line + "\n"); console.log(line); process.exitCode = code;
}
else if (cmd === "arms") await turn(FILE, async () => console.log(JSON.stringify(await arms())));
else if (cmd === "brief") await turn(FILE, async () => {
  let log = await readLog(FILE); const h2 = agentSpecOf(log.records), slot = slotOf(Date.now(), h2);
  if (slot < h2.startAt) return console.log(JSON.stringify({ rien: "premier créneau", startAt: new Date(h2.startAt).toISOString() }));
  if (Date.now() - slot > h2.maxDelayMin * MIN) return console.log(JSON.stringify({ rien: "créneau passé : maintien" }));
  let p = log.records.find((r) => r.type === "pack" && r.slot === slot);
  if (!p) { const s = await fetchJson(STATE_URL + "?t=" + Date.now(), { timeout: 20000 }, 2), receivedAt = Date.now(); log = await append(FILE, [{ type: "pack", hypothesis: h2.id, slot, receivedAt, pack: packOf(s, receivedAt, h2) }]); p = log.records.at(-1); }
  console.log(JSON.stringify({ créneau: new Date(slot).toISOString(), paquet: p.hash.slice(0, 16), état: p.pack.status, dépêches: p.pack.items.length })); console.log(h2.prompt);
  for (const x of p.pack.items) console.log(`${new Date(x.publishedAt).toISOString().slice(11, 16)} [${x.src}] ${x.title}`);
});
else if (cmd === "decide") await turn(FILE, async () => {
  const log = await readLog(FILE), h2 = agentSpecOf(log.records), at = Date.now(), slot = slotOf(at, h2), packs = log.records.filter((r) => r.type === "pack"), p = packs.find((x) => x.slot === slot);
  const d = { type: "agent_decision", hypothesis: h2.id, slot, at, pack: p?.hash ?? null, score: Number(process.argv[3]), confidence: Number(process.argv[4]), rationale: String(process.argv[5] ?? "").slice(0, 300), model: "claude-opus-5-6, relève T3, assisté", promptHash: sha256(h2.prompt) };
  const no = refusal(d, packs, log.records.filter((r) => r.type === "agent_decision"), h2); if (no) throw new Error("décision refusée : " + no);
  await append(FILE, [{ ...d, target: targetOf(d.score, h2) }]); console.log(JSON.stringify({ slot: new Date(slot).toISOString(), cible: targetOf(d.score, h2) }));
});
else if (cmd === "noter") {
  const { humanLine } = await import("../lib/research/watch.mjs"), l = String(process.argv[3] ?? "").replace(/[\r\n]+/g, " ").trim(); humanLine(l, Date.now());
  await turn(path.join(VEILLE, "saisie"), async () => { await watchPass(VEILLE, { open: false }).catch(() => null); await appendFile(path.join(VEILLE, "a-ajouter.txt"), "\n" + l + "\n"); });
  console.log(JSON.stringify(await watchPass(VEILLE, { open: false }).catch(() => ({ noté: "la ligne sera lue au prochain passage du collecteur" }))));
}
else if (cmd === "carnet") {
  const log = await turn(FILE, () => readLog(FILE)), h2 = agentSpecOf(log.records), slot = slotOf(Date.now(), h2); if (Date.now() - slot < h2.maxDelayMin * MIN && !log.records.some((r) => r.type === "agent_decision" && r.slot === slot)) throw new Error("décision de H2 attendue : le carnet n'est montré qu'après, il ne fait pas partie de son paquet");
  const c = await notebookFor(VEILLE, Date.now()); console.log(JSON.stringify({ état: c.status, scellé: c.at && new Date(c.at).toISOString(), entrées: c.items?.length ?? 0, x: c.x })); for (const x of (c.items ?? []).slice(0, 40)) console.log([x.publishedAt ? new Date(x.publishedAt).toISOString().slice(5, 16) : "date inconnue", x.provenance, x.nature, x.assets.join(","), x.corroboration ? `rapproché de ${x.corroboration}` : "seul", x.summary, x.url].join(" | "));
}
else if (cmd === "publish") console.log(JSON.stringify(await publish(process.argv[3])));
else {
  const log = await turn(FILE, () => readLog(FILE)), v = verify(log), ticks = ticksOf(log.records); if (!v.spec) throw new Error("aucune hypothèse enregistrée");
  if (cmd === "verify") console.log(JSON.stringify({ ...v, spec: v.spec.id }));
  else if (cmd === "report") console.log(JSON.stringify([evaluate(ticks, v.spec), agentSpecOf(log.records) && evaluateAgent(ticks, log.records, agentSpecOf(log.records), v.spec), armsSpecOf(log.records) && evaluateArms(ticks, log.records, armsSpecOf(log.records))], null, 1));
  else if (cmd === "receipt") console.log(JSON.stringify({ at: new Date().toISOString(), hypothesis: v.spec.id, specHash: sha256(canon(specFile)), startAt: new Date(v.spec.startAt).toISOString(), seq: log.seq, head: log.head, ticks: ticks.length, from: new Date(ticks[0].receivedAt).toISOString(), to: new Date(ticks.at(-1).receivedAt).toISOString(), decisions: v.decisions, validDays: validDays(ticks, v.spec).length, marketOk: ticks.filter((t) => t.market.BTC.status === "ok").length, agentDecisions: v.decisionsAgent, modelCalls: log.records.filter((r) => r.type === "arm_decision" && !r.unavailable).length }));
  else throw new Error("commande inconnue");
  if (v.decisionsDifferentes) { console.error("décisions du journal différentes du rejeu"); process.exitCode = 1; }
}
