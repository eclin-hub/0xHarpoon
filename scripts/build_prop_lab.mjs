import { runEurBasis } from "../lib/paper/prop_eur_basis.mjs";
// Rebuild the static, synthetic-only Prop Firms research report.
import { writeFile } from "node:fs/promises";
import { PROP_PROFILES, PROFILE_CHECKED } from "../lib/paper/prop_firm_profiles.mjs";
import { runPropLab } from "../lib/paper/prop_lab.mjs";
const scenarios=[
  ["Marché neutre",{}],
  ["Dérive positive",{drift:.001}],
  ["Volatilité élevée",{volatility:.025}],
  ["Coûts triplés",{commissionBps:12}],
  ["Plancher de perte fixe",{evaluation:{floor:"fixed"}}],
  ["Perte journalière à 2 %",{evaluation:{dailyLoss:.02}}],
  ["Régularité : meilleur jour à 40 %",{evaluation:{consistency:.4}}],
  ["Plancher suiveur bloqué au capital de départ",{evaluation:{trailingCap:0}}],
  ["Minimum de cinq jours gagnants clôturés",{evaluation:{minWinningDays:5}}],
  ["Frais triplés + perte journalière + régularité",{commissionBps:12,evaluation:{dailyLoss:.02,consistency:.4}}],

];
const policyModes=["unknown","prohibits","hypothetical-permits"];
const regimes=scenarios.map(([label,opts])=>({label,results:Object.fromEntries(policyModes.map(policy=>[policy,
  runPropLab({paths:5000,seed:203,funded:true,policy,...opts})]))}));
const output=new URL("../public/prop-lab-results.json",import.meta.url);
const namedProfiles=PROP_PROFILES.map(p=>({ ...p, replays:(p.cap==null?[5]:[2,5,8]).map(size=>({ size,
  result:runPropLab({paths:5000,seed:203,initial:p.initial,days:p.days,fee:0,funded:false,policy:"unknown",evaluation:p.evaluation,
    namedProfile:{id:p.id,requestedEquivalentUnits:size,maxOpenEquivalentUnits:p.cap,dailySessionLockFraction:p.lock??null}}) })) }));
await writeFile(output,JSON.stringify({regimes,namedProfiles,propFirmX:{currency:"EUR",entryFee:70,euBasis:runEurBasis()},checkedAt:PROFILE_CHECKED},null,2)+"\n","utf8");
console.log("Prop lab: "+regimes.length+" regimes, fixed seed, 5,000 trajectories per profile.");
