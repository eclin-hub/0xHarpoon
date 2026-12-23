import { createHash } from "node:crypto";

export const SCHEMA = "video_lens.idea.v1";
export const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10000, MAX_LINE = 64 * 1024;
const FIELDS = "schema_version record_id creator source_post_id source_url published_at publication_verified publication_precision acquired_at video_offset_sec evidence_kind evidence_note claim_id scope key value relation related_claim_ids spec_gaps status promotion_allowed".split(" ");
const ENUM = { publication_precision: ["day","instant","unknown"], evidence_kind: ["declared","observed","inferred","metadata"], relation: ["adds","repeated_supports","contradicts","explicitly_supersedes","unknown_applicability"] };
const HOSTS = new Set(["youtube.com","www.youtube.com","m.youtube.com","youtu.be","tiktok.com","www.tiktok.com","vm.tiktok.com","vt.tiktok.com","instagram.com","www.instagram.com","x.com","www.x.com","twitter.com","www.twitter.com","vimeo.com","www.vimeo.com"]);
const PROTECTED = new Set(["__proto__", "constructor", "prototype"]);
const fail = msg => { throw new Error(msg); };
const hash = text => createHash("sha256").update(text,"utf8").digest("hex");
function str(v, key, max=1024, nullable=false) {
  if (nullable && v === null) return;
  if (typeof v !== "string" || !v.trim() || v.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v)) fail("invalid "+key);
}
function list(v,key,max=80) { if(!Array.isArray(v)||v.length>max)fail("invalid "+key); v.forEach(x=>str(x,key)); }
function canonical(v,depth=0) {
  if(depth>12)fail("JSON nesting limit");
  if(v===null||typeof v==="boolean") return JSON.stringify(v);
  if(typeof v==="number"){ if(!Number.isFinite(v))fail("nonfinite JSON value"); return JSON.stringify(v); }
  if(typeof v==="string"){ if(v.length>16000)fail("JSON string limit"); return JSON.stringify(v); }
  if(Array.isArray(v)){ if(v.length>256)fail("JSON array limit"); return "["+v.map(x=>canonical(x,depth+1)).join(",")+"]"; }
  if(v && typeof v==="object") {
    const keys=Object.keys(v).sort(); if(keys.length>256||keys.some(k=>PROTECTED.has(k)||k.length>256))fail("unsafe JSON property");
    return "{"+keys.map(k=>JSON.stringify(k)+":"+canonical(v[k],depth+1)).join(",")+"}";
  }
  fail("unsupported JSON value");
}
function date(v) {
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))fail("invalid calendar date");
  const t=Date.parse(v+"T00:00:00Z");
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==v)fail("invalid calendar date");
  return t;
}
function instant(v) {
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v))fail("invalid instant");
  date(v.slice(0,10)); if(+v.slice(11,13)>23||+v.slice(14,16)>59||+v.slice(17,19)>59)fail("invalid instant time");
  const tz=v.match(/[+-](\d\d):(\d\d)$/);if(tz&&(+tz[1]>23||+tz[2]>59))fail("invalid timezone");
  const t=Date.parse(v);if(!Number.isFinite(t))fail("invalid instant");
  return t;
}
function publicUrl(v) {
  if(v===null)return;
  str(v,"source_url",2048);
  let u;try{u=new URL(v);}catch{fail("invalid source_url");}
  if(!/^https:\/\//.test(v)||u.protocol!=="https:"||!HOSTS.has(u.hostname)||u.username||u.password||u.port||u.hash||u.pathname==="/"||v.includes("\\"))fail("nonpublic or unsupported source_url");
  // No opaque redirect/query parameters, access tokens, signed URLs or local paths.
  if([...u.searchParams.keys()].some(k=>!(u.hostname.endsWith("youtube.com")&&k==="v"))||[...u.searchParams.values()].some(x=>!/^[A-Za-z0-9_-]{1,100}$/.test(x)))fail("unsupported URL query");
  if(/%2f|%5c|%00/i.test(u.pathname))fail("noncanonical source path");
}
function validate(row,now) {
  if(!row||Array.isArray(row)||typeof row!=="object"||Object.keys(row).length!==FIELDS.length||FIELDS.some(k=>!Object.hasOwn(row,k)))fail("schema fields differ");
  canonical(row);
  if(row.schema_version!==SCHEMA||!(/^[a-f0-9]{64}$/.test(row.record_id)&&typeof row.record_id==="string"))fail("invalid schema or record_id");
  for(const key of ["creator","source_post_id","claim_id","key","scope"])str(row[key],key);
  str(row.evidence_note,"evidence_note",16000,true);
  list(row.related_claim_ids,"related_claim_ids");list(row.spec_gaps,"spec_gaps");
  for(const [key,allowed] of Object.entries(ENUM))if(!allowed.includes(row[key]))fail("invalid "+key);
  if(typeof row.publication_verified!=="boolean"||typeof row.promotion_allowed!=="boolean"||typeof row.status!=="string")fail("invalid state type");
  if(row.video_offset_sec!==null&&(!Number.isFinite(row.video_offset_sec)||row.video_offset_sec<0||row.video_offset_sec>7*86400))fail("invalid video offset");
  publicUrl(row.source_url);
  const p=row.publication_precision, v=row.published_at;
  let pub=null, acquired=null;
  if(p==="unknown"){if(v!==null||row.publication_verified)fail("unknown publication cannot be verified");}
  else {pub=p==="day"?date(v):instant(v);if(pub>now)fail("publication in future");}
  if(row.acquired_at!==null){acquired=instant(row.acquired_at);if(acquired>now)fail("acquisition in future");if(pub!==null&&acquired<pub)fail("acquisition before publication");}
  // Exporter identity is a supplied Python-canonical SHA256; JS number serialization can differ.
  // Compute an independent canonical digest of the semantic identity, and reject aliases/conflicts.
  const identity=hash(canonical({creator:row.creator,source_post_id:row.source_post_id,claim_id:row.claim_id,key:row.key,scope:row.scope,value:row.value,video_offset_sec:row.video_offset_sec}));
  const payload=hash(canonical(row));
  return {identity,payload,row:{...row,status:"hypothesis_only",promotion_allowed:false,backtest_eligible:false,chronology_ready:p==="instant"&&row.publication_verified&&acquired!==null,consumer_identity_sha256:identity,consumer_payload_sha256:payload}};
}
export function normalizeVideoIdeas(raw,{now=Date.now()}={}) {
  if(typeof raw!=="string"||!Number.isFinite(now)||Buffer.byteLength(raw,"utf8")>MAX_BYTES)fail("input exceeds limit or invalid clock");
  const lines=raw.split(/\r?\n/);if(lines.length>MAX_ROWS+1)fail("row limit");
  const seen=[],rejected=[],byId=new Map(),byIdentity=new Map();let duplicates=0;
  const add=(m,k,v)=>m.set(k,(m.get(k)??new Set()).add(v));
  for(let i=0;i<lines.length;i++){
    const line=lines[i];if(!line.trim())continue;
    try{
      if(Buffer.byteLength(line,"utf8")>MAX_LINE)fail("line limit");
      const x=validate(JSON.parse(line),now),id=x.row.record_id;
      if(byId.get(id)?.has(x.payload)){duplicates++;continue;}
      add(byId,id,x.payload);add(byIdentity,x.identity,id);seen.push({...x,line:i+1});
    }catch(e){rejected.push({line:i+1,reason:e instanceof SyntaxError?"invalid JSON":String(e.message).slice(0,160)});}
  }
  // Conflicts are decided once every line is known, so the outcome never depends on line order: a row already
  // rejected for its record_id still disputes the identity it claimed.
  const records=seen.filter(x=>{
    const reason=byId.get(x.row.record_id).size>1?"conflicting record_id":byIdentity.get(x.identity).size>1?"quarantined identity conflict":null;
    if(reason)rejected.push({line:x.line,reason});
    return !reason;
  }).map(x=>x.row);
  return {schema_version:"harpoon.video_ideas.review.v1",status:"hypothesis_only",promotion_allowed:false,record_id_validation:"shape and conflicts; exporter hash not recomputed across Python/JS encodings",records,rejected:rejected.sort((a,b)=>a.line-b.line),duplicates,accepted:records.length};
}
