"use strict";
/* Flux live Hyperliquid côté navigateur (Cockpit · bouton « Flux live », désactivé par défaut).
   Abonnement public au canal « candle » 1 h de wss://api.hyperliquid.xyz/ws pour l'actif affiché : chaque transaction met à
   jour la bougie en cours (o, h, l, c), donc le dernier prix. Aucune clé, aucune donnée envoyée hormis l'abonnement.
   Robustesse : ping toutes les 30 s (le serveur coupe une connexion muette après 60 s), chien de garde (aucun message depuis
   staleMs → reconnexion), reconnexion bornée à maxRetries tentatives à délai exponentiel (1 s, 2 s, 4 s… plafonné), compteur
   remis à zéro dès qu'une bougie arrive ; au-delà : statut « failed » et la page garde ses données statiques.
   Testé sans navigateur (test/paper/live_feed.test.mjs) : WebSocket et minuteries injectables. */
const LiveFeed = (() => {
  const H = 3600e3;
  // fusionne une bougie du flux dans une série [t, c, h, l, o] (bougies 1 h) ; garde la fenêtre (keepMs) ; renvoie une copie
  function mergeCandle(pts, k, keepMs = Infinity) {
    const t = Number(k?.t), c = Number(k?.c), hi = Number(k?.h), lo = Number(k?.l), o = Number(k?.o);
    if (!(t > 0) || !(c > 0)) return pts;
    const out = pts.slice(), last = out.at(-1), row = [t, c, hi > 0 ? hi : c, lo > 0 ? lo : c, o > 0 ? o : c];
    if (last && last[0] === t) out[out.length - 1] = row;
    else if (!last || t > last[0]) out.push(row);
    else return pts;                                           // bougie plus ancienne que la dernière connue : ignorée
    const from = t - keepMs;
    while (out.length > 2 && out[0][0] < from) out.shift();
    return out;
  }
  const sub = (coin, method = "subscribe") => JSON.stringify({ method, subscription: { type: "candle", coin, interval: "1h" } });

  function create(opts = {}) {
    const o = { url: "wss://api.hyperliquid.xyz/ws", maxRetries: 5, baseDelay: 1000, maxDelay: 15000, pingMs: 30000, staleMs: 75000,
      WS: typeof WebSocket !== "undefined" ? WebSocket : null, setTimeout: (f, d) => setTimeout(f, d), clearTimeout: (x) => clearTimeout(x),
      setInterval: (f, d) => setInterval(f, d), clearInterval: (x) => clearInterval(x), now: () => Date.now(),
      onCandle: () => {}, onStatus: () => {}, ...opts };
    const st = { coin: o.coin, status: "idle", retries: 0, lastMsg: 0, ws: null, wanted: false, timer: null, ping: null, dog: null };
    const status = (s, extra = {}) => { st.status = s; o.onStatus({ status: s, retries: st.retries, coin: st.coin, ...extra }); };
    const clearTimers = () => { if (st.timer) o.clearTimeout(st.timer); if (st.ping) o.clearInterval(st.ping); if (st.dog) o.clearInterval(st.dog); st.timer = st.ping = st.dog = null; };
    function drop() {
      clearTimers();
      const ws = st.ws; st.ws = null;
      if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch {} }
    }
    function retry(reason) {
      drop();
      if (!st.wanted) return;
      if (st.retries >= o.maxRetries) { st.wanted = false; status("failed", { reason }); return; }
      st.retries++;
      const delay = Math.min(o.maxDelay, o.baseDelay * 2 ** (st.retries - 1));
      status("reconnecting", { delay, reason });
      st.timer = o.setTimeout(connect, delay);
    }
    function connect() {
      st.timer = null;
      if (!st.wanted) return;
      if (!o.WS) { st.wanted = false; status("failed", { reason: "WebSocket indisponible" }); return; }
      let ws;
      try { ws = new o.WS(o.url); } catch (e) { return retry(String(e?.message || e)); }
      st.ws = ws; status("connecting");
      ws.onopen = () => {
        st.lastMsg = o.now(); ws.send(sub(st.coin)); status("live");
        st.ping = o.setInterval(() => { try { ws.send(JSON.stringify({ method: "ping" })); } catch {} }, o.pingMs);
        st.dog = o.setInterval(() => { if (o.now() - st.lastMsg > o.staleMs) retry("aucun message depuis " + Math.round(o.staleMs / 1000) + " s"); }, Math.min(o.staleMs, 15000));
      };
      ws.onmessage = (ev) => {
        st.lastMsg = o.now();
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m?.channel === "candle" && m.data && m.data.s === st.coin) { st.retries = 0; o.onCandle(m.data); }
        else if (m?.channel === "error") retry(String(m.data).slice(0, 80));
      };
      ws.onerror = () => {};                                   // suivi d'un close : la reconnexion se décide là
      ws.onclose = () => retry("connexion fermée");
    }
    return {
      start() { if (st.wanted) return; st.wanted = true; st.retries = 0; connect(); },
      stop() { st.wanted = false; drop(); status("idle"); },
      setCoin(coin) {
        if (coin === st.coin) return;
        const prev = st.coin; st.coin = coin;
        if (st.ws && st.status === "live") { try { st.ws.send(sub(prev, "unsubscribe")); st.ws.send(sub(coin)); } catch { retry("changement d'actif"); } }
      },
      get state() { return { status: st.status, retries: st.retries, coin: st.coin, wanted: st.wanted }; },
    };
  }
  return { create, mergeCandle, H };
})();
if (typeof module !== "undefined") module.exports = LiveFeed;
