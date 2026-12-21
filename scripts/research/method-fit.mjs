import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
const groups = ['instruments','calendar','timing','fields','execution','account'];
const keys = {
 instruments:['symbols','mapping'], calendar:['from','through','barFrequency','rebalancing','windows','session'],
 timing:['observedAt','availableAt','decision','execution'], fields:['schema'],
 execution:['quoteModel','marketHours','funding','basis'], account:['currency','capital','leverage','cost']
};
const paths=groups.flatMap(g=>keys[g].map(k=>g+'.'+k));
const get=(o,p)=>p.split('.').reduce((a,k)=>a&&typeof a==='object'&&Object.hasOwn(a,k)?a[k]:undefined,o);
const known=x=>x!==null&&x!==undefined&&x!=='';
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const text=x=>typeof x==='string'&&x.trim().length>0;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function checkDeclaration(value,label,issues){
 const bad=(path,reason)=>issues.push({path,reason:label+': '+reason});
 const c=get(value,'account.capital'),unit=get(value,'account.currency');
 if(!text(unit))bad('account.currency','currency must be a nonempty string');
 if(!record(c)||!Number.isFinite(c.amount)||!(c.amount>0)||c.unit!==unit)bad('account.capital','amount must be positive and finite, unit must match currency');
 const lev=get(value,'account.leverage');
 if(!Number.isFinite(lev)||lev<0)bad('account.leverage','leverage must be finite and nonnegative');
 for(const k of keys.timing)if(!text(get(value,'timing.'+k)))bad('timing.'+k,'timestamp convention must be a nonempty string');
 const syms=get(value,'instruments.symbols'),mapping=get(value,'instruments.mapping');
 if(!Array.isArray(syms)||!syms.length||!syms.every(text)||new Set(syms).size!==syms.length)bad('instruments.symbols','symbols must be nonempty unique strings');
 else if(!record(mapping)||!syms.every(k=>Object.hasOwn(mapping,k)&&text(mapping[k])))bad('instruments.mapping','every declared symbol needs a nonempty mapping');
}
function coverage(required, observed, issues) {
 checkDeclaration(required,'requirement',issues);
 checkDeclaration(observed,'capability',issues);
 for(const path of paths){
  const wanted=get(required,path), actual=get(observed,path);
  if(!known(wanted)||!known(actual)){issues.push({path,reason:'missing declared requirement or capability',wanted,actual});continue;}
  let ok;
  if(path==='calendar.from')ok=date(wanted)&&date(actual)&&actual<=wanted;
  else if(path==='calendar.through')ok=date(wanted)&&date(actual)&&actual>=wanted;
  else if(path==='fields.schema')ok=wanted && actual && typeof wanted==='object' && typeof actual==='object' && !Array.isArray(wanted) && !Array.isArray(actual) && Object.keys(wanted).length>0 && Object.entries(wanted).every(([f,units])=>typeof units==='string'&&units.trim()&&Object.hasOwn(actual,f)&&actual[f]===units);
  else if(path==='instruments.symbols')ok=Array.isArray(wanted)&&Array.isArray(actual)&&wanted.length>0&&wanted.every(s=>typeof s==='string'&&s.trim()&&actual.includes(s));
  else ok=isDeepStrictEqual(wanted,actual);
  if(!ok) issues.push({path,reason:'capability does not satisfy requirement',wanted,actual});
 }
 for(const [name,value] of [['requirement',required],['capability',observed]]){
  const from=get(value,'calendar.from'),through=get(value,'calendar.through');
  if(date(from)&&date(through)&&from>through)issues.push({path:'calendar',reason:name+' date range inverted'});
 }
}
export function assess(manifest){
 const {id,method,dataset,adaptation}=manifest??{};
 const result={id:id??null,status:'blocked',issues:[],changes:[]};
 if(typeof id!=='string'||!id.trim()||typeof method?.source!=='string'||!method.source.trim()||typeof dataset?.source!=='string'||!dataset.source.trim()){
  result.issues.push({path:'source',reason:'id and sources for method and dataset required'}); return result;
 }
 const requirements=method.requirements;
 if(!adaptation){
  coverage(requirements,dataset.capabilities,result.issues);
  if(!result.issues.length)result.status='exact';
  return result;
 }
 // Only explicitly softened original requirements may differ. Never auto-select a proxy.
 checkDeclaration(requirements,'original requirement',result.issues);
 const {requirements:modified,reasons={}}=adaptation;
 const soft=Array.isArray(method.adaptable)?method.adaptable:[];
 for(const path of Object.keys(reasons))if(!paths.includes(path))result.issues.push({path,reason:'unknown adaptation path'});
 for(const path of paths){
  const original=get(requirements,path), next=get(modified,path);
  if(!known(original)){result.issues.push({path,reason:'missing original requirement cannot be adapted'});continue;}
  if(isDeepStrictEqual(original,next))continue;
  const why=Object.hasOwn(reasons,path)?reasons[path]:undefined;
  result.changes.push({path,original,adapted:next,reason:why??null});
  if(!soft.includes(path)||!known(next)||typeof why!=='string'||!why.trim())result.issues.push({path,reason:'hard, absent, or undocumented change'});
 }
 coverage(modified,dataset.capabilities,result.issues);
 if(!result.changes.length)result.issues.push({path:'adaptation',reason:'no changed requirements; declare exact instead'});
 if(!result.issues.length)result.status='explicit_adaptation';
 return result;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const result=assess(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));
  console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='blocked'?1:0;
 }catch(error){console.error(error.message);process.exitCode=2;}
}
