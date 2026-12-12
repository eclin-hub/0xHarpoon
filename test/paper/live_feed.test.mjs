// public/live_feed.js : flux WebSocket Hyperliquid du Cockpit (mission 3), testé sans réseau (WebSocket et minuteries simulés).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const rd = (f) => readFileSync(new URL("../../" + f, import.meta.url), "utf8");
// chargé comme dans le navigateur (script classique), dans un contexte vm ; J ramène les tableaux du contexte vm dans ce contexte-ci
const ctx = vm.createContext({}); vm.runInContext(rd("public/live_feed.js") + "\nglobalThis.L = LiveFeed;", ctx);
const LiveFeed = ctx.L, J = (x) => JSON.parse(JSON.stringify(x));
const H = 3600e3;

// horloge et minuteries manuelles
function clock() {
  let now = 0, id = 0; const timers = new Map();
  return {
    now: () => now,
    setTimeout: (f, d) => { timers.set(++id, { f, at: now + d }); return id; }, clearTimeout: (x) => timers.delete(x),
    setInterval: (f, d) => { timers.set(++id, { f, at: now + d, every: d }); return id; }, clearInterval: (x) => timers.delete(x),
    advance(ms) { const end = now + ms;
      for (;;) { const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break;
        const [k, t] = due; now = t.at; if (t.every) t.at += t.every; else timers.delete(k); t.f(); }
      now = end; },
    pending: () => timers.size,
  };
}
// WebSocket simulé : chaque instance est gardée ; le test déclenche open / message / close
function fakeWS() {
  const all = [];
  class WS { constructor(url) { this.url = url; this.sent = []; this.closed = false; all.push(this); }
    send(m) { if (this.closed) throw new Error("fermé"); this.sent.push(JSON.parse(m)); } close() { this.closed = true; }
    open() { this.onopen?.(); } msg(o) { this.onmessage?.({ data: JSON.stringify(o) }); } drop() { this.closed = true; this.onclose?.(); } }
  return { WS, all };
}
const candle = (s, t, c, extra = {}) => ({ channel: "candle", data: { s, i: "1h", t, T: t + H - 1, o: c, h: c, l: c, c, v: 1, n: 1, ...extra } });

test("fusion d'une bougie : mise à jour de la bougie en cours, nouvelle heure ajoutée, fenêtre conservée, bougie ancienne ou invalide ignorée", () => {
  const pts = [[0, 10, 11, 9, 10], [H, 11, 12, 10, 10.5]];
  assert.deepEqual(J(LiveFeed.mergeCandle(pts, { t: H, o: 10.5, h: 13, l: 10, c: 12.5 }).at(-1)), [H, 12.5, 13, 10, 10.5]);
  assert.equal(LiveFeed.mergeCandle(pts, { t: H, c: 12 }).length, 2);
  const nx = LiveFeed.mergeCandle(pts, { t: 2 * H, o: "12", h: "12.4", l: "11.9", c: "12.2" });
  assert.deepEqual(J(nx.at(-1)), [2 * H, 12.2, 12.4, 11.9, 12]); assert.equal(pts.length, 2);             // copie, l'original intact
  assert.deepEqual(J(LiveFeed.mergeCandle(nx, { t: 3 * H, c: 1 }, 1.5 * H).map((p) => p[0])), [2 * H, 3 * H]);   // fenêtre glissante
  assert.equal(LiveFeed.mergeCandle(pts, { t: -H, c: 1 }), pts); assert.equal(LiveFeed.mergeCandle(pts, { t: 0, c: 1 }), pts);
  assert.equal(LiveFeed.mergeCandle(pts, { t: 5 * H, c: "x" }), pts);
  assert.deepEqual(J(LiveFeed.mergeCandle([], { t: H, c: 5 })), [[H, 5, 5, 5, 5]]);
});

test("connexion : abonnement au canal candle 1 h de l'actif, bougies relayées (autres actifs ignorés), ping, changement d'actif, arrêt propre", () => {
  const ck = clock(), { WS, all } = fakeWS(), got = [], st = [];
  const f = LiveFeed.create({ coin: "BTC", WS, ...ck, onCandle: (k) => got.push(k), onStatus: (s) => st.push(s.status) });
  f.start(); f.start();                                                                                 // idempotent
  assert.equal(all.length, 1); assert.equal(all[0].url, "wss://api.hyperliquid.xyz/ws");
  all[0].open();
  assert.deepEqual(all[0].sent[0], { method: "subscribe", subscription: { type: "candle", coin: "BTC", interval: "1h" } });
  all[0].msg(candle("BTC", 0, 46800)); all[0].msg(candle("ETH", 0, 1400)); all[0].msg({ channel: "pong" });
  all[0].onmessage({ data: "pas du json" });
  assert.deepEqual(got.map((k) => k.c), [46800]);
  ck.advance(30000); assert.deepEqual(all[0].sent.at(-1), { method: "ping" });
  f.setCoin("xyz:GOLD");
  assert.deepEqual(all[0].sent.slice(-2).map((m) => [m.method, m.subscription.coin]), [["unsubscribe", "BTC"], ["subscribe", "xyz:GOLD"]]);
  all[0].msg(candle("xyz:GOLD", 0, 3700)); assert.equal(got.at(-1).s, "xyz:GOLD");
  f.stop();
  assert.equal(all[0].closed, true); assert.equal(ck.pending(), 0); assert.equal(f.state.status, "idle");
  all[0].drop?.call({ onclose: null });                                                                 // un close tardif ne relance rien
  ck.advance(60000); assert.equal(all.length, 1);
  assert.deepEqual(st, ["connecting", "live", "idle"]);
});

