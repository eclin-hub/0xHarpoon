const SLOT=4*3600e3, DAY=24*3600e3, LIMIT=36;
const DOI=/^10\.2139\/ssrn\.(\d{3,15})$/i;
const TOPICS=[
  ['prop-evaluation','proprietary trading firm funded trader challenge evaluation risk'],
  ['quant-validation','backtest overfitting trading strategy walk forward deflated Sharpe'],
  ['microstructure','market microstructure order flow liquidity execution crypto trading'],
  ['funding','cryptocurrency perpetual futures funding rates basis arbitrage'],
  ['portfolio-risk','portfolio volatility drawdown risk management systematic trading'],
  ['factors','asset pricing momentum mean reversion statistical arbitrage trading']
];
const RELEVANT=/\b(?:proprietary trading|prop(?:rietary)? firm|funded traders?|trading challenge|backtest(?:ing)?|overfitting|market microstructure|order (?:book|flow)|transaction costs?|market impact|execution costs?|perpetual futures|funding rates?|statistical arbitrage|volatility timing|drawdown|factor (?:investing|models?)|risk premia|trading strateg(?:y|ies)|systematic trading|momentum|mean reversion|portfolio (?:risk|allocation|optimization|construction)|asset pricing)\b/i;
const date=n=>new Date(n).toISOString().slice(0,10);
const entities={lt:'<',gt:'>',amp:'&',quot:'"',apos:"'",nbsp:' '};
const clean=(x,n)=>typeof x==='string'?x.replace(/&(lt|gt|amp|quot|apos|nbsp);/gi,(_,k)=>entities[k.toLowerCase()]).replace(/<[^>]*>/g,' ').replace(/[\x00-\x1f\x7f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,n):'';
export function ssrnQuery(now=Date.now(),{topicIndex,archival,allYears=false}={}){
 const slot=Math.floor(now/SLOT), index=(slot% (TOPICS.length*2)+TOPICS.length*2)%(TOPICS.length*2);
 const [topic,query]=TOPICS[topicIndex??Math.floor(index/2)], archive=archival??index%2===1, url=new URL('https://api.crossref.org/works');
 const cycle=Math.floor(slot/(TOPICS.length*2)), year=new Date(now).getUTCFullYear();
 const band=((cycle%4)+4)%4, lag=[1,4,9,16][band];
 const archiveFilters='from-pub-date:'+String(year-[3,8,15,28][band])+'-01-01,until-pub-date:'+
  (band===0?date(now-181*DAY):String(year-lag)+'-12-31');
 url.searchParams.set('filter','prefix:10.2139'+(allYears?'':','+(archive?archiveFilters:'from-pub-date:'+date(now-180*DAY))));
 url.searchParams.set('query.bibliographic',query);
 url.searchParams.set('rows',String(LIMIT));
 // A small bounded page rotation exposes more than the first archive results.
 if(archive)url.searchParams.set('offset',String(((Math.floor(slot/(TOPICS.length*2))%3+3)%3)*LIMIT));
 url.searchParams.set('select','DOI,title,author,published,issued');
 return {slot,topic,archive,url:url.href};
}
function published(item){
 const p=item.published?.['date-parts']?.[0]??item.issued?.['date-parts']?.[0];
 if(!Array.isArray(p)||p.length<1||p.length>3||!p.every(Number.isInteger)||p[0]<1800||p[0]>2200||
   p.length>1&&(p[1]<1||p[1]>12)||p.length>2&&(p[2]<1||p[2]>new Date(Date.UTC(p[0],p[1],0)).getUTCDate()))return null;
 return p.map((n,i)=>String(n).padStart(i?2:4,'0')).join('-');
}
export function normalizeSsrn(items,now=Date.now()){
 if(!Array.isArray(items))throw Error('Malformed Crossref metadata envelope');
 const seen=new Set(),out=[];
 for(const item of items.slice(0,LIMIT)){
  const doi=DOI.exec(item?.DOI??'')?.[0].toLowerCase(),title=clean(item?.title?.[0],300);
  if(!doi||seen.has(doi)||!RELEVANT.test(title))continue;
  const author=Array.isArray(item.author)?item.author.slice(0,3).map(a=>clean([a?.given,a?.family].filter(Boolean).join(' '),70)).filter(Boolean).join(', '):'';
  seen.add(doi);
  out.push({id:'ssrn:'+doi,src:'ssrn',text:title,author:author||'SSRN',url:'https://doi.org/'+doi,
   publishedAt:published(item),createdAt:new Date(now).toISOString()});
 }
 return out;
}
export async function collectSsrn({fetch=globalThis.fetch,now=Date.now(),lastSlot,bootstrap=false,
  pause=(ms)=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const q=ssrnQuery(now),{slot,topic,archive}=q;
 if(lastSlot===slot)return {slot,topic,archive,status:'cached',posts:[],notes:[],topics:{}};
 const queries=bootstrap&&lastSlot==null?TOPICS.map((_,i)=>ssrnQuery(now,{topicIndex:i,archival:i%2===1,allYears:i===0})):[q];
 const posts=new Map(),notes=[],topics={},deadline=Date.now()+24000;
 for(const [i,item] of queries.entries()){
  if(i)await pause(1100);
  const remaining=deadline-Date.now();if(remaining<500){notes.push('SSRN/Crossref bootstrap time budget reached.');break;}
  try{
   const res=await fetch(item.url,{signal:AbortSignal.timeout(Math.min(6000,remaining)),redirect:'error',
    headers:{accept:'application/json','user-agent':'0xHarpoon-research/1.0'}});
   if(!res.ok)throw Error('Crossref HTTP '+res.status);
   const payload=await res.json();
   if(payload?.status!=='ok')throw Error('Malformed Crossref status');
   const found=normalizeSsrn(payload.message?.items,now);
   topics[item.topic]=found.length;
   for(const post of found)if(!posts.has(post.id)&&posts.size<120)posts.set(post.id,post);
  }catch(err){
   notes.push('SSRN/Crossref unavailable ('+item.topic+'): '+String(err?.message||'request failed').slice(0,120));
   break; // No more calls during a rate limit, timeout, or malformed response.
  }
 }
 return {slot,topic:queries.length>1?'bootstrap':topic,archive,status:!Object.keys(topics).length?'unavailable':notes.length?'partial':'ok',
  posts:[...posts.values()],topics,notes};
}

export function mergeSsrnRecords(previous, incoming) {
 const map = new Map();
 for (const p of [...previous, ...incoming]) {
  const title = p.title ?? p.text;
  const discoveredAt = p.discoveredAt ?? p.createdAt ?? (Number.isFinite(p.t) ? new Date(p.t).toISOString() : null);
  if (!/^ssrn:10\.2139\/ssrn\.\d+$/.test(p.id ?? "") || typeof title !== "string" || !title) continue;
  const row = { id: p.id, title, author: p.author ?? null, url: `https://doi.org/${p.id.slice(5)}`, publishedAt: p.publishedAt ?? null, discoveredAt };
  const existing = map.get(p.id);
  if (!existing || (row.discoveredAt ?? "") > (existing.discoveredAt ?? "")) map.set(p.id, row);
 }
 return [...map.values()].sort((a,b) => (b.discoveredAt ?? "").localeCompare(a.discoveredAt ?? "") || (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "") || a.id.localeCompare(b.id)).slice(0,2000);
}

// Query provenance is not evidence of topical relevance. Also works on legacy cached titles.
const PROP_TITLE = /\b(?:proprietary[\s\-‐‑–]+trading[\s\-‐‑–]+firms?|prop[\s\-‐‑–]+(?:trading[\s\-‐‑–]+)?firms?|funded[\s\-‐‑–]+(?:trading[\s\-‐‑–]+)?(?:traders?|accounts?)|trad(?:er|ing)[\s\-‐‑–]+(?:funding|evaluation|challenge)s?|ftmo|topstep|funding[\s\-‐‑–]+pips)\b/i;
export function isSsrnPropTitle(title) {
 return typeof title === "string" && PROP_TITLE.test(title);
}
export function ssrnPropRecords(records) {
 return records.filter(p => isSsrnPropTitle(p.title));
}
