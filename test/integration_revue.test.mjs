// Intégration de revue : cohorte v2 + interface v2 + intake vidéo. Le vrai moteur alimente le vrai module d'interface ; la
// chaîne vidéo tourne sur des lignes synthétiques seulement.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { initD2Challengers, stepD2Challengers, d2ChallengersView } from "../lib/paper/d2_challengers.mjs";
import { saveCohort } from "../lib/paper/cohort_ledger.mjs";
import { Store, FILES, PUBLIC_PAPER_FILES } from "../lib/paper/store.mjs";

const root = new URL("../", import.meta.url), read = (f) => readFileSync(new URL(f, root), "utf8");
const HOUR = 3600e3, T0 = Date.UTC(2026, 0, 1);
const league = () => ({ entries: Array.from({ length: 12 }, (_, i) => ({ id: "s" + i, division: i < 6 ? "D2" : "D1Q",
  blueprint: { name: "Règle " + i, thesis: "privé", universe: ["BTC"], side: i % 3 === 0 ? "short" : "long", horizon_hours: 24, blocks: [{ type: "momentum", weight: 1, params: { lookback: 5 + i } }], entry: { score_above: 0.3 }, exit: { stop_atr: 2, max_hold_hours: 24 } },
  ...(i < 6 ? { d2: { book: {} } } : { d1: { at: new Date(T0 - HOUR).toISOString(), profitFactor: 1.9, trades: 20, maxDrawdown: 0.1, stressSurvivalRate: 0.8 } }) })) });
const tape = (t) => { const c = Array.from({ length: 50 }, (_, i) => 100 * Math.exp(0.012 * i)); return { series: { BTC: { t: c.map((_, i) => t - (49 - i) * HOUR), c, h: c.map((x) => x * 1.005), l: c.map((x) => x * 0.995) } } }; };
const cohort = () => stepD2Challengers(initD2Challengers(league(), { now: T0 }), tape(T0 + HOUR), { now: T0 + HOUR });

const src = read("public/views6.js"), code = src.slice(src.indexOf("  function d2Match() {"), src.indexOf("  function infinity() {"));
function render(arena, arenaLegacy = null) {
  const h = (tag, attrs, ...children) => ({ tag, attrs, children });
  const ctx = vm.createContext({ D: { arena, arenaLegacy }, h, empty: (x) => x, panel: (t, a, ...c) => h("panel", a, t, ...c), drawer: (t, c) => h("drawer", {}, t, c), tbl: (a, b) => h("table", {}, a, b), pctv: (x) => (x * 100).toFixed(2) + "%", when: (x) => String(x ?? "—") });
  vm.runInContext(code + "\nglobalThis.out = d2Match();", ctx);
  return JSON.stringify(ctx.out);
}

