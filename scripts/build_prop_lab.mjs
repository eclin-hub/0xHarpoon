// Rebuild the static, synthetic-only Prop Firms research report.
import { writeFile } from "node:fs/promises";
import { runPropLab } from "../lib/paper/prop_lab.mjs";
const scenarios=[
  ["Marché neutre",{}],
  ["Dérive positive",{drift:.001}],
  ["Volatilité élevée",{volatility:.025}],
  ["Coûts triplés",{commissionBps:12}],
];
const policyModes=["unknown","prohibits","hypothetical-permits"];
const regimes=scenarios.map(([label,opts])=>({label,results:Object.fromEntries(policyModes.map(policy=>[policy,
  runPropLab({paths:5000,seed:203,funded:true,policy,...opts})]))}));
const output=new URL("../public/prop-lab-results.json",import.meta.url);
await writeFile(output,JSON.stringify({regimes},null,2)+"\n","utf8");
console.log("Prop lab: "+regimes.length+" regimes, fixed seed, 5,000 trajectories per profile.");
