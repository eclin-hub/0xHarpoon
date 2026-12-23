import { createHash } from 'node:crypto';
import { validateBlueprint, inferFamily } from './blueprint.mjs';
import { LEAGUE, COIN, d1Verdict } from './league_engine.mjs';
import { resolveUniverse } from './universe.mjs';
import { entryGate, trendDirAt } from './regime_agent.mjs';
import { isPolymarket, pmComplement } from './risk.mjs';
import { spectralRegime } from './spectral_regime.mjs';
import { cidOfKey } from './quotes.mjs';
import { warmupBars } from './cohort_ledger.mjs';
import { SIM, newBook, stepBook, settleBook, provenWinner, bookMetrics, checkStops } from './blueprint_eval.mjs';

// Version 2 (23/12/2026) : cotes causales, frontières non exécutables, règlement explicite. Un match d'une autre version
// n'est jamais avancé : ses carnets restent tels quels et le nouveau repart à zéro, dans d'autres fichiers (store.FILES).
export const VERSION=2;
// Une barre compte si elle a au plus maxLag de retard sur la barre commune et n'a pas déjà été jouée : une cote garde l'heure
// de son relevé, un peu plus ancienne que celle du cycle.
const SIZE=6;
export const MAX_LAG=45*60e3, RULES=Object.freeze({...SIM,causal:true});
// Ce qui précède cette cohorte et ce qu'elle ne valide pas. Les fichiers cités ne sont ni relus ni réécrits.
export const HISTORY=Object.freeze([
 {scope:'match D2 version 1',file:'d2_challengers.json',status:'non validé, gelé',defects:['cote répétée jouée comme nouvelle','stop après un gap exécuté au niveau du stop','cotes réhorodatées']},
 {scope:'ligues officielles D2 / D3',file:'leagues.json',status:'non validé, règles inchangées',defects:['cote répétée : vieillissement, clôture et réouverture possibles sans nouveau relevé','stop après un gap exécuté au niveau du stop']},
]);
// Demi-spread observé, en unités de prix : perp, prix d'impact Hyperliquid du cycle (majorant pour nos tailles) ; Polymarket,
// dernier écart bid-ask relevé depuis MAX_LAG au plus, le même pour les deux issues. Rien d'observé : clé absente, jamais estimé.
export function halfSpreads(keys,markets,history,now){
 const out={};
 for(const k of keys){
  if(isPolymarket(k)){
   const read=x=>(history?.pm?.[String(x??'').replace(/^PM:/i,'')]?.spr??[]).filter(([t,s])=>t<=now&&now-t<=MAX_LAG&&s>0&&s<1);
   const last=[...read(k),...read(pmComplement(k))].sort((a,b)=>b[0]-a[0])[0];
   if(last)out[k]=last[1]/2;
  }else{
   const [bid,ask]=markets?.[COIN[k]??k]?.impact??[];
   if(bid>0&&ask>=bid)out[k]=(ask-bid)/2;
  }
 }
 return out;
}
// Relevés frais vus par clé depuis l'ouverture de la cohorte ; un trade porte celui de son entrée (obs) sa quantité (qty), son stop et son objectif,
// et les demi-spreads observés à l'entrée et à la sortie (null : non observé ; règlement : pas de sortie au carnet).
const obsAt=(a,T,q)=>Math.min(...[T,q.from].filter(Boolean).map(k=>a.obs?.[k]??0));
function tagObs(a,held,n,spreads){
 for(const t of a.book.trades.slice(n))if(t.obs===undefined){const q=held[t.T];t.obs=q?.obs??0;if(q){t.qty=q.qty;t.stop=q.stop;t.tp=q.tp;}t.spreadIn=q?.spreadIn??null;t.spreadOut=t.proof?0:spreads?.[t.T]??null;}
 for(const [T,q] of Object.entries(a.book.positions)){
  q.obs??=obsAt(a,T,q);
  if(q.spreadIn===undefined)q.spreadIn=spreads?.[T]??null;
 }
}
const heldObs=a=>Object.fromEntries(Object.entries(a.book.positions).map(([T,q])=>[T,{obs:q.obs??0,qty:q.qty,stop:q.stop,tp:q.tp??null,spreadIn:q.spreadIn}]));
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
function fingerprint(bp){
 const {name,thesis,...rules}=bp;
 // Asset ordering matters to execution under portfolio caps.
 return createHash('sha256').update(JSON.stringify(stable(rules))).digest('hex');
}
const valid=e=>typeof e?.id==='string'&&e.id.length>0&&validateBlueprint(e.blueprint).ok;
const source=e=>{
 const raw=typeof e.source==='string'?e.source:e.source?.url??e.url??'';
 try{const u=new URL(raw);return u.protocol==='https:'&&(/(^|\.)ssrn\.com$/i.test(u.hostname)||(u.hostname==='doi.org'&&/^\/10\.2139\/ssrn\.\d+$/i.test(u.pathname)))?'SSRN':'D1 registry';}catch{return 'D1 registry';}
};
const isEligible=e=>{
 if(!valid(e)||e.division!=='D1Q'||e.d2||e.d3||e.rescuedAt||e.lastD3||!e.d1)return false;
 const d=e.d1;
 if(!Number.isFinite(Date.parse(d.at))||!['trades','profitFactor','maxDrawdown','stressSurvivalRate'].every(k=>Number.isFinite(d[k])))return false;
 if(e.blueprint.universe.some(x=>x.startsWith('PM:')||x==='ALL_PM')&&(d.costV??0)<LEAGUE.d1.pmCostV)return false;
 return d1Verdict(d).pass;
};
function pickBs(entries, a,now){
 const ids=new Set(a.map(e=>e.id)), dedup=new Set(a.filter(valid).map(e=>fingerprint(e.blueprint)));
 const incumbentIds=new Set(entries.filter(e=>e.division==='D2'||e.division==='D3').map(e=>e.id));
 for(const e of entries)if(incumbentIds.has(e.id)&&valid(e))dedup.add(fingerprint(e.blueprint));
 const remaining=entries.filter(e=>isEligible(e)&&Date.parse(e.d1.at)<=now&&!incumbentIds.has(e.id));
 const out=[],counts={};
 while(out.length<SIZE&&remaining.length){
  remaining.sort((a,b)=>(source(b)==='SSRN')-(source(a)==='SSRN') ||
   (counts[inferFamily(a.blueprint)]??0)-(counts[inferFamily(b.blueprint)]??0) ||
   b.d1.profitFactor-a.d1.profitFactor || a.id.localeCompare(b.id));
  const e=remaining.shift(),hash=fingerprint(e.blueprint),f=inferFamily(e.blueprint);
  if(ids.has(e.id)||dedup.has(hash))continue;
  ids.add(e.id);dedup.add(hash);counts[f]=(counts[f]??0)+1;out.push(e);
 }
 return out;
}
export function initD2Challengers(league,{now=Date.now()}={}){
 if(!Number.isFinite(now)||now<0)throw RangeError('Invalid cohort start');
 const entries=Array.isArray(league?.entries)?league.entries:[];
 const incumbents=entries.filter(e=>e?.division==='D2'),a=incumbents.filter(valid).sort((a,b)=>a.id.localeCompare(b.id));
 const b=pickBs(entries,a,now);
 const available={a:a.length,b:b.length,ssrn:b.filter(e=>source(e)==='SSRN').length};
 const base={version:VERSION,capital:LEAGUE.d2.capital,available};
 if(incumbents.length!==SIZE||a.length!==SIZE||new Set(a.map(e=>e.id)).size!==SIZE||b.length!==SIZE)
  return {...base,status:'waiting-roster',since:null,lastT:null,accounts:[]};
 const account=(e,arm,i)=>({slot:arm+(i+1),arm,name:e.blueprint.name,originalId:e.id,source:source(e),family:inferFamily(e.blueprint),
  blueprint:structuredClone(e.blueprint),book:newBook(base.capital),fresh:0,waiting:0});
 return {...base,status:'observing',since:now,lastT:null,accounts:[...a.map((e,i)=>account(e,'A',i)),...b.map((e,i)=>account(e,'B',i))]};
}
// Marchés résolus et prouvés, communs à toute la cohorte : fermés pour les douze comptes, qu'ils aient tenu l'issue ou non.
const closedCids=c=>new Set([...Object.keys(c?.resolved??{}),...(c?.accounts??[]).flatMap(a=>Object.keys(a.book.settled??{}))]);
const isClosed=(closed,k)=>closed.has(cidOfKey(k)?.toLowerCase());
const universe=(account,catalog)=>catalog?resolveUniverse(account.blueprint.universe,catalog):account.blueprint.universe;
export function d2ChallengerAssets(cohort,catalog){
 const closed=closedCids(cohort);
 return [...new Set((cohort?.accounts??[]).flatMap(a=>[...universe(a,catalog).filter(k=>!isClosed(closed,k)),...Object.keys(a.book.positions)]))];
}
export function stepD2Challengers(cohort,live,{now=Date.now(),regime=null,catalog=null,traps=null,marks=null,values=marks,resolutions=null,spreads=null}={}){
 if(!cohort||cohort.version!==VERSION||cohort.status!=='observing'||!Number.isFinite(now)||now<cohort.since)return cohort;
 const s=structuredClone(cohort);
 // Règle terminale : une résolution explicite et prouvée passe avant tout prix lu au même cycle. Le marché est fermé, une cote
 // ne s'y négocie plus : ni stop, ni objectif, ni sortie au signal. Réglé à l'heure du cycle, ou de la lecture si elle est postérieure.
 // Registre d'abord : première preuve valide gardée. Une preuve ultérieure qui la contredit ne règle rien.
 const proven={};
 for(const [cid,res] of Object.entries(resolutions??{})){
  const winner=provenWinner(res,cid),id=cid.toLowerCase();
  if(winner===null||(s.resolved?.[id]&&s.resolved[id].winner!==winner))continue;
  proven[id]=res;
  if(s.resolved?.[id])continue;
  (s.resolved??={})[id]={t:Math.max(now,res.evidence.readAt),winner,sha256:res.evidence.sha256};
  (s.proofs??={})[res.evidence.sha256]??=res.evidence;
 }
 for(const a of s.accounts){
  const h=heldObs(a),n=a.book.trades.length;
  if(!settleBook(a.book,Object.fromEntries(Object.keys(a.book.positions).map(k=>[cidOfKey(k),proven[cidOfKey(k)?.toLowerCase()]])),now,values))continue;
  tagObs(a,h,n,spreads);
  for(const x of a.book.trades.slice(n))(s.proofs??={})[x.proof.sha256]??=proven[x.proof.cid.toLowerCase()].evidence;
 }
 // À partir d'ici un marché résolu n'a plus de cote : ni marque, ni barre, ni signal, ni entrée, ni sortie, ni relevé compté.
 const closed=closedCids(s);
 if(marks)marks=Object.fromEntries(Object.entries(marks).filter(([k])=>!isClosed(closed,k)));
 for(const a of s.accounts)if(marks&&now>=(a.book.lastT??s.since)){const h=heldObs(a),n=a.book.trades.length;checkStops(a.book,marks,now,RULES,values);tagObs(a,h,n,spreads);}
 const entries=Object.entries(live?.series??{}).filter(([k,v])=>!isClosed(closed,k)&&Array.isArray(v?.t)&&Array.isArray(v?.c)&&v.t.length===v.c.length);
 const t=Math.max(0,...entries.map(([,v])=>v.t.at(-1)).filter(x=>Number.isFinite(x)&&x<=now));
 if(t<=s.since||t<=(s.lastT??0))return s; // no historical fills or duplicate market frames
 const market=Object.fromEntries(entries.filter(([,v])=>v.t.every((x,i)=>Number.isFinite(x)&&(!i||v.t[i-1]<x))&&v.t.at(-1)<=t));
 let absorption=null;
 if(s.accounts.some(a=>a.blueprint.blocks.some(b=>b.type==='spectral_gate'))){
  try{const v=spectralRegime(market).absorption;if(Number.isFinite(v))absorption=v;}catch{}
 }
 for(const a of s.accounts){
  const h0=heldObs(a),n0=a.book.trades.length;
  const lastBar=k=>market[k]?.t.at(-1);
  const seen=a.seen??{};
  // série suspendue : ni signal, ni entrée, ni sortie (marché résolu : déjà absent de market)
  const idx=k=>market[k]?.c.length>=2&&!market[k].halt&&t-lastBar(k)<=MAX_LAG&&lastBar(k)>(seen[k]??s.since)?market[k].c.length-1:null;
  // tout l'univers du compte, admissible ou non : une barre compte une fois, quand elle est vraiment nouvelle et fraîche
  const all=[...new Set([...universe(a,catalog),...Object.keys(a.book.positions)].flatMap(k=>isPolymarket(k)?[k,pmComplement(k)]:[k]).filter(Boolean))].filter(k=>idx(k)!=null);
  a.obs={...a.obs,...Object.fromEntries(all.map(k=>[k,(a.obs?.[k]??0)+1]))};
  const after=Object.fromEntries(all.map(k=>[k,lastBar(k)]));
  const minBars=1+Math.max(SIM.atrPeriod??14,...a.blueprint.blocks.flatMap(b=>
   ['lookback','period','slow','window'].map(k=>Number.isSafeInteger(b.params?.[k])?b.params[k]:0)));
  const keys=universe(a,catalog).filter(k=>{
   const i=idx(k);
   return i!=null&&i+1>=minBars&&(!isPolymarket(k)||a.blueprint.side==='long'||idx(pmComplement(k))!=null);
  });
  const uses=type=>a.blueprint.blocks.some(b=>b.type===type);
  const eligible=keys.filter(k=>(!uses('spectral_gate')||absorption!==null)&&(!uses('trap_veto')||Number.isFinite(traps?.[k])));
  if(eligible.length)a.fresh++;else a.waiting++;
  const held=Object.keys(a.book.positions);
  if(!eligible.length&&!held.some(k=>idx(k)!=null||market[k]?.halt)){a.seen={...seen,...after};continue;}
  const local={...market};
  for(const k of eligible){
   const series=local[k]={...market[k]};
   if(uses('spectral_gate')){series.absorption=[];series.absorption[idx(k)]=absorption;}
   if(uses('trap_veto')){series.trap=[];series.trap[idx(k)]=traps[k];}
  }
  const gate=regime?.regime?(T,dir,series,i)=>entryGate(regime.regime,a.family,dir,trendDirAt(series,i),a.blueprint.side):null;
  stepBook(a.book,{...a.blueprint,universe:eligible,family:a.family},local,idx,t,RULES,gate);
  tagObs(a,h0,n0,spreads);
  a.seen={...seen,...after};
 }
 s.lastT=t;
 return s;
}
const finite=v=>Number.isFinite(v)?v:null;
export function d2ChallengersView(c){
 if(!c)return null;
 return {version:c.version,status:c.status,since:c.since,lastT:c.lastT,capital:c.capital,available:{...c.available},
  limits:['Paper only; no order, promotion or D3 influence.','A accounts use frozen incumbent rules and fresh capital, not historical PnL.','D1 qualification is synthetic; quiet accounts and insufficient/warmup market observations are not evidence of performance.','Open PnL may be stale when a matching market update is unavailable.'],
  history:HISTORY,
  accounts:c.accounts.map(a=>{
   const m=bookMetrics(a.book),need=warmupBars(a.blueprint),n=Object.values(a.obs??{});
   return {slot:a.slot,arm:a.arm,strategyId:a.originalId,name:a.name,source:a.source,family:a.family,marketFrames:a.fresh,waitingFrames:a.waiting,
    warmup:{bars:need,series:n.length,ready:n.filter(x=>x>=need).length},scoredTrades:a.book.trades.filter(t=>t.obs>=need).length,
    trades:m.trades,positions:Object.keys(a.book.positions).length,equity:finite(m.equity),totalReturn:finite(m.totalReturn),
    maxDrawdown:finite(m.maxDrawdown),sharpe:finite(m.sharpe)};
  })};
}
