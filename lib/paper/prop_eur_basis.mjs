// Synthetic EUR spread only. Same EUR-denominated underlying on two theoretical venues.
// No real broker, price feed, execution, financing, or capacity.
export function replayEurBasis(spreadBps, {notional=5000, sideCostBps=4, enterBps=24, exitBps=8, maxHold=3}={}) {
  if(!Array.isArray(spreadBps)||spreadBps.length<3||!spreadBps.every(Number.isFinite)||
    ![notional,sideCostBps,enterBps,exitBps,maxHold].every(Number.isFinite)||notional<=0||sideCostBps<0||exitBps<0||enterBps<=exitBps||!Number.isInteger(maxHold)||maxHold<1)throw new RangeError("Invalid EUR basis inputs");
  let open=null,pending=0,net=0,gross=0,fees=0,trades=0;
  const cost=sideCostBps*notional*2/10000; // Two legs at entry, two at exit.
  const close=(s)=>{const pnl=open.sign*(open.baseline-s)*notional/10000;gross+=pnl;net+=pnl-cost;fees+=cost;trades++;open=null;};
  for(let i=0;i<spreadBps.length;i++){
    const s=spreadBps[i],last=i===spreadBps.length-1;
    if(open && (pending===2||last))close(s);
    else if(!open && Math.abs(pending)===1 && !last){open={sign:pending,baseline:s,entered:i};fees+=cost;net-=cost;}
    pending=0;
    if(last)break;
    // Signals use the mark observed now; fills are deferred to the next mark.
    if(open&&(Math.abs(s)<=exitBps||Math.sign(s)!==open.sign||i-open.entered>=maxHold-1))pending=2;
    else if(!open&&Math.abs(s)>=enterBps)pending=Math.sign(s);
  }
  return {gross,fees,net,trades};
}
function seeded(seed){
 let x=seed>>>0;
 return ()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return (x+.5)/4294967296;};
}
export function runEurBasis(paths=5000,seed=609){
 if(!Number.isInteger(paths)||paths<1||paths>10000||!Number.isInteger(seed))throw new RangeError("Invalid EUR basis paths");
 const rng=seeded(seed), configs=[4,8,12], totals=configs.map(()=>({wins:0,net:0,fees:0,trades:0}));
 for(let i=0;i<paths;i++){
   let x=0;
   const tape=Array.from({length:60},()=>{
     const z=Math.sqrt(-2*Math.log(rng()))*Math.cos(2*Math.PI*rng());
     x=.72*x+14*z;
     return x;
   });
   configs.forEach((sideCostBps,j)=>{
     const r=replayEurBasis(tape,{sideCostBps});
     const a=totals[j];if(r.net>0)a.wins++;a.net+=r.net;a.fees+=r.fees;a.trades+=r.trades;
   });
 }
 return {paths,seed,days:60,currency:"EUR",notionalPerLeg:5000,enterBps:24,exitBps:8,maxHold:3,
  costCases:configs.map((sideCostBps,i)=>({sideCostBps,meanNet:totals[i].net/paths,meanFees:totals[i].fees/paths,meanTrades:totals[i].trades/paths,positive:totals[i].wins/paths}))};
}
