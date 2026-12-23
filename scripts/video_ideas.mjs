import { open, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { TextDecoder } from "node:util";
import { normalizeVideoIdeas, MAX_BYTES } from "../lib/research/video_ideas.mjs";
const args=process.argv.slice(2);
const get=k=>args.find(a=>a.startsWith("--"+k+"="))?.slice(k.length+3);
function check(p) {
  const segments=path.resolve(p).toLowerCase().split(/[\\/]+/);
  if(segments.includes(".git")||segments.some((x,i)=>x==="data"&&segments[i+1]==="paper")||segments.includes("paper"))throw Error("protected paper/git path");
}
async function run(){
  if(args.some(a=>!/^--(?:input|output)=.+$/.test(a))||args.filter(a=>a.startsWith("--input=")).length!==1||args.filter(a=>a.startsWith("--output=")).length>1)throw Error("Usage: node scripts/video_ideas.mjs --input=<jsonl> [--output=<new video_ideas_review.json>]");
  const input=get("input"),out=get("output");check(input);
  const resolved=await realpath(input);check(resolved);
  const f=await open(resolved,"r");let raw;
  try{const st=await f.stat();if(!st.isFile()||st.size>MAX_BYTES)throw Error("input file invalid/too large");const b=Buffer.alloc(MAX_BYTES+1);let n=0;while(n<b.length){const got=await f.read(b,n,b.length-n,null);if(!got.bytesRead)break;n+=got.bytesRead;}if(n>MAX_BYTES)throw Error("input size limit");raw=new TextDecoder("utf-8",{fatal:true}).decode(b.subarray(0,n));}finally{await f.close();}
  const report=JSON.stringify(normalizeVideoIdeas(raw),null,2)+"\n";
  if(out){
    check(out);if(path.basename(out)!=="video_ideas_review.json")throw Error("output must be named video_ideas_review.json");
    const parent=await realpath(path.dirname(path.resolve(out)));check(parent);
    await writeFile(path.join(parent,"video_ideas_review.json"),report,{flag:"wx",mode:0o600});
  }else process.stdout.write(report);
}
run().catch(e=>{process.stderr.write("Video ideas intake refused: "+(e.code||e.message)+"\n");process.exitCode=1;});
