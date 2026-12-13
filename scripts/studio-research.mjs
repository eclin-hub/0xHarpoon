// Local diagnostics only. No raw private tapes are exported.
import {readFileSync,writeFileSync} from "node:fs";
import {rowsOf} from "../lib/paper/perp_micro_tape.mjs";
import {pathToFileURL} from "node:url";
const H=3600000;
export function replay(data){
 const all=Object.values(data.pm),at=Date.parse(data.updatedAt),trades=[];
 let signals=0,noEntry=0,noExit=0;
 for(const m of all){
  if(m.outcome!=="Yes"||!m.spr?.length)continue;
  const spreads=new Map(m.spr),pts=m.pts;
  const valid=(t,p,limit=.04)=>Number.isFinite(p)&&p>0&&p<1&&Number.isFinite(spreads.get(t))&&spreads.get(t)>0&&spreads.get(t)<=limit&&p>=spreads.get(t)/2&&p+spreads.get(t)/2<=1;
  const near=(a,b)=>b-a>=.75*H&&b-a<=1.25*H;
  let next=0;
  for(let i=3;i<pts.length;i++){
   const [t,p]=pts[i];
   if(t<next||t+8*H>at||!valid(t,p)||p<.1||p>.9||p-pts[i-3][1]>-.03)continue;
   if(!pts.slice(i-3,i).every(([s],j)=>near(s,pts[i-2+j][0])))continue;
   signals++;
   const [te,pe]=pts[i+1]||[];
   if(!near(t,te)||!valid(te,pe)||te>at){noEntry++;continue}
   next=te+6*H;
   const [tx,px]=pts[i+7]||[];
   const ask=pe+spreads.get(te)/2;
   if(!valid(tx,px,1)||Math.abs(tx-next)>.25*H||tx>at){noExit++;trades.push({id:m.cid,t,gross:null,net:-ask});continue}
   next=tx;
   trades.push({id:m.cid,t,gross:px-pe,net:px-spreads.get(tx)/2-ask});
  }
 }
 function summary(a){
  const done=a.filter(x=>x.gross!=null);
  const mean=(b,k)=>b.length?100*b.reduce((s,x)=>s+x[k],0)/b.length:null;
  return {n:a.length,complete:done.length,markets:new Set(a.map(x=>x.id)).size,gross:mean(done,"gross"),net:mean(done,"net"),worst:mean(a,"net")};
 }
 const cutoff=at-72*H;
 return {at:data.updatedAt,series:all.length,withSpread:all.filter(m=>m.spr?.length).length,signals,noEntry,noExit,
  all:summary(trades),early:summary(trades.filter(x=>x.t+8*H<=cutoff)),late:summary(trades.filter(x=>x.t>=cutoff))};
}
export function funding(tape){
 return {at:tape.updatedAt,items:["BTC","ETH","SOL"].map(sym=>{
  const rows=rowsOf(tape,sym),r=rows.filter(x=>Number.isFinite(x[2]));
  const costs=rows.filter(x=>x[5]>0&&x[7]>=x[6]&&x[6]>0).map(x=>1e4*(x[7]-x[6])/x[5]);
  return {sym,n:r.length,avg:r.length?r.reduce((a,x)=>a+1e4*x[2],0)/r.length:null,negative:r.filter(x=>x[2]<0).length,
    spread:costs.length?costs.reduce((a,x)=>a+x,0)/costs.length:null};
 })};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const read=p=>JSON.parse(readFileSync(p,"utf8"));
 const result={pm:replay(read(process.argv[2])),funding:funding(read(process.argv[3]))};
 writeFileSync(process.argv[4],JSON.stringify(result,null,2));
}
