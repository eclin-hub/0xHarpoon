// No network, no orders, no state writes. JSON report on stdout.
import { readFile } from "node:fs/promises";
import { replay } from "../public/agentic-engine.js";
const input=JSON.parse(await readFile(process.argv[2]??new URL("../public/agentic-demo.json",import.meta.url),"utf8"));
const result=replay(input.tape,input.decisions,{feeBps:input.feeBps??7,maxAgeMs:(input.maxAgeHours??48)*3600000});
console.log(JSON.stringify({label:input.label,provenanceNotes:input.provenanceNotes,result},null,2));
