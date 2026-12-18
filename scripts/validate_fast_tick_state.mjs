import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { CONFIG } from "../lib/paper/config.mjs";
import { FILES } from "../lib/paper/store.mjs";

export async function validateFastTickState(dir, { mainBook = CONFIG.mainBook.enabled } = {}) {
  async function check(name, isValid) {
    try {
      const value = JSON.parse(await readFile(resolve(dir, name), "utf8"));
      if (!isValid(value)) throw new Error("invalid structure");
    } catch (error) {
      throw new Error("État du tick incomplet ou invalide : " + name, { cause: error });
    }
  }

  await check(FILES.leagues, (value) => Array.isArray(value?.entries));
  await check(FILES.leagueMarket, (value) =>
    value?.series != null && typeof value.series === "object" && !Array.isArray(value.series));
  if (mainBook) await check(FILES.portfolio, (value) => Array.isArray(value?.positions));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await validateFastTickState(process.argv[2] ?? "data/paper");
    console.log("État du tick vérifié.");
  } catch (error) {
    console.error("::error::" + error.message + " ; arrêt avant toute écriture.");
    process.exitCode = 1;
  }
}
