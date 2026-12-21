import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';

// Primary documentation: https://www.crossref.org/documentation/retrieve-metadata/rest-api/
export const venues=Object.freeze({
 jf:Object.freeze({issn:'0022-1082',name:'The Journal of Finance'}),
 jfe:Object.freeze({issn:'0304-405X',name:'Journal of Financial Economics'}),
 rfs:Object.freeze({issn:'0893-9454',name:'Review of Financial Studies'})
});
const options={snapshot:{type:'string'},online:{type:'boolean'},venue:{type:'string'},query:{type:'string'},from:{type:'string'},to:{type:'string'},limit:{type:'string'},extracts:{type:'string'},capture:{type:'boolean'},help:{type:'boolean'}};
const maxBytes=2_000_000;
const own=(o,k)=>Object.hasOwn(o,k);
const utc=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const date=x=>typeof x==='string'&&utc(x+'T00:00:00.000Z');
const text=(x,len)=>typeof x==='string'?x.replace(/\s+/gu,' ').trim().slice(0,len):'';
export function normalizeDoi(x){
 const doi=typeof x==='string'?x.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\/|^doi:\s*/i,'').toLowerCase():'';
 return /^10\.\d{4,9}\/[a-z0-9._;()/:+-]+$/i.test(doi)&&doi.length<=320?doi:null;
}
export function buildUrl({venue,query,from,to,limit=20}){
 if(!own(venues,venue)||typeof query!=='string'||!query.trim()||query.length>140||
  !date(from)||!date(to)||from>to||!Number.isInteger(limit)||limit<1||limit>30)throw RangeError('Provide venue jf|jfe|rfs, query <=140 chars, inclusive ISO dates and limit 1–30.');
 const url=new URL('https://api.crossref.org/journals/'+venues[venue].issn+'/works');
 url.search=new URLSearchParams({'query.bibliographic':query.trim(),filter:'type:journal-article,from-pub-date:'+from+',until-pub-date:'+to,
  rows:String(limit),select:'DOI,title,type,author,ISSN,issued,published-online,published-print,relation,indexed'});
 return url.href;
}
async function boundedBody(response){
 const reader=response.body?.getReader();
 if(!reader)throw Error('Missing Crossref response body.');
 const parts=[];let total=0;
 try{while(true){
  const {done,value}=await reader.read();if(done)break;
  total+=value.byteLength;if(total>maxBytes)throw Error('Crossref metadata exceeds byte limit.');
  parts.push(Buffer.from(value));
 }}finally{await reader.cancel().catch(()=>{});}
 return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
export async function fetchSnapshot(config,{fetcher=globalThis.fetch,now=()=>new Date()}={}){
 const url=buildUrl(config);
 const response=await fetcher(url,{redirect:'error',headers:{accept:'application/json'},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Crossref HTTP '+response.status+'; not retried. Use an existing local snapshot if available.');
 return {config,retrievedAt:now().toISOString(),sourceUrl:url,payload:await boundedBody(response)};
}
const doiUrl=x=>'https://doi.org/'+x.split('/').map(encodeURIComponent).join('/');
function parts(x){
 const d=x?.['date-parts']?.[0];
 return Array.isArray(d)&&d.length>=1&&d.length<=3&&d.every(Number.isSafeInteger)&&d[0]>=1000&&d[0]<=9999&&
  (d.length<2||d[1]>=1&&d[1]<=12)&&(d.length<3||date(d.map((n,i)=>String(n).padStart(i?2:4,'0')).join('-')))?d.slice():null;
}
function extractMap(records){
 if(!Array.isArray(records)||records.length>250)throw TypeError('Manual extracts must be a bounded array.');
 const map=new Map();
 for(const x of records){
  const doi=normalizeDoi(x?.doi),locator=text(x?.locator,200),summary=text(x?.summary,1200),version=text(x?.version,80);
  let u;try{u=new URL(x?.sourceUrl);}catch{}
  if(!doi||map.has(doi)||!locator||!summary||!version||!utc(x?.verifiedAt)||u?.protocol!=='https:'||u.username||u.password)
   throw RangeError('Invalid or duplicate local manual extract receipt.');
  map.set(doi,{provenance:'operator_supplied_not_verified_by_cli',verifiedAt:x.verifiedAt,sourceUrl:u.href,locator,summary,version});
 }
 return map;
}
export function discover(snapshot,extracts=[]){
 const expected=buildUrl(snapshot?.config??{});
 const {config,retrievedAt,sourceUrl,payload}=snapshot;
 if(!utc(retrievedAt)||sourceUrl!==expected||payload?.status!=='ok'||payload?.['message-type']!=='work-list'||
   !Array.isArray(payload?.message?.items)||payload.message.items.length>(config.limit??20))throw TypeError('Invalid or unbounded Crossref snapshot.');
 const manual=extractMap(extracts),records=new Map(),ignored={invalid:0,duplicate:0};
 for(const item of payload.message.items){
  const doi=normalizeDoi(item?.DOI),title=text(item?.title?.[0],350);
  if(!doi||!title||item.type!=='journal-article'||!Array.isArray(item.ISSN)||!item.ISSN.some(s=>String(s).toUpperCase()===venues[config.venue].issn)){
   ignored.invalid++;continue;
  }
  if(records.has(doi)){ignored.duplicate++;continue;}
  const receipt=manual.get(doi)??null;
  const versions=Object.entries(item.relation??{}).filter(([k,v])=>['has-preprint','is-preprint-of','has-version','is-version-of'].includes(k)&&Array.isArray(v))
   .flatMap(([kind,v])=>v.slice(0,12).flatMap(r=>r?.['id-type']==='doi'&&normalizeDoi(r.id)?[{kind,doi:normalizeDoi(r.id)}]:[]));
  records.set(doi,{id:'doi:'+doi,doi,landingUrl:doiUrl(doi),title,venue:venues[config.venue].name,issn:venues[config.venue].issn,
   authors:Array.isArray(item.author)?item.author.slice(0,20).map(a=>text([a?.given,a?.family].filter(Boolean).join(' '),100)).filter(Boolean):[],
   dates:{issued:parts(item.issued),publishedOnline:parts(item['published-online']),publishedPrint:parts(item['published-print'])},
   crossrefIndexedAt:utc(item.indexed?.['date-time'])?item.indexed['date-time']:null,versions,
   access:'full_text_not_checked',evidence:receipt?'operator_attested_extract':'metadata_only',extract:receipt});
 }
 return {schemaVersion:1,source:'Crossref REST public metadata',scope:'bounded shortlist; no coverage or access guarantee',
  retrievedAt,sourceUrl,query:config.query.trim(),venue:config.venue,ignored,
  metadataPayloadSha256:createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
  records:[...records.values()].sort((a,b)=>a.doi<b.doi?-1:a.doi>b.doi?1:0)};
}
async function local(path){
 const b=await readFile(path);if(b.length>maxBytes)throw Error('Local JSON exceeds byte limit.');
 return JSON.parse(b.toString('utf8'));
}
async function main(argv){
 const {values:v}=parseArgs({args:argv,options,strict:true,allowPositionals:false});
 if(v.help){console.log('Offline: --snapshot FILE [--extracts FILE]. Network opt-in: --online --venue jf|jfe|rfs --query TEXT --from YYYY-MM-DD --to YYYY-MM-DD [--limit 1–30] [--capture]. Writes JSON to stdout only.');return;}
 if(Boolean(v.snapshot)===Boolean(v.online))throw Error('Specify --snapshot FILE (offline) or explicit --online; nothing was fetched.');
 if(v.snapshot&&['venue','query','from','to','limit'].some(k=>own(v,k)))throw Error('Offline mode uses frozen query provenance in the supplied snapshot.');
 if(v.capture&&(!v.online||v.extracts))throw Error('--capture requires --online and cannot include manual extracts.');
 const extracts=v.extracts?await local(v.extracts):[];
 const snapshot=v.snapshot?await local(v.snapshot):await fetchSnapshot({venue:v.venue,query:v.query,from:v.from,to:v.to,limit:v.limit===undefined?20:Number(v.limit)});
 const report=discover(snapshot,extracts);
 console.log(JSON.stringify(v.capture?snapshot:report,null,2));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
