// Refonte « terminal » du site (05/12/2026) : 5 espaces, sous-onglets, anciennes adresses redirigées, tiroirs grecs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

const rd = (f) => readFileSync(new URL("../../" + f, import.meta.url), "utf8");

test("navigation : 7 familles, chaque vue rangée une seule fois, liens valides, anciennes adresses redirigées vers une route existante", () => {
  const core = rd("public/core.js");
  const ctx = vm.createContext({});
  vm.runInContext(rd("public/nav.js") + "\n" + core.match(/const ROUTES = \[[\s\S]*?\];/)[0] + core.match(/const LEAGUE_JUMPS = \{[\s\S]*?\};/)[0] + core.match(/const ALIAS = \{[\s\S]*?\};/)[0]
    + "\nglobalThis.out = { Shell, SPACES: Shell.FAMILIES, ROUTES, ALIAS, LEAGUE_JUMPS };", ctx);
  const { Shell, SPACES, ROUTES, ALIAS, LEAGUE_JUMPS } = ctx.out;
  assert.deepEqual([...SPACES.map((s) => s.id)], ["cockpit", "agents", "ligues", "recherche", "macro", "baleines", "portefeuille"]);
  assert.deepEqual([...SPACES.map((s) => s.k)], ["1", "2", "3", "4", "5", "6", "7"]);
  assert.deepEqual([...ROUTES.map((r) => r.id)].sort(), ["cockpit", "dirs", "sent", "ligues", "juge", "fonds", "shadowopt", "zephyr", "ligues-match", "chimera", "labo", "xalpha", "baleines", "flux", "hl", "pm", "macro", "xasset", "cal", "globe", "alloc", "manuel"].sort());
  for (const r of ROUTES) assert.deepEqual([...SPACES.filter((s) => s.pages.some((p) => p.u === "#" + r.id)).map((s) => s.id)], [r.sp], r.id);
  for (const p of SPACES.flatMap((s) => [...s.pages])) p.u.startsWith("#") ? assert.ok(p.u === "#vault" || ROUTES.some((r) => "#" + r.id === p.u) || ALIAS[p.u.slice(1)], p.u) : assert.ok(existsSync(new URL("../../public/" + p.u.split("#")[0], import.meta.url)), p.u);
  assert.ok(Shell.DOCK.every((id) => SPACES.some((s) => s.id === id)));
  assert.equal(Shell.search("geopo")[0].u, "#globe"); assert.equal(Shell.search("zzz").length, 0); assert.equal(Shell.find("ledger.html#x").u, "ledger.html");
  for (const [hash, section] of Object.entries(LEAGUE_JUMPS)) { assert.equal(ALIAS[hash], "ligues"); assert.ok(rd("public/views6.js").includes(`id: "${section}"`), section); }
  assert.equal(ROUTES.find((r) => r.id === "macro").sp, "macro");
  assert.deepEqual([...ROUTES.filter((r) => r.archiveOnly).map((r) => r.id)].sort(), ["ligues-match", "zephyr"]);
  assert.ok(!LEAGUE_JUMPS["ligues-match"]);
  assert.equal(ROUTES.find((r) => r.id === "alloc").sp, "portefeuille");
  const ids = new Set(ROUTES.map((r) => r.id));
  for (const [k, v] of Object.entries(ALIAS)) { assert.ok(ids.has(v), `${k} → ${v}`); assert.ok(!ids.has(k), k); }
  for (const old of ["news", "calc", "funding", "histo", "social", "edge", "cot", "opts", "liq", "odds", "tape"]) assert.ok(ALIAS[old], old);
  assert.ok(!ROUTES.some((r) => r.id === "news" || r.id === "calc"));
});