test("reconnexion bornée : délais exponentiels 1, 2, 4, 8, 15 s, puis abandon (données statiques) ; compteur remis à zéro par une bougie", () => {
  const ck = clock(), { WS, all } = fakeWS(), st = [];
  const f = LiveFeed.create({ coin: "BTC", WS, ...ck, onStatus: (s) => st.push(s) });
  f.start(); all[0].open(); all[0].msg(candle("BTC", 0, 1));
  all[0].drop();                                                                                        // coupure
  const delays = [];
  for (let k = 1; k <= 5; k++) { delays.push(st.at(-1).delay); assert.equal(st.at(-1).status, "reconnecting"); ck.advance(st.at(-1).delay); all.at(-1).drop(); }
  assert.deepEqual(delays, [1000, 2000, 4000, 8000, 15000]);
  assert.equal(st.at(-1).status, "failed"); assert.equal(f.state.wanted, false); assert.equal(all.length, 6);
  ck.advance(120000); assert.equal(all.length, 6); assert.equal(ck.pending(), 0);                      // plus aucune tentative
  // une bougie reçue après une reconnexion remet le compteur à zéro
  const ck2 = clock(), w2 = fakeWS(), f2 = LiveFeed.create({ coin: "BTC", WS: w2.WS, ...ck2 });
  f2.start(); w2.all[0].drop(); ck2.advance(1000); w2.all[1].drop(); ck2.advance(2000);
  assert.equal(f2.state.retries, 2); w2.all[2].open(); w2.all[2].msg(candle("BTC", 0, 1)); assert.equal(f2.state.retries, 0);
});

test("chien de garde : connexion muette relancée ; erreur serveur relancée ; WebSocket absent → échec immédiat", () => {
  const ck = clock(), { WS, all } = fakeWS(), st = [];
  const f = LiveFeed.create({ coin: "BTC", WS, ...ck, staleMs: 75000, onStatus: (s) => st.push(s.status) });
  f.start(); all[0].open();
  ck.advance(29000); all[0].msg({ channel: "pong" });                                                   // le pong compte comme signe de vie
  ck.advance(70000); assert.equal(all.length, 1);
  // contrôle à 105 s : 76 s sans message > 75 s → coupure, puis reconnexion après 1 s (106 s)
  ck.advance(15000); assert.deepEqual(st.slice(-2), ["reconnecting", "connecting"]); assert.equal(all[0].closed, true);
  assert.equal(all.length, 2); all[1].open(); all[1].msg({ channel: "error", data: "Invalid subscription" });
  assert.equal(st.at(-1), "reconnecting"); f.stop();
  const g = [], f2 = LiveFeed.create({ coin: "BTC", WS: null, ...clock(), onStatus: (s) => g.push(s) });
  f2.start(); assert.equal(g.at(-1).status, "failed"); assert.match(g.at(-1).reason, /WebSocket indisponible/);
  class Boom { constructor() { throw new Error("bloqué"); } }
  const h = [], ck3 = clock(), f3 = LiveFeed.create({ coin: "BTC", WS: Boom, ...ck3, maxRetries: 1, onStatus: (s) => h.push(s.status) });
  f3.start(); ck3.advance(1000); assert.deepEqual(h, ["reconnecting", "failed"]);
});

test("Cockpit : bouton « Flux live » désactivé par défaut et non mémorisé, fermeture en quittant la vue, pause onglet masqué, repli statique", () => {
  const ck = rd("public/cockpit.js"), idx = rd("public/index.html"), snap = rd("scripts/snapshot.mjs");
  assert.match(ck, /const LIVE = \{ on: false,/);                                                      // désactivé par défaut
  assert.doesNotMatch(ck, /ui\.cockpit\.live|setUi\(\{ live/);                                          // jamais mémorisé dans ui
  assert.match(ck, /leave\(\) \{ if \(LIVE\.on \|\| LIVE\.feed\) \{ stopLive\(\); render\(\); \}/);
  assert.match(ck, /visibilitychange/); assert.match(ck, /document\.hidden && LIVE\.on && LIVE\.feed\) stopLive\(true\)/);
  assert.match(ck, /s\.status === "failed"\) \{ LIVE\.on = false;/); assert.match(ck, /données statiques/);
  assert.match(ck, /LiveFeed\.mergeCandle\(c\.pts, k,/); assert.match(ck, /!z\.hover && Date\.now\(\) - LIVE\.redraw > 5000/);
  assert.match(ck, /LIVE\.feed\.setCoin\(asset\(\)\[1\]\)/);
  // chargé après cockpit.js : LiveFeed n’est résolu qu’au clic (garde typeof)
  assert.ok(idx.indexOf("live_feed.js") > idx.indexOf("cockpit.js")); assert.match(ck, /typeof LiveFeed === "undefined"/);
  assert.match(snap, /"alloc\.js", "live_feed\.js"/);
});
