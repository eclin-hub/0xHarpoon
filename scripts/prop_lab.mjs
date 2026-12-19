import { runPropLab } from "../lib/paper/prop_lab.mjs";
const args = {};
try {
  for (const arg of process.argv.slice(2)) {
    if (arg === "--funded") { args.funded = true; continue; }
    const m = /^--(paths|days|seed|fee|commissionBps|initial|volatility|drift|policy)=(.+)$/.exec(arg);
    if (!m) throw new RangeError("Supported flags: --paths= --days= --seed= --fee= --commissionBps= --initial= --volatility= --drift= --policy= --funded");
    args[m[1]] = m[1] === "policy" ? m[2] : Number(m[2]);
  }
  console.log(JSON.stringify(runPropLab(args), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