test("lot 1 : Paper trading LLM retiré — plus de sous-onglet ni de vue, ancienne ancre #paper → Ligues & Labo, workflows sans vote IA", () => {
  const core = rd("public/core.js"), idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs"), paper = rd("scripts/paper.mjs");
  const ctx = vm.createContext({});
  vm.runInContext(core.match(/const ROUTES = \[[\s\S]*?\];/)[0] + core.match(/const LEAGUE_JUMPS = \{[\s\S]*?\};/)[0] + core.match(/const ALIAS = \{[\s\S]*?\};/)[0] + "\nglobalThis.out = { ROUTES, ALIAS };", ctx);
  assert.ok(!ctx.out.ROUTES.some((r) => r.id === "paper")); assert.equal(ctx.out.ALIAS.paper, "ligues");
  assert.ok(["chimera", "labo", "xalpha"].every((id) => ctx.out.ROUTES.some((r) => r.id === id && r.arch)));   // les autres archives restent
  assert.doesNotMatch(idx + snap, /views5\.js/);
  // vote, exécution et fichiers du livre : derrière le drapeau mainBook (CONFIG.mainBook.enabled = false)
  assert.match(paper, /const mainBook = CONFIG\.mainBook\.enabled \|\| args\.includes\("--main-book"\)/);
  assert.match(paper, /mode: !mainBook \? "retiré"/); assert.match(paper, /if \(mainBook\) await store\.savePortfolio\(next\)/);
  assert.match(paper, /if \(mainBook\) \{\s*await store\.appendJsonl\(FILES\.trades/); assert.match(paper, /useLlm: mainBook/);
  assert.match(paper, /if \(mainBook && process\.env\.OPENROUTER_API_KEY/);
  const fast = rd(".github/workflows/fast_tick.yml"), loop = rd(".github/workflows/trading_loop.yml"), upd = rd(".github/workflows/update.yml");
  assert.doesNotMatch(fast, /steps\.tick\.outputs\.shock|API_KEY|PAPER_LLM_PROVIDERS/);
  assert.doesNotMatch(loop + upd, /PAPER_LLM_PROVIDERS/); assert.doesNotMatch(upd, /DEEPSEEK_API_KEY/);
});

test("tiroirs grecs : chargés avant les vues, Ω et α en trois parties (mécanisme, seuils chiffrés, piège), aucune persistance", () => {
  const idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs"), greek = rd("public/greek.js");
  assert.match(idx, /core\.js[\s\S]*greek_text\.js[\s\S]*greek\.js[\s\S]*views1\.js/);
  assert.match(snap, /"core\.js", "greek_text\.js", "greek\.js"/);
  assert.doesNotMatch(greek, /localStorage/);
  const ctx = vm.createContext({});
  vm.runInContext(rd("public/greek_text.js") + "\nglobalThis.T = GreekText;", ctx);
  const om = Object.entries(ctx.T.omega);
  assert.ok(om.length >= 25, `${om.length} fiches Ω`);
  // fiche en trois parties : mécanisme, lecture avec au moins un seuil chiffré, piège classique
  for (const [k, v] of [...om, ...Object.entries(ctx.T.alpha)]) { assert.ok(v.title && v.mech && v.read && v.trap, k); assert.match(v.read, /\d/, k); assert.ok(v.mech.length + v.read.length + v.trap.length > 300, k); }
});

test("Cockpit : frise narrative à 6 actifs et 4 fenêtres, trois calques de catalyseurs, plus de calque de trades D3", () => {
  const core = rd("public/core.js"), idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs"), ck = rd("public/cockpit.js"), main = rd("public/main.js");
  assert.match(core, /const ROUTES = \[\s*\{ id: "cockpit"/); assert.match(core, /ALIAS = \{ dash: "cockpit"/);
  assert.match(idx, /views6\.js[\s\S]*cockpit\.js[\s\S]*main\.js/); assert.match(snap, /"views6\.js", "ligues\.js", "cockpit\.js"/);
  assert.match(ck, /candleSnapshot/);
  for (const c of ["xyz:GOLD", "xyz:CL", "xyz:SP500", "xyz:NVDA"]) assert.ok(ck.includes(`"${c}"`), c);
  assert.match(ck, /\[30, "30 j"\]/); assert.match(ck, /choice\(/);
  for (const l of ["Actualités", "Grands comptes & flux", "Macro & CFTC"]) assert.ok(ck.includes(l), l);
  assert.doesNotMatch(ck, /d3Trades|Trades D3/); assert.match(ck, /S\.catalysts/);
  assert.match(main, /fold\("cockpit", "dash"/);
});

test("fiches α / β : intention dédiée ou thèse, paramètres traduits du Blueprint (poids relatifs, portes, sortie, règles Polymarket)", () => {
  const ctx = vm.createContext({ h: (t, a, ...k) => ({ t, k: k.flat(Infinity) }), Greek: { omega: () => null, alpha: () => null, beta: () => null }, kpi: () => null });
  vm.runInContext(rd("public/greek_text.js") + rd("public/ligues.js") + "\nglobalThis.L = LeagueText;", ctx);
  const L = ctx.L;
  const e = { id: "x", name: "Test", family: "mean_reversion", blueprint: { thesis: "Thèse.", universe: ["ALL_PM"], side: "both", entry: { score_above: 0.39 },
    exit: { stop_atr: 1.3, take_profit_atr: 1.9, max_hold_hours: 6 }, blocks: [{ type: "polymarket_edge", weight: -0.55, params: { min_move: 0.099 } },
      { type: "rsi", weight: 0.45, params: { period: 14, low: 35, high: 70 } }, { type: "odds_band", weight: 0.1, params: { min: 0.15, max: 0.85 } }] } };
  const a = L.alphaFor(e); assert.equal(a.lead, "Thèse."); assert.match(a.mech, /écart excessif/); assert.ok(a.read && a.trap);
  const d = L.alphaFor({ ...e, id: "vault-h3-pm-mean-reversion" }); assert.ok(d.mech && d.read && d.trap && d.note);
  for (const [id, v] of Object.entries(L.ALPHA)) assert.ok(v.mech && v.read && v.trap, id);
  const b = L.beta(e).body(), txt = JSON.stringify(b);
  assert.match(b[0], /tous les marchés Polymarket du catalogue/); assert.match(b[0], /0,39/);
  assert.match(txt, /efface ce mouvement · pèse 55 %/); assert.match(txt, /RSI 14 : signal d'achat sous 35, de vente au-dessus de 70 \(retour à la moyenne\) · pèse 45 %/);
  assert.match(txt, /Porte de cote : Polymarket seulement entre 15 % et 85 %/);
  assert.match(b[2], /stop à 1,3 × l'ATR, objectif à 1,9 × l'ATR, au plus 6 h/); assert.match(b[2], /4 points de spread/);
  assert.match(L.block({ type: "linear_ml_score", weight: 0.48, params: { features: ["funding", "momentum"], coefs: [-1.3, 0.66] } }), /le funding pousse à la vente \(1,3\), l'élan sur 20 h pousse à l'achat \(0,66\)/);
});

test("lot 4 : Calculateur, Fil d'info et Réseaux retirés, alertes urgentes dans le Journal, liquidations filtrées, horodatage honnête", () => {
  const v2 = rd("public/views2.js"), v3 = rd("public/views3.js"), core = rd("public/core.js"), dr = rd("public/drawer.js"), main = rd("public/main.js");
  assert.doesNotMatch(v2, /App\.views\.calc\b/); assert.doesNotMatch(v3, /App\.views\.(news|social)\b/);
  assert.doesNotMatch(v2 + dr, /location\.hash = "calc"/);
  assert.match(v2, /Alertes urgentes/); assert.match(v2, /l\.list\.length >= 8/);
  assert.doesNotMatch(v2, /"Flux ", h\("em", \{\}, "en direct"\)/);
  assert.match(core, /vu par la collecte le/); assert.match(core, /stamp\(n\.t, "publié le"\)/);
  assert.match(main, /\["GEX", "gex"\]/);
});

test("pages fusionnées : Liquidité & Macro (courbe, CFTC et taux sur un écran), Baleines (classement + fil des mouvements)", () => {
  const core = rd("public/core.js"), main = rd("public/main.js"), v4 = rd("public/views4.js"), bal = rd("public/baleines.js"), idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs");
  assert.doesNotMatch(main, /fold\("macro", "cot"/); assert.doesNotMatch(v4, /App\.views\.cot\b/);
  for (const k of ["Lecture croisée", "Courbe et taux clés", "Positionnement des fonds (CFTC)", "Moteurs de la liquidité nette"]) assert.ok(v4.includes(k), k);
  assert.match(core, /\{ id: "baleines", t: "Grands comptes et mouvements", s: "Grands comptes", sp: "baleines" \}/); assert.match(core, /\{ id: "hl", [^}]*sp: "baleines" \}/);
  assert.match(bal, /Classement smart money/); assert.match(bal, /Fil des mouvements/); assert.match(bal, /onchain/);
  assert.match(idx, /cockpit\.js[\s\S]*baleines\.js[\s\S]*main\.js/); assert.match(snap, /"cockpit\.js", "baleines\.js"/);
});

test("allocation D3 : inverse-volatilité / inverse-drawdown, réserve 10 %, plafond 40 % redistribué, dérive ±10 %", () => {
  const ctx = vm.createContext({});
  vm.runInContext(rd("public/alloc_core.js") + "\nglobalThis.A = AllocCore;", ctx);
  const A = ctx.A, P = [{ id: "a", sigma: 0.01, maxDD: 0.02 }, { id: "b", sigma: 0.02, maxDD: 0.04 }, { id: "c", sigma: 0.04, maxDD: 0.08 }];
  const T = A.target(P, { capital: 5000 });
  // 1/σ et 1/DD dans le même rapport 4:2:1 → poids bruts 4/7, 2/7, 1/7 du capital investi (90 %)
  // a : 0,9 × 4/7 = 51,4 % > 40 % → plafonné, l'excédent va à b et c au prorata (2:1)
  const w = T.rows.map((r) => r.w);
  assert.ok(Math.abs(w[0] - 0.4) < 1e-9);
  assert.ok(Math.abs(w[1] - (0.9 * 2 / 7 + (0.9 * 4 / 7 - 0.4) * 2 / 3)) < 1e-9);
  assert.ok(Math.abs(w.reduce((x, y) => x + y, 0) - 0.9) < 1e-9); assert.ok(Math.abs(T.reserve - 0.1) < 1e-9);
  assert.equal(T.rows[0].eur, 2000); assert.equal(T.reserveEur, 500); assert.ok(T.rows[0].capped);
  // deux poches seulement : 2 × 40 % = 80 % < 90 % → le surplus rejoint la réserve
  const T2 = A.target(P.slice(0, 2), { capital: 5000 });
  assert.ok(Math.abs(T2.reserve - 0.2) < 1e-9);
  // plancher : un drawdown nul ne prend pas tout
  const T3 = A.target([{ id: "x", sigma: 0.01, maxDD: 0 }, { id: "y", sigma: 0.01, maxDD: 0.01 }], { capital: 1000, cap: 1 });
  assert.ok(Math.abs(T3.rows[0].w - T3.rows[1].w) < 1e-9);
  // saisie manuelle : prise telle quelle, réserve = le reste
  const T4 = A.target(P, { capital: 5000, overrides: { a: 0.3, b: 0.3, c: 0.2 } });
  assert.ok(T4.manual); assert.ok(Math.abs(T4.reserve - 0.2) < 1e-9);
  // dérive relative à la cible recalculée sur le total détenu ; poche hors D3 signalée
  const Dr = A.drift(T4, { a: 1800, b: 1500, c: 1000, reserve: 800, z: 200 });   // total 5 300 : cibles 1 590 / 1 590 / 1 060
  const by = Object.fromEntries(Dr.rows.map((r) => [r.id, r]));
  assert.equal(Dr.total, 5300); assert.ok(by.a.out && by.a.action < 0); assert.ok(!by.b.out); assert.equal(Dr.orphans.length, 1); assert.equal(Dr.nOut, 2);
  // poches tirées de leagues.json : seulement la D3, σ des rendements par cycle
  const lg = { entries: [{ id: "d3", name: "N", division: "D3", d2: { metrics: { maxDrawdown: 0.05 }, book: { returns: [[1, 0.01], [2, -0.01], [3, 0.01]] } } }, { id: "d2", division: "D2" }] };
  const pk = A.pockets(lg); assert.equal(pk.length, 1); assert.ok(Math.abs(pk[0].sigma - A.sd([0.01, -0.01, 0.01])) < 1e-12);
});

test("lot 1 : config du livre retiré et fichiers historiques encore lisibles (Mon Portefeuille, X Alpha)", async () => {
  const { CONFIG } = await import("../../lib/paper/config.mjs");
  const { PUBLIC_PAPER_FILES } = await import("../../lib/paper/store.mjs");
  assert.equal(CONFIG.mainBook.enabled, false); assert.equal(CONFIG.mainBook.retiredAt, "2026-12-11");
  for (const f of ["portfolio_state.json", "equity_curve.jsonl", "trades_history.jsonl", "model_votes.jsonl", "metrics.json"]) assert.ok(PUBLIC_PAPER_FILES.includes(f), f);
  // libellés sans partage LLM / D3 (leagues.meta sans llm ni d3)
  assert.match(rd("public/views6.js"), /stratégies D3 seules \(livre LLM retiré\)/);
});

test("lot 3.1 : la frise publie les catalyseurs regroupés et liste les sources agrégées au clic", () => {
  const srv = rd("server.mjs"), ck = rd("public/cockpit.js");
  assert.match(srv, /catalysts: catalysts\.clusterNews\(\(state\.catalysts \|\| \[\]\)\.map\(bitemporal\)\)/);
  assert.match(srv, /state\.catalysts = catalysts\.merge\(state\.catalysts, catalysts\.collect\(state\)\)/);   // historique brut gardé tel quel
  assert.match(ck, /sources agrégées/); assert.match(ck, /e\.sources\.map/);
});

test("lot 3.3 : Liquidité & Macro et Cockpit affichent l'arrêté (event_ts) et la publication (available_ts)", () => {
  const v4 = rd("public/views4.js"), ck = rd("public/cockpit.js"), macro = rd("lib/macro.mjs"), alt = rd("lib/alt.mjs");
  assert.match(v4, /publiée le \$\{dts\(s\.available\)\}/); assert.match(v4, /cot\.markets\[0\]\.available/);
  assert.match(ck, /positions arrêtées au \$\{dday\(e\.event_ts\)\}/);
  assert.match(macro, /fredAvailable\(s\.id, s\.date\)/); assert.match(alt, /available: cftcAvailable\(date\)\.t/);
});

test("Lot 3.4 · allocation : corrélation glissante des rendements journaliers (≥ 7 jours communs)", () => {
  const ctx = vm.createContext({});
  vm.runInContext(rd("public/alloc_core.js") + "\nglobalThis.A = AllocCore;", ctx);
  const A = ctx.A, D = 86400e3, T0 = Date.UTC(2026, 11, 1);
  // deux cycles par jour ; b = −a (anticorrélées), c = a × 2 décalée d'un cycle dans la journée (même rendement journalier ≈ 2a)
  const day = (k) => [0.01, -0.02, 0.015, -0.005, 0.03, -0.01, 0.02, 0.0, -0.015, 0.01, 0.005, -0.025, 0.012, 0.004, -0.008, 0.02][k];
  const book = (f, days, start = 0) => ({ returns: Array.from({ length: days }, (_, k) => [[T0 + (start + k) * D + 3600e3, f(day(start + k)) / 2], [T0 + (start + k) * D + 7200e3, f(day(start + k)) / 2]]).flat(), trades: [] });
  const E = (id, b) => ({ id, name: id.toUpperCase(), division: "D3", d2: { book: b, metrics: {} } });
  const lg = { entries: [E("a", book((x) => x, 16)), E("b", book((x) => -x, 16)), E("c", book((x) => 2 * x, 6, 10)), { id: "z", division: "D2", d2: { book: book((x) => x, 16) } }] };
  const P = A.pockets(lg);
  const dr = A.dailyReturns(P[0].entry);
  assert.equal(Object.keys(dr).length, 16);
  assert.ok(Math.abs(dr["2026-12-01"] - ((1.005 * 1.005) - 1)) < 1e-12);                           // cycles du jour composés
  const C = A.correlation(P);
  assert.deepEqual([...C.pairs.map((p) => `${p.a}-${p.b}:${p.common}/${p.n}:${p.enough}`)], ["a-b:16/14:true", "a-c:6/6:false", "b-c:6/6:false"]);
  assert.ok(C.pairs[0].rho < -0.999);                                                                 // fenêtre des 14 derniers jours communs
  assert.equal(C.pairs[0].from, "2026-12-03"); assert.equal(C.pairs[0].to, "2026-12-16");
  assert.equal(C.pairs[1].rho, null);                                                                 // 6 jours < 7 : pas de chiffre
  assert.equal(A.correlation(P, { min: 6 }).pairs[1].rho > 0.999, true);
  // la vue : bloc de corrélation branché dans le rendu, mention explicite d'un échantillon insuffisant ; coûts et verdict lus
  // dans entry.verdict (calculés côté serveur, test/paper/verdict.test.mjs)
  const v = rd("public/alloc.js");
  assert.match(v, /corrPanel\(P\)/); assert.match(v, /échantillon insuffisant/);
});

test("mise en page : jauge + barres repliables (Régime de marché) et titres de panneau rétrécissables (rangée de grecs)", () => {
  const css = rd("public/app.css"), v4 = rd("public/views4.js");
  assert.match(v4, /h\("div", \{ class: "hero wrap" \}, z\.g, z\.parts\)/);
  assert.doesNotMatch(v4, /minmax\(180px,240px\) minmax\(0,1fr\)/);                                // ancienne grille : barres rognées à 1024 px
  assert.match(css, /\.hero\.wrap \{ display: flex; flex-wrap: wrap; \}/);
  assert.match(css, /\.hero\.wrap > :last-child \{ flex: 1 1 260px; min-width: 0; \}/);
  // la dernière règle sur le titre l'emporte sur « flex: none » (thème terminal) : le titre peut rétrécir et se replier
  const last = [...css.matchAll(/\.panel > \.head h2 \{([^}]*)\}/g)].at(-1)[1];
  assert.match(last, /flex: 0 1 auto/); assert.match(last, /min-width: 0/);
});

test("impact des catalyseurs : aucune variation affichée avant la fin du délai", () => {
  const ck = rd("public/cockpit.js"), H = 3600e3, DAY = 24 * H;
  const src = ck.slice(ck.indexOf("function closeBefore"), ck.indexOf("const catalysts ="));
  const impact = new Function("H", "DAY", src + "; return impact;")(H, DAY);
  const at = Date.UTC(2026, 11, 22, 21), d0 = Date.UTC(2026, 11, 22);
  const c = { step: DAY, asof: at, pts: [100, 110, 121, 130].map((v, i) => [d0 - (3 - i) * DAY, v, v, v, v]) };
  assert.equal(impact(c, at - 5 * 60e3).r24, null);              // événement de moins d'une heure : « à venir »
  assert.equal(impact(c, at - 5 * 60e3).base, 121);              // dernière clôture terminée, pas le cours du jour
  assert.ok(Math.abs(impact(c, d0 - DAY + H).r24 - 0.1) < 1e-12);  // délai écoulé : 110 → 121
  assert.match(ck, /asof: at, pts: s2\.map\(\(v, i\) => \[Math\.floor\(at \/ DAY\) \* DAY/);
});

test("la synthèse du calendrier distingue indisponibilité, collecte ancienne et absence réelle d'événement majeur", () => {
  const ctx = vm.createContext({});
  vm.runInContext(rd("public/brief.js") + "\nglobalThis.text = Brief.TEXT;", ctx);
  const event = (s) => ctx.text.cal(s)[0];
  const now = Date.now(), c = { at: now, events: [] };
  assert.match(event({}), /indisponible/);
  assert.match(event({ x: { calendar: { ...c, at: now - 7 * 3600e3 } } }), /ancien/);
  assert.match(event({ x: { calendar: c }, errors: { "x.calendar": "timeout" } }), /indisponible/);
  assert.match(event({ x: { calendar: c } }), /Aucune publication majeure restante/);
  assert.match(event({ x: { calendar: { at: now, events: [{ title: "Test", cur: "USD", t: now + 60e3, impact: "High" }] } } }), /Test \(USD\)/);
});
