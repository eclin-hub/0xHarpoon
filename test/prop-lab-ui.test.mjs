import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("prop lab toggles simulated policies, clamps named exposure and filters DOI links", async()=>{
  const make=tag=>({tag,children:[],textContent:"",value:"",append(...els){
    if(tag==="select"&&!this.children.length&&els.length)this.value=els[0].value;
    this.children.push(...els);
  },replaceChildren(...els){this.children=els;this.textContent="";}});
  const map=new Map();
  const document={createElement:make,getElementById(id){if(!map.has(id))map.set(id,make("fixture"));return map.get(id);}};
  const report=JSON.parse(await readFile(new URL("../public/prop-lab-results.json",import.meta.url),"utf8"));
  const js=await readFile(new URL("../public/prop-lab-view.js",import.meta.url),"utf8");
  const fetch=async url=>({ok:true,json:async()=>url.includes("prop-lab-results")?report:{ssrn:{propRecords:[
    {id:"ssrn:10.2139/ssrn.12345",title:"A unique visible prop ledger specimen"},
    {id:"bogus",title:"BAD_UNVERIFIED_LINK",url:"javascript:alert(1)"}
  ]}}});
  vm.runInNewContext(js,{document,fetch,Intl});
  await new Promise(resolve=>setImmediate(resolve));
  const results=document.getElementById("results"), sample=document.getElementById("sample"), papers=document.getElementById("papers");
  assert.equal(results.children.length,6);
  const policy=sample.children.find(c=>c.id==="prop-policy");
  assert.equal(policy.value,"hypothetical-permits");
  assert.doesNotMatch(JSON.stringify(results),/non simulé/i);
  assert.match(JSON.stringify(results),/sans chevauchement/);
  assert.match(JSON.stringify(results),/Versement moyen/);
  assert.match(JSON.stringify(results),/prop-gain/);
  assert.match(JSON.stringify(results),/prop-loss/);
  assert.match(JSON.stringify(results),/Amplitude/);
  policy.value="unknown";policy.onchange();
  assert.equal(results.children.length,5);
  assert.match(JSON.stringify(results),/non simulé/i);
  const firm=sample.children.find(c=>c.id==="prop-firm");
  const size=sample.children.find(c=>c.id==="prop-size");
  firm.value="topstep"; firm.onchange(); size.value="8";size.onchange();
  assert.match(JSON.stringify(sample),/Demande 8, simulation 5/);
  assert.match(JSON.stringify(results),/Non simulées sur ce profil nommé/);
  assert.doesNotMatch(JSON.stringify(results),/Gain simulé|Perte simulée/);
  assert.equal(report.namedProfiles.length,6);

  assert.doesNotMatch(JSON.stringify(papers),/BAD_UNVERIFIED_LINK|javascript:/);
  const input=document.getElementById("papers-filter");
  input.value="unique visible";input.oninput();
  assert.equal(papers.children.length,1);
  assert.equal(papers.children[0].children[0].href,"https://doi.org/10.2139/ssrn.12345");
});
