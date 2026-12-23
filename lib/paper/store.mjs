// Persistance de l'agent : data/paper/ en local, dossier paper/ de la branche state en ligne.
// JSON écrit de façon atomique (fichier temporaire puis renommage) ; journaux en JSONL (une ligne par entrée).
import { readFile, writeFile, appendFile, rename, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { CONFIG } from "./config.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DEFAULT_DATA_DIR = path.join(ROOT, "data");

export const FILES = Object.freeze({
  portfolio: "portfolio_state.json",
  whaleScores: "whale_scores.json",
  border: "border_proposals.json",
  trades: "trades_history.jsonl",
  votes: "model_votes.jsonl",
  equity: "equity_curve.jsonl",
  candidates: "candidates.json",
  history: "market_history.json",
  shadow: "shadow_book.json",
  metrics: "metrics.json",
  pmMarkets: "pm_markets.json",   // intitulé, échéance et lien des marchés Polymarket, par conditionId
  xAlpha: "x_alpha.json",         // page X Alpha : flux ε par ticker, bibliothèque de Blueprints ∞
  xCache: "x_cache.json",         // posts X des dernières 24 h (vélocité), posts déjà traduits — non publié
  leagues: "leagues.json",        // compétition à 3 divisions (league_engine.mjs)
  leagueMarket: "league_market.json",   // prix horaires réels des 8 tickers suivis par les ligues — non publié
  llmRanking: "llm_ranking.json",       // classement dynamique des modèles LLM, poids de vote, santé, rotation (llm_ranking.mjs)
  regimeCache: "regime_cache.json",     // calendrier économique (60 min) et synthèse LLM du régime (4 h) — non publié
  ledger: "strategy_ledger.json",       // carnet permanent des stratégies testées, jamais purgé (league_engine.updateLedger)
  pmCatalog: "pm_catalog.json",       // marchés Polymarket actifs relayés par le runner (blocage ANJ en France), publié
  pmHistory: "pm_history.json",        // cote horaire des issues Polymarket des ligues, 14 jours (pm_history.mjs) — non publié
  openrouterModels: "openrouter_models.json",   // modèles gratuits d'OpenRouter découverts dans le catalogue (6 h) — non publié
  ecology: "ecology_state.json",               // Project Dionysos : OI / profondeur / funding horaires par actif, journal Red-Team — non publié
  crossVenue: "cross_venue_signals.json",       // Project Chimera : inefficiences Polymarket ↔ Hyperliquid, régime spectral, poids bayésiens — publié
  zephyr: "zephyr.json",                        // Project Zephyr : marchés météo, prévisions d'ensemble, signaux, ligue météo — publié
  zephyrState: "zephyr_state.json",             // Project Zephyr : carnets 10 000 $ / 1 000 $, normales, calibration des stations — non publié
  // Match paper privé : deux groupes sans effet sur la ligue officielle. Version 2 (23/12/2026, ingestion causale) dans des
  // fichiers neufs ; ceux de la version 1 (d2_challengers_state.json, d2_challengers.json) restent figés, jamais réécrits.
  d2Arena: "d2_challengers_v2_state.json",
  d2ArenaPublic: "d2_challengers_v2.json", // Résumé public, sans carnets ni données privées
  cohortJournal: "cohort_journal_v2.jsonl", // journal de la cohorte séparée, ajout seul, règlements avec preuve (cohort_ledger.mjs) — non publié
  cohortScores: "cohort_scores.json",   // bilan de la cohorte séparée, coûts simples et doublés — non publié
  shadowOpt: "shadow_opt.json",                 // Shadow-Opt : paires jumeau / challenger optimisé des stratégies D2 / D3 (shadow_opt.mjs) — publié
  microTape: "perp_micro_tape.json",            // journal horaire OI / funding / impact du top 60 des perps crypto, 60 jours (perp_micro_tape.mjs) — privé
  capacity: "capacity.json",                    // frontière de capacité : perps crypto hors top 5 éligibles pour un ticket de 1 000 € (capacity_scan.mjs) — publié
  pmBookTape: "pm_book_tape.json",              // carnets publics Polymarket YES / NO, coût de 10 / 25 / 50 $, 14 jours (pm_book_tape.mjs) — publié
  sonar: "sonar.json",                          // SONAR v2 : échelles de barrières Polymarket, enveloppe de Kou-Wang, pente β̂ (sonar_scan.mjs) — publié
});

// fichiers publiés sur le site et servis par le serveur local (jamais whale_scores.json ni market_history.json, internes)
export const PUBLIC_PAPER_FILES = Object.freeze(["portfolio_state.json", "metrics.json", "candidates.json", "shadow_book.json", "border_proposals.json", "pm_markets.json", "x_alpha.json", "leagues.json", "llm_ranking.json", "strategy_ledger.json", "d2_challengers.json", "d2_challengers_v2.json", "pm_catalog.json", "cross_venue_signals.json", "zephyr.json", "shadow_opt.json", "sonar.json", "capacity.json", "pm_book_tape.json",
  "equity_curve.jsonl", "trades_history.jsonl", "model_votes.jsonl"]);

export const utcNow = () => new Date().toISOString();

export function initialPortfolio(now = utcNow()) {
  const c = CONFIG.startCapital;
  return {
    version: 1, createdAt: now, updatedAt: now, lastTick: null, ticks: 0,
    startCapital: c, cash: c, equity: c, peakEquity: c,
    mode: "normal",                // normal | halveR | reduceOnly | killed
    positions: [],
  };
}

export class Store {
  constructor(dataDir = DEFAULT_DATA_DIR) { this.dataDir = dataDir; this.dir = path.join(dataDir, "paper"); }
  file(name) { return path.join(this.dir, name); }

  async readJson(name, fallback = null) {
    try { return JSON.parse(await readFile(this.file(name), "utf8")); }
    catch (e) { if (e.code === "ENOENT") return fallback; throw new Error(`${name} illisible : ${e.message}`); }
  }
  // compact : sans indentation (journaux volumineux comme perp_micro_tape, où l'indentation doublerait la taille)
  async writeJson(name, value, { compact = false } = {}) {
    await mkdir(this.dir, { recursive: true });
    const tmp = this.file(name) + ".tmp";
    await writeFile(tmp, compact ? JSON.stringify(value) : JSON.stringify(value, null, 1));
    await rename(tmp, this.file(name));
  }
  async appendJsonl(name, entries) {
    const list = Array.isArray(entries) ? entries : [entries];
    if (!list.length) return;
    await mkdir(this.dir, { recursive: true });
    await appendFile(this.file(name), list.map((e) => JSON.stringify(e)).join("\n") + "\n");
  }
  async readJsonl(name) {
    let raw;
    try { raw = await readFile(this.file(name), "utf8"); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
    const out = [];
    raw.split("\n").forEach((line, i) => {
      if (!line.trim()) return;
      try { out.push(JSON.parse(line)); } catch { throw new Error(`${name} ligne ${i + 1} invalide`); }
    });
    return out;
  }

  async loadPortfolio() { return (await this.readJson(FILES.portfolio)) ?? initialPortfolio(); }
  async savePortfolio(p) { await this.writeJson(FILES.portfolio, { ...p, updatedAt: utcNow() }); }
}