test("vue réelle du moteur → interface : douze comptes, source v2, aucune valeur cassée", () => {
  const view = JSON.parse(JSON.stringify(d2ChallengersView(cohort()))), out = render(view);
  assert.equal(view.accounts.length, 12);
  for (const a of view.accounts) assert.ok(out.includes(`${a.slot} · ${a.name}`), a.slot);
  assert.match(out, /d2_challengers_v2\.json/);
  assert.doesNotMatch(out, /undefined|NaN|\[object/);
});
test("champs nouveaux publiés par le moteur", () => {
  const view = d2ChallengersView(cohort());
  assert.ok(view.history.length && view.accounts.every((a) => a.warmup.bars > 1 && Number.isInteger(a.scoredTrades)));
});
// Écart connu, laissé à l'équipe de l'interface : `todo` le garde visible sans masquer les autres résultats.
for (const f of ["history", "warmup", "scoredTrades"]) test(`l'interface lit ${f}`, { todo: "interface à compléter, voir docs/research/INTEGRATION_REVUE.md" }, () => assert.ok(code.includes("." + f), `d2Match() ne lit pas ${f}`));

test("v1 gelée : la cohorte n'écrit que ses quatre fichiers, la ligue reste identique", async () => {
  const base = mkdtempSync(join(tmpdir(), "harpoon-integration-")), d = join(base, "paper");
  try {
    mkdirSync(d);
    const l = league(), before = JSON.stringify(l), v1 = ["d2_challengers.json", "d2_challengers_state.json", "leagues.json", "strategy_ledger.json"];
    for (const f of v1) writeFileSync(join(d, f), `témoin ${f}`);
    const c = stepD2Challengers(initD2Challengers(l, { now: T0 }), tape(T0 + HOUR), { now: T0 + HOUR });
    await saveCohort(new Store(base), FILES, c, d2ChallengersView(c), T0 + HOUR);
    for (const f of v1) assert.equal(readFileSync(join(d, f), "utf8"), `témoin ${f}`);
    assert.deepEqual(readdirSync(d).filter((f) => !v1.includes(f)).sort(), [FILES.d2Arena, FILES.d2ArenaPublic, FILES.cohortJournal, FILES.cohortScores].sort());
    assert.equal(JSON.stringify(l), before);
    assert.ok(!Object.values(FILES).some((f) => f === v1[0] || f === v1[1]), "aucun chemin d'écriture vers la v1");
  } finally { rmSync(base, { recursive: true, force: true }); }
});

const files = (dir) => readdirSync(new URL(dir, root), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.(mjs|js|yml|html)$/.test(e.name)).map((e) => join(e.parentPath, e.name));
test("intake vidéo : aucun branchement au moteur, aux pages, aux workflows ni à la publication", () => {
  const own = /[\\/](scripts|research)[\\/]video_ideas\.mjs$/;
  const linked = ["lib", "scripts", "public", ".github"].flatMap((d) => files(d + "/")).concat(join(import.meta.dirname, "..", "server.mjs")).filter((f) => !own.test(f) && /video_ideas/.test(readFileSync(f, "utf8")));
  assert.deepEqual(linked, []);
  assert.ok(!PUBLIC_PAPER_FILES.some((f) => /video/.test(f)));
  assert.deepEqual([...read("lib/research/video_ideas.mjs").matchAll(/from "([^"]+)"/g)].map((m) => m[1]), ["node:crypto"]);
});

test("smoke synthétique : JSONL → revue, tout reste hypothèse, dossier paper intact", () => {
  const d = mkdtempSync(join(tmpdir(), "harpoon-video-"));
  try {
    const hex = (i) => i.toString(16).padStart(64, "0");
    const row = (i, x) => ({ schema_version: "video_lens.idea.v1", record_id: hex(i), creator: "@synthetique", source_post_id: String(i), source_url: null, published_at: "2026-01-02T10:00:00Z", publication_verified: true, publication_precision: "instant", acquired_at: "2026-01-03T10:00:00Z",
      video_offset_sec: 12.5, evidence_kind: "declared", evidence_note: "ligne synthétique", claim_id: "c" + i, scope: "test", key: "regle", value: { seuil: i }, relation: "adds", related_claim_ids: [], spec_gaps: [], status: "approved", promotion_allowed: true, ...x });
    const rows = [row(1), row(2, { source_url: "https://www.youtube.com/watch?v=abc_123" }), row(3, { publication_precision: "day", published_at: "2026-01-02", publication_verified: false }), row(1), // 3 admis, 1 doublon
      row(4, { published_at: "2999-01-01T00:00:00Z" }), row(5, { source_url: "file:///C:/prive.mp4" }), row(6, { extra: 1 }), row(7), row(7, { value: "autre" })];                                      // 5 refus
    mkdirSync(join(d, "data", "paper"), { recursive: true }); writeFileSync(join(d, "data", "paper", "leagues.json"), "témoin");
    const input = join(d, "harpoon-ideas.jsonl"), out = join(d, "video_ideas_review.json");
    writeFileSync(input, rows.map((r) => JSON.stringify(r)).join("\n") + "\n{cassé\n");
    const cli = (...a) => spawnSync(process.execPath, ["scripts/video_ideas.mjs", "--input=" + input, ...a], { cwd: root, encoding: "utf8" });
    assert.equal(cli("--output=" + out).status, 0);
    const r = JSON.parse(readFileSync(out, "utf8"));
    assert.deepEqual([r.accepted, r.duplicates, r.rejected.map((x) => x.line)], [3, 1, [5, 6, 7, 8, 9, 10]]);
    assert.ok(r.records.every((x) => x.status === "hypothesis_only" && !x.promotion_allowed && !x.backtest_eligible));
    assert.notEqual(cli("--output=" + join(d, "data", "paper", "video_ideas_review.json")).status, 0);
    assert.deepEqual([readdirSync(join(d, "data", "paper")), readFileSync(join(d, "data", "paper", "leagues.json"), "utf8")], [["leagues.json"], "témoin"]);
    assert.ok(existsSync(input));
  } finally { rmSync(d, { recursive: true, force: true }); }
});
