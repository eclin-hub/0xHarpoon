// Deterministic reference policy; not an LLM and not a live adapter.
import { replay, validateTape } from "./agentic-engine.js";
export const SOURCES=["prices","macro","x_sentiment","wallet_net","house_algos"];
export const FUSION=Object.freeze({minCoverage:.6,maxDisagreement:.55,noTradeBand:.18,maxTargetStep:.25,maxTarget:1});
const ms=x=>typeof x==="string"&&x.endsWith("Z")?Date.parse(x):NaN;
const validHash=h=>typeof h==="string"&&/^[a-f0-9]{64}$/i.test(h);
const cap=x=>Math.max(-1,Math.min(1,x));
function score(r){
 if(r.source==="wallet_net") {
  const {spotDelta,perpDelta,scale}=r;
  return [spotDelta,perpDelta,scale].every(Number.isFinite)&&scale>0?cap((spotDelta+perpDelta)/scale):null;
 }
 return Number.isFinite(r.score)&&Math.abs(r.score)<=1?r.score:null;
}
function feature(r,t) {
 if(!r||!SOURCES.includes(r.source)||typeof r.id!=="string"||!validHash(r.sha256))return null;
 const issued=ms(r.publishedAt),observed=ms(r.observedAt),available=ms(r.availableAt),expires=ms(r.expiresAt),v=score(r);
 if(![issued,observed,available,expires].every(Number.isFinite)||issued>observed||observed>available||available>t||t>=expires||v===null)return null;
 return {...r,score:v};
}
export function portfolioPolicy(snapshots,schedule,{omit=null,cfg=FUSION,availabilityCutoffs=null}={}){
 cfg={...FUSION,...cfg};
 if(!Array.isArray(snapshots)||snapshots.length>10000||!Array.isArray(schedule)||schedule.length>20000||!schedule.every((t,i)=>Number.isFinite(ms(t))&&(!i||ms(schedule[i-1])<ms(t)))||typeof cfg.minCoverage!=="number"||cfg.minCoverage<=0||cfg.minCoverage>1||cfg.maxDisagreement<0||cfg.maxDisagreement>1||cfg.noTradeBand<0||cfg.noTradeBand>1||cfg.maxTargetStep<=0||cfg.maxTargetStep>1||cfg.maxTarget<=0||cfg.maxTarget>1)throw Error("Invalid fusion configuration");
 let target=0;
 return schedule.map((at,i)=>{
  const t=ms(at),availableCutoff=availabilityCutoffs?.[i]??t,used=[],missing=[],conflicts=[];
  for(const s of SOURCES){
   if(s===omit){missing.push(s+" (ablated)");continue;}
   const records=snapshots.filter(r=>r?.source===s&&Number.isFinite(ms(r.availableAt))&&ms(r.availableAt)<=Math.min(t,availableCutoff)).sort((a,b)=>ms(b.availableAt)-ms(a.availableAt));
   const newest=records[0]; // never resurrect an older reading after a malformed, expired or contradictory update
   if(!newest){missing.push(s);continue;}
   const simultaneous=records.filter(r=>ms(r.availableAt)===ms(newest.availableAt));
   const rows=simultaneous.map(r=>feature(r,t));
   if(rows.some(r=>!r)||new Set(rows.map(r=>r.score)).size!==1){missing.push(s);if(simultaneous.length>1)conflicts.push(s);continue;}
   used.push(rows.slice().sort((a,b)=>a.id.localeCompare(b.id))[0]);
  }
  const coverage=used.length/SOURCES.length,sum=used.reduce((s,r)=>s+r.score,0),abs=used.reduce((s,r)=>s+Math.abs(r.score),0);
  const mean=used.length?sum/used.length:null,disagreement=abs?1-Math.abs(sum)/abs:0;
  let action="hold",reason="No-trade band",next=target;
  if(coverage<cfg.minCoverage)reason="Insufficient fresh source coverage";
  else if(disagreement>cfg.maxDisagreement)reason="Source disagreement";
  else if(Math.abs(mean)>=cfg.noTradeBand){
   const desired=cap(mean)*cfg.maxTarget;
   next=Math.max(target-cfg.maxTargetStep,Math.min(target+cfg.maxTargetStep,desired));
   if(Math.abs(next-target)>=cfg.noTradeBand){action="target";reason="Consensus after target-step cap";}
   else {next=target;reason="Target change inside no-trade band";}
  }
  const before=target;target=next;
  return {at,action,reason,priorTarget:before,target,coverage,disagreement,score:mean,used,missing,conflicts};
 });
}
export function fusionExperiment(tape,snapshots,{cfg=FUSION,options={},policyHash}={}){
 if(!validHash(policyHash))throw Error("Missing declared reference policy hash");
 const x=validateTape(tape);
 if(!x.decisionSchedule)throw Error("Fusion requires a predeclared schedule");
 const variants=[null,...SOURCES].map(omit=>{
  const availabilityCutoffs=x.decisionSchedule.map(at=>x.bars.findLast(b=>b.seen<=ms(at))?.seen??-Infinity);
  const steps=portfolioPolicy(snapshots,x.decisionSchedule,{omit,cfg,availabilityCutoffs});
  const decisions=steps.flatMap((s,i)=>{
   if(s.action!=="target")return [];
   const bar=x.bars.findLast(b=>b.seen<=ms(s.at));
   if(!bar)return [];
   // External source actually available by observedAt of completed tape bar makes replay eligibility explicit.
   if(s.used.some(e=>ms(e.availableAt)>bar.seen))return [];
   return [{id:(omit??"all")+"-"+i,decisionAt:s.at,observedAt:bar.observedAt,sourcePublishedAt:s.used.map(e=>e.publishedAt).sort().at(-1),
     evidence:s.used.map(e=>({id:e.id,publishedAt:e.publishedAt,observedAt:e.availableAt,sha256:e.sha256})),model:{id:"deterministic-fusion",version:"v1",promptSha256:policyHash},target:s.target,confidence:s.coverage*(1-s.disagreement),rationale:s.reason}];
  });
  const result=replay(tape,decisions,options);
  return {omitted:omit,steps,result,actions:decisions.length};
 });
 return {variants,note:"Synthetic snapshots; deterministic reference policy, no live market adapters. Ablations keep weights fixed and missing-source coverage falls. Target-step cap is not guaranteed executable turnover. PM rejected by linear replay."};
}
