import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
import {fetchSnapshot,discover} from './ssrn-discovery-sources.mjs';
const lanes=Object.freeze({
 momentum:'asset returns momentum trend following time series',
 liquidity:'market microstructure liquidity bid ask spreads price impact',
 risk:'financial risk volatility downside drawdown tail risk portfolio',
 asset_pricing:'asset pricing factors portfolio predictability',
 validation:'finance econometrics backtest overfitting out of sample multiple testing'
});
const titleFilters={momentum:/momentum|trend following|return continuation|return reversal/i,liquidity:/liquidity|microstructure|limit order|order imbalance|price impact|bid.ask|market making|high.frequency/i,risk:/volatil|drawdown|downside risk|tail risk|variance risk|portfolio risk|systemic risk|risk premia|crash risk/i,asset_pricing:/asset pricing|factor|cross.section|asset returns|stock returns|equity returns|bond returns|return predict|portfolio|expected return/i,validation:/out.of.sample|backtest|multiple test|data snoop|overfit|prediction|predictabil|estimation|econometric|inference|machine learning/i};
export function csvCell(x){const s=String(x??'');return String.fromCharCode(34)+(/^[\s\uFEFF]*[=+@-]/u.test(s)?String.fromCharCode(39)+s:s).replaceAll(String.fromCharCode(34),String.fromCharCode(34,34))+String.fromCharCode(34);}
export function isDateInRange(dt,from,to){
 if(!Array.isArray(dt)||dt.length<1||dt.length>3||!dt.every(Number.isInteger))return false;
 const prefix=dt.map((a,i)=>String(a).padStart(i?2:4,'0')).join('-');
 if(dt[0]<1000||dt[0]>9999||dt.length>1&&(dt[1]<1||dt[1]>12))return false;
 if(dt.length===3&&(!Number.isFinite(Date.parse(prefix))||new Date(prefix).toISOString().slice(0,10)!==prefix))return false;
 // Compare only the precision actually supplied by the source: a year
 // or month overlapping the window does not assert an unknown day.
 return prefix>=from.slice(0,prefix.length)&&prefix<=to.slice(0,prefix.length);
}
async function main(argv){
const {values}=parseArgs({args:argv,options:{online:{type:'boolean'},out:{type:'string'},until:{type:'string'}},strict:true,allowPositionals:false});
if(!values.out)throw Error('Required: --out DIR; add --online to opt into 15 bounded Crossref metadata requests.');
if(values.until&&!values.online)throw Error('--until only applies to --online; offline uses the original query provenance.');
const venues=['jf','jfe','rfs'], from='2020-01-01', limit=30;
const dir=resolve(values.out),file=name=>join(dir,name);
const prior=values.online?null:JSON.parse(await readFile(file('crossref-snapshots.json'),'utf8'));
const to=values.until??prior?.[0]?.config?.to??'2026-12-21';
if(!/^\d{4}-\d{2}-\d{2}$/.test(to)||!Number.isFinite(Date.parse(to))||new Date(to).toISOString().slice(0,10)!==to||to<from||to>new Date().toISOString().slice(0,10))throw Error('Invalid bounded end date.');
const jobs=venues.flatMap(venue=>Object.entries(lanes).map(([tag,query])=>({tag,config:{venue,query,from,to,limit}})));
if(values.online){
 await mkdir(dir,{recursive:true});
 try{await writeFile(file('crossref-snapshots.json'),'[]',{flag:'wx'});}catch(e){if(e.code==='EEXIST')throw Error('Choose a new --out directory for online capture; existing snapshots were not overwritten.');throw e;}
 const snapshots=[];
 for(const job of jobs){
  try{snapshots.push({...job,status:'ok',snapshot:await fetchSnapshot(job.config)});}
  catch(e){snapshots.push({...job,status:'unavailable',reason:String(e.message).slice(0,200)});}
  await new Promise(r=>setTimeout(r,350));
  await writeFile(file('crossref-snapshots.json'),JSON.stringify(snapshots,null,2)+'\n');
 }
}
const cached=prior??JSON.parse(await readFile(file('crossref-snapshots.json'),'utf8'));
if(cached.length!==jobs.length||cached.some((j,i)=>j.tag!==jobs[i].tag||JSON.stringify(j.config)!==JSON.stringify(jobs[i].config)))throw Error('Incomplete or incompatible captured query plan; no output written.');
const records=new Map(),reports=[];
let invalidYear=0,accepted=0,titleScreenRejected=0;
for(const job of cached){
 if(job.status!=='ok'){reports.push({tag:job.tag,status:job.status,config:job.config,reason:job.reason});continue;}
 const r=discover(job.snapshot);
 reports.push({tag:job.tag,venue:r.venue,sourceUrl:r.sourceUrl,retrievedAt:r.retrievedAt,metadataPayloadSha256:r.metadataPayloadSha256,status:r.records.length?'ok':'empty',records:r.records.length,ignored:r.ignored});
 for(const x of r.records){
  const dt=x.dates.issued??x.dates.publishedOnline??x.dates.publishedPrint;
  const year=dt?.[0];
  if(!isDateInRange(dt,from,to)){invalidYear++;continue;}
  const tags=Object.entries(titleFilters).filter(([,rx])=>rx.test(x.title)).map(([tag])=>tag);
  if(!tags.length){titleScreenRejected++;continue;}
  accepted++;
  if(!records.has(x.doi))records.set(x.doi,{title:x.title,authors:x.authors,year,doi:x.doi,venue:x.venue,tags:[],referenceLink:x.landingUrl,status:'metadata_only',access:'full_text_not_checked',sourceTags:[]});
  const rec=records.get(x.doi);
  for(const tag of tags)if(!rec.tags.includes(tag))rec.tags.push(tag);
  rec.sourceTags.push({tag:job.tag,venue:r.venue,retrievedAt:r.retrievedAt,sourceUrl:r.sourceUrl});
 }
}
const out=[...records.values()].map(x=>({...x,tags:x.tags.sort()})).sort((a,b)=>b.year-a.year||a.title.localeCompare(b.title,'en')||a.doi.localeCompare(b.doi,'en'));
const summary={count:out.length,doiDuplicates:accepted-out.length,invalidYear,titleScreenRejected,requested:jobs.length,queries:reports,range:[from,to],statuses:{metadata_only:out.length},scope:'Search shortlist; title-based tags are cues, not verified relevance or reading; DOI links are references, not PDF/access claims.'};
await writeFile(file('bibliographie.json'),JSON.stringify({summary,records:out},null,2)+'\n');

await writeFile(file('bibliographie.csv'),'\uFEFF'+[['title','authors','year','doi','venue','tags','reference_link','status','access'],...out.map(x=>[x.title,x.authors.join('; '),x.year,x.doi,x.venue,x.tags.join('; '),x.referenceLink,x.status,x.access])].map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n');
const group=k=>Object.entries(out.reduce((m,x)=>{for(const t of Array.isArray(x[k])?x[k]:[x[k]])m[t]=(m[t]??0)+1;return m;},{})).sort();
await writeFile(file('LIRE-MOI.md'),[
 '# Bibliographie 0xHarpoon · Crossref',
 '',
 out.length+' références distinctes, classées par année puis titre.',
 'Période de recherche : '+from+' à '+to+' inclus. '+reports.filter(x=>x.status==='ok').length+'/'+jobs.length+' recherches réussies. '+(accepted-out.length)+' répétitions DOI supprimées.',
 '',
 'Les pistes de recherche servent à trier des métadonnées. Aucun article présenté comme lu, aucun PDF téléchargé, aucune licence d’accès supposée. Les DOI ouvrent les pages de référence.',
 '',
 '## Répartition par revue','',...group('venue').map(([k,v])=>'- '+k+' : '+v),
 '', '## Thèmes (non exclusifs)','',...group('tags').map(([k,v])=>'- '+k+' : '+v),
 '', '## Fichiers','', '- bibliographie.csv : titre, auteurs, année, DOI, revue, thèmes, lien et statut.', '- bibliographie.json : mêmes notices et provenance des recherches, dates de collecte et identifiants de vérification.'
].join('\n')+'\n');
console.log(JSON.stringify({count:out.length,queryCounts:reports.map(x=>[x.tag,x.venue,x.records,x.status]),duplicates:accepted-out.length,invalidYear}));


const artifacts={};
for(const name of ['crossref-snapshots.json','bibliographie.json','bibliographie.csv','LIRE-MOI.md']){
 const b=await readFile(file(name));
 artifacts[name]={bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')};
}
await writeFile(file('manifest.json'),JSON.stringify({schemaVersion:1,records:out.length,uniqueDoi:records.size,metadataOnly:out.every(x=>x.status==='metadata_only'),successes:reports.filter(x=>x.status==='ok').length,requestsPlanned:jobs.length,range:[from,to],artifacts},null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
