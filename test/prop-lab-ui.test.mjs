import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("prop lab entrypoint defaults to blocked hedges, toggles simulations and filters safe DOI links", async()=>{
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
  assert.equal(results.children.length,5);
  assert.match(JSON.stringify(results),/Non simulé/);
  const policy=sample.children.find(c=>c.id==="prop-policy");
  assert.equal(policy.value,"unknown");
  policy.value="hypothetical-permits";policy.onchange();
  assert.doesNotMatch(JSON.stringify(results),/Non simulé/);
  assert.match(JSON.stringify(results),/sans chevauchement/);
  assert.match(JSON.stringify(results),/Versement moyen/);
  assert.doesNotMatch(JSON.stringify(papers),/BAD_UNVERIFIED_LINK|javascript:/);
  const input=document.getElementById("papers-filter");
  input.value="unique visible";input.oninput();
  assert.equal(papers.children.length,1);
  assert.equal(papers.children[0].children[0].href,"https://doi.org/10.2139/ssrn.12345");
});
