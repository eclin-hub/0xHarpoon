// Une question à un modèle par la commande claude, isolée : sans outil, sans mémoire, dossier vide, identifiants d'environnement retirés.
import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
let cwd; const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE)/i.test(k)));
export async function askModel({ model, system, schema, text, thinking, timeout = 240000 }) {
  cwd ??= await mkdtemp(path.join(tmpdir(), "harpoon-ask-")); const t0 = Date.now();
  return new Promise((ok, ko) => { const p = execFile("claude", ["-p", "--safe-mode", "--model", model, "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--system-prompt", system, "--json-schema", schema, "--output-format", "json"], { cwd, env: thinking === undefined ? env : { ...env, MAX_THINKING_TOKENS: String(thinking) }, timeout, maxBuffer: 1 << 24 }, (e, o) => { try { const r = o ? JSON.parse(o) : null; if (e || !r?.structured_output) throw new Error(r?.result || e?.message || "sans réponse"); const U = Object.values(r.modelUsage), s = (f) => U.reduce((a, u) => a + f(u), 0); ok({ out: r.structured_output, served: Object.keys(r.modelUsage), tokens: s((u) => u.inputTokens + u.cacheCreationInputTokens + u.cacheReadInputTokens + u.outputTokens), output: s((u) => u.outputTokens), ms: Date.now() - t0 }); } catch (z) { ko(z); } }); p.stdin.end(text); });
}
