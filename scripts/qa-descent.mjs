
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url)), site=path.join(root,"site");
const out=path.join(root,"docs","ui-refonte","descent"); await fs.mkdir(out,{recursive:true});
const types={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".woff2":"font/woff2",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg"};
const server=createServer(async(req,res)=>{try {const name=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname),file=path.resolve(site,"."+name);if(!file.startsWith(site+path.sep))throw Error("path");const data=await fs.readFile(file);res.writeHead(200,{"content-type":types[path.extname(file)]||"application/octet-stream"});res.end(data);}catch{if(!res.headersSent)res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,"127.0.0.1",r)); const url="http://127.0.0.1:"+server.address().port;
const profile=await fs.mkdtemp(path.join(os.tmpdir(),"harpoon-identity-edge-"));
const edge=spawn(process.env.EDGE_EXE || (process.platform==="win32"?String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`:"microsoft-edge"),["--headless=new","--disable-extensions","--no-first-run","--disable-background-networking","--remote-debugging-port=0","--enable-unsafe-swiftshader","--use-angle=swiftshader","--user-data-dir="+profile,"about:blank"],{windowsHide:true,stdio:"ignore"});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let port;for(let i=0;i<100;i++){try{port=+(await fs.readFile(path.join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0];break}catch{await pause(100);}}
if(!port)throw Error("No devtools port");
const list=await (await fetch("http://127.0.0.1:"+port+"/json")).json();const ws=new WebSocket(list.find(x=>x.type==="page").webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener("open",r,{once:true});ws.addEventListener("error",j,{once:true})});
let id=0;const pending=new Map(),errors=[];ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(m.error);else p.resolve(m.result);}else if(m.method==="Runtime.exceptionThrown")errors.push(m.params.exceptionDetails.text+" "+(m.params.exceptionDetails.exception?.description??""));};
const send=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
const ev=async expression=>{const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const until=async(expr,timeout=14000)=>{for(let i=0;i<timeout;i+=200){try{if(await ev(expr))return}catch{}await pause(200);}throw Error("timeout "+expr)};
const ss=async name=>{await pause(500);const r=await send("Page.captureScreenshot",{format:"png",fromSurface:true});await fs.writeFile(path.join(out,name+".png"),Buffer.from(r.data,"base64"));};
const checks=[];
try {
await send("Page.enable");await send("Runtime.enable");await send("Network.enable");await send("Network.setBlockedURLs",{urls:["https://*"]});
await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
for(const w of [360,390,1440]){
const h=w===1440?1000:844;
await send("Emulation.setDeviceMetricsOverride",{width:w,height:h,deviceScaleFactor:1,mobile:false});
for(const [name,route,ready] of [
["signature","vitrine.html","document.querySelectorAll('.sonar-rays line').length>0 && document.querySelector('#stageFacts dd')?.textContent!=='ND'"],
["terminal","index.html#cockpit","document.querySelector('.proof-stat b')?.textContent && document.querySelector('.ck-tile .v')?.textContent"],
["agents","agentic-trading.html","document.querySelectorAll('#board tbody tr:not(.det)').length>0"],
["leagues","index.html#ligues","document.querySelector('#v-ligues') && !document.querySelector('#v-ligues').hidden"],
["ledger","ledger.html","document.readyState==='complete' && document.querySelector('tbody')"]] ){
let errCount=errors.length;
await send("Page.navigate",{url:url+"/"+route});
await until(ready);
await ev("document.fonts.ready.then(()=>true)");await pause(350);
const dimensions=await ev("({sw:document.documentElement.scrollWidth,w:innerWidth,sh:document.documentElement.scrollHeight,h:innerHeight})");
if(dimensions.sw>dimensions.w+1)throw Error(name+" overflow "+JSON.stringify(dimensions));
if(name==="signature"){
 const real=await ev("({n:document.querySelectorAll('.sonar-rays line').length,total:Number(document.querySelector('[data-n=total]').textContent),counts:[0,1,2,3].map(i=>[...document.querySelectorAll('.sonar-rays line')].filter(e=>+e.dataset.stage>=i).length),stageCounts:[...document.querySelectorAll('[data-shot] b')].map(e=>Number(e.textContent))})");
 if(real.n!==real.total||JSON.stringify(real.counts)!==JSON.stringify(real.stageCounts))throw Error("sonar mismatch "+JSON.stringify(real));
await until("document.querySelector('#sonarSweep').getAttribute('aria-pressed')==='false'");
await until("document.querySelectorAll('.survey-point').length>0 && document.querySelector('#hadalPhoto').naturalWidth>0");
const survey=await ev("(()=>{const E=[...document.querySelectorAll('.survey-point')],C=document.querySelector('.hadal-counts');let v={n:E.length,unique:new Set(E.map(e=>e.dataset.id)).size,statuses:['out','followed','held'].map(k=>E.filter(e=>e.dataset.kind===k).length),counts:[...C.querySelectorAll('dd')].map(e=>Number(e.textContent)),stages:[0,1,2,3].map(i=>E.filter(e=>+e.dataset.stage>=i).length),stageCounts:[...document.querySelectorAll('[data-shot] b')].map(e=>Number(e.textContent)),cta:document.querySelector('.hadal-cta').getBoundingClientRect().toJSON(),title:document.querySelector('#hadalTitle').getBoundingClientRect().toJSON(),paper:document.querySelector('.hadal-paper').getBoundingClientRect().toJSON(),paperSize:parseFloat(getComputedStyle(document.querySelector('.hadal-paper')).fontSize)};return v;})()");
if(survey.n!==survey.unique||survey.n!==survey.counts[0]||JSON.stringify(survey.statuses)!==JSON.stringify(survey.counts.slice(1))||JSON.stringify(survey.stages)!==JSON.stringify(survey.stageCounts)||survey.statuses.reduce((a,b)=>a+b,0)!==survey.n)throw Error("survey mismatch "+JSON.stringify(survey));
if(w<761&&(survey.cta.top>500||survey.cta.height<48||survey.title.top>200||survey.paperSize<14||survey.paper.bottom>survey.cta.top))throw Error("paper/CTA placement "+JSON.stringify(survey));
const row=await ev("(()=>{const D=document.querySelector('.descent-date').getBoundingClientRect(),R=document.querySelector('.descent-ledger').getBoundingClientRect(),C=document.querySelector('.hadal-counts').getBoundingClientRect();const cells=[...document.querySelectorAll('.hadal-counts div')].map(e=>{const box=e.getBoundingClientRect(),val=e.querySelector('dd').getBoundingClientRect(),label=e.querySelector('dt').getBoundingClientRect();return {left:box.left,right:box.right,width:box.width,all:val.left>=box.left-1&&val.right<=box.right+1&&label.left>=box.left-1&&label.right<=box.right+1}});return {rowTop:R.top,dateBottom:D.bottom,countsTop:C.top,countsWidth:C.width,rowWidth:R.width,cells,hero:document.querySelector('#hadalHero').getBoundingClientRect().height}})()");
if(row.cells.some(e=>!e.all||e.width<62)||row.cells.some((e,i)=>i>0&&e.left<row.cells[i-1].right-1)||(w<761&&(row.countsTop<row.dateBottom-1||row.countsWidth<row.rowWidth-2||row.rowTop>590)))throw Error("cover metrics overlap "+JSON.stringify(row));
checks.push({name:"cover metrics fit",w,row});
await ss("hero-"+w);
if(w===1440){
 await until("!document.querySelector('#descentMotion').disabled");
 await ev("document.querySelector('#descentMotion').click()");
 await until("document.querySelector('#descentMotion').getAttribute('aria-pressed')==='true' && document.querySelector('#hadalPhoto').style.transform!==''");
 await ev("document.querySelector('#descentMotion').click()");
 await until("document.querySelector('#descentMotion').getAttribute('aria-pressed')==='false' && document.querySelector('#hadalPhoto').style.transform===''");
 checks.push({name:"finite opt-in hero motion",w,ok:true});
}
if(w===1440){
 await ev("document.querySelector('#surveyChart svg').focus()");
 await send("Input.dispatchKeyEvent",{type:"keyDown",key:"End",code:"End",windowsVirtualKeyCode:35});
 await send("Input.dispatchKeyEvent",{type:"keyUp",key:"End",code:"End",windowsVirtualKeyCode:35});
}else{
 const mobileCounts=await ev("[...document.querySelectorAll('.survey-mobile-stage summary b')].map(e=>Number(e.textContent))");
 if(JSON.stringify(mobileCounts)!==JSON.stringify(survey.stageCounts))throw Error("mobile cohort mismatch");
 await ev("document.querySelector('.survey-mobile-stage[data-stage=\"2\"]').open=true");
 await ev("(()=>{const s=document.querySelector('.survey-mobile-stage[data-stage=\"2\"] select');s.selectedIndex=s.options.length-1;s.dispatchEvent(new Event('change',{bubbles:true}))})()");
 await ev("document.querySelector('#surveyMobile').scrollIntoView({block:'center'})");await pause(450);await ss("survey-open-"+w);
}
await until("document.querySelector('.survey-point.selected') && !document.querySelector('#surveyLink').hidden");
const selection=await ev("({id:document.querySelector('.survey-point.selected').dataset.id,url:new URL(document.querySelector('#surveyLink').href).searchParams.get('strategie')})");
if(selection.id!==selection.url)throw Error("survey link mismatch");
checks.push({name:"survey chapter",w,survey,selection});
await ev("document.querySelector('#surveyDetail').open=true");
 await ev("document.querySelector('.signature').scrollIntoView({block:'start'})");await pause(750);
 await ss("signature-"+w);
await ev("(()=>{const s=document.querySelector('#sonarFilter');s.value='stage:1';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
await until("document.querySelector('#stageHeading').textContent==='Simulation'");
const lens=await ev("({n:document.querySelectorAll('.sonar-rays line:not(.ray-muted)').length,expected:Number(document.querySelector('[data-n=simEver]').textContent)})");
if(lens.n!==lens.expected)throw Error("lens mismatch "+JSON.stringify(lens));
await ev("(()=>{const s=document.querySelector('#sonarFilter');s.value='out';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
const rejected=await ev("({n:document.querySelectorAll('.sonar-rays line:not(.ray-muted)').length,total:Number(document.querySelector('[data-n=out]').textContent)})");
if(rejected.n!==rejected.total)throw Error("rejection lens mismatch "+JSON.stringify(rejected));
await ev("(()=>{const s=document.querySelector('#sonarFilter');s.value='stage:0';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
if(w===1440){await ev("document.querySelector('#sonarSweep').click()");await until("document.querySelector('#sonarSweep').getAttribute('aria-pressed')==='true'");await pause(380);await ss("sweep-1440");await ev("document.querySelector('#sonarSweep').click()");await until("document.querySelector('#sonarSweep').getAttribute('aria-pressed')==='false'");}
await ev("document.querySelector('#sonarCompare').click()");
const comparison=await ev("(async()=>{const l=await (await fetch('paper/strategy_ledger.json')).json();const a=l.strategies.find(s=>Number.isFinite(s.d2Stats?.profitFactor)),b=l.strategies.find(s=>s.id!==a.id&&!s.d2Stats);const A=document.querySelector('#pairA'),B=document.querySelector('#pairB');A.value=a.id;B.value=b.id;B.dispatchEvent(new Event('change',{bubbles:true}));return {a:a.id,b:b.id,aPF:a.d1Stats?.profitFactor,bPF:b.d1Stats?.profitFactor,live:a.d2Stats.profitFactor}})()");
await until("document.querySelector('#pairResult table tbody tr:nth-child(5) td:nth-child(2)') && document.querySelectorAll('.sonar-pins .pin-tag').length===2");
if(w===1440){await ev("document.querySelector('.sounder').scrollIntoView({block:'center'})");await pause(400);await ss("comparison-pins-1440");}
const compared=await ev("({cells:[...document.querySelectorAll('#pairResult tbody tr:nth-child(5) td')].map(e=>e.textContent),ids:[...document.querySelectorAll('#pairResult thead a')].map(e=>new URL(e.href).searchParams.get('strategie'))})");
if(compared.cells[1]!=="ND"||compared.ids[0]!==comparison.a||compared.ids[1]!==comparison.b||compared.cells[0]!==comparison.live.toLocaleString("fr-FR",{maximumFractionDigits:2}))throw Error("comparison mismatch "+JSON.stringify({comparison,compared}));
await ev("document.querySelector('#comparison').scrollIntoView()");await pause(350);await ss("comparison-"+w);
await ev("document.querySelector('#compareClose').click();document.querySelector('.proof-section').scrollIntoView()");
if(w===1440)await ss("observed-proof-1440");
await ev("window.scrollTo(0,0)");
checks.push({name:"sonar lens and pair",w,lens,rejected,compared});

await ev("document.querySelector('#sonarChart svg').focus()");
await send("Input.dispatchKeyEvent",{type:"keyDown",key:"End",code:"End",windowsVirtualKeyCode:35});
await send("Input.dispatchKeyEvent",{type:"keyUp",key:"End",code:"End",windowsVirtualKeyCode:35});
await until("document.querySelector('#sonarChart svg').getAttribute('aria-valuenow') === document.querySelector('#sonarChart svg').getAttribute('aria-valuemax') && document.querySelector('.ray-focus')");
await ev("document.querySelector('#sonarChart svg').blur();document.querySelector('.sounder').scrollIntoView({block:'center'})");
if(w===1440)await ss("signature-ray-"+w);

}
if(name!=="signature")await ss(name+"-"+w);
checks.push({name,w,dimensions,errors:errors.slice(errCount)});
if(name==="signature"){
await ev("document.querySelector('#stageTabs button:nth-child(2)').click()");await until("document.querySelector('#stageHeading').textContent==='Simulation'");
const after=await ev("({scope:document.querySelector('#chartScope').textContent,n:document.querySelector('[data-n=simEver]').textContent})");if(!after.scope.includes(after.n))throw Error("wrong cohort "+JSON.stringify(after));
await ev("document.querySelector('#stageTabs button:nth-child(4)').click()");await until("document.querySelector('#atlas2d .chart-empty')");
await ev("document.querySelector('#stageTabs button:nth-child(1)').click()");
if(w===1440){
 await ev("document.querySelector('#enable3d').click()");await until("!document.querySelector('#sea').hidden || document.querySelector('#enable3d').textContent==='Vue 2D disponible'");
 const active=await ev("!document.querySelector('#sea').hidden");
 if(active){await ev("document.querySelector('#atlasOverview').scrollIntoView()");await pause(900);await ss("immersion-3d-1440");await ev("document.querySelector('#stageTabs button:nth-child(2)').click()");await pause(850);if(!await ev("(()=>{const a=document.querySelector('#atlasGrid').getBoundingClientRect();return [...document.querySelectorAll('#atlasLabels span:not([hidden])')].every(e=>{const r=e.getBoundingClientRect();return r.left>=a.left&&r.right<=a.right+1&&r.top>=a.top&&r.bottom<=a.bottom+1});})()"))throw Error("3D gate label clipping");await ss("immersion-3d-simulation-1440");await ev("document.querySelector('#enable3d').click()");}
 checks.push({name:"3D",active});
 await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
 await until("document.querySelector('#enable3d').disabled && document.querySelector('#sea').hidden && document.querySelector('#sonarSweep').disabled");
 await until("document.querySelector('#hadalPhoto').style.transform===''");
 await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
}
 const to=await ev("document.querySelector('#sonarLink').href"), sid=new URL(to).searchParams.get("strategie");
 await send("Page.navigate",{url:to}); await until("document.querySelectorAll('tbody tr.row').length===1 && document.querySelector('tbody tr.row').getAttribute('aria-expanded')==='true'");
 const target=await ev("document.querySelector('tbody tr.row').dataset.id"); if(target!==sid)throw Error("wrong strategy "+target+" / "+sid);
 if(w===1440)await ss("ledger-ray-1440");
 await ev("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Voir toute la base').click()");await until("document.querySelectorAll('tbody tr.row').length>1");
 checks.push({name:"sonar deep link",w,exact:true,reset:true});
}
if(name==="agents"){
 await ev("document.querySelector('#board tbody th button')?.click()");await until("document.querySelector('#board tbody th button[aria-expanded=true]')");await ss("agent-open-"+w);
 await ev("document.querySelector('#t-sources').click()");await until("!document.querySelector('#p-sources').hidden");
}
if(name==="terminal" && w<761){
 const measure=await ev("(()=>{const bar=document.querySelector('.ck-tools'),r=bar.getBoundingClientRect();return [...bar.querySelectorAll('.ck-asset-mobile,.ck-ranges button,.ck-layers button')].map(b=>{const x=b.getBoundingClientRect();return {text:b.textContent.slice(0,35),width:x.width,left:x.left>=r.left-1,right:x.right<=r.right+1,clipped:b.scrollWidth>b.clientWidth+1}})})()");
 if(measure.some(m=>!m.left||!m.right||m.clipped||m.width<24))throw Error("market controls clipped "+JSON.stringify(measure));
 await ev("(()=>{const s=document.querySelector('.ck-asset-mobile');s.value='ETH';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
 await until("document.querySelector('.ck-asset-mobile')?.value==='ETH'");
 await ev("Array.from(document.querySelectorAll('.ck-ranges button')).find(b=>b.textContent==='14 j').click()");
 await until("document.querySelector('.ck-ranges button[aria-pressed=true]')?.textContent==='14 j'");
 await ev("document.querySelector('.ck-layers button[aria-label=Actualités]').click()");
 await until("document.querySelector('.ck-layers button[aria-label=Actualités]')?.getAttribute('aria-pressed')==='false'");
 await ev("document.querySelector('.ck-tools').scrollIntoView({block:'center'})");await pause(700);await ss("market-controls-"+w);
 await ev("document.querySelector('.ck-layers button[aria-label=Actualités]').click()");
 await ev("Array.from(document.querySelectorAll('.ck-ranges button')).find(b=>b.textContent==='7 j').click()");
 await ev("(()=>{const s=document.querySelector('.ck-asset-mobile');s.value='BTC';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
 await until("document.querySelector('.ck-asset-mobile')?.value==='BTC'");await ev("window.scrollTo(0,0)");checks.push({name:"market controls",w,measure});
}
if(name==="terminal" && w===390){await until("document.querySelector(\'#sectionPicker\').options.length>2");await ev("(()=>{const p=document.querySelector(\'#sectionPicker\');p.value=\'1\';p.dispatchEvent(new Event(\'change\', {bubbles:true}));return true;})()");await pause(900);const target=await ev("({active:document.querySelector(\'#sections button[aria-current]\')?.textContent,index:document.querySelector(\'#sectionPicker\').selectedIndex,y:scrollY})");if(target.y<100)throw Error("picker did not scroll "+JSON.stringify(target));checks.push({name:"section picker",...target});await ev("window.scrollTo(0,0)");await pause(500);await ev("document.querySelector('.dock button').click()");await until("document.querySelector('#pageMenu').open");await ss("menu-"+w);await ev("document.querySelector('.menu-close').click()");}
}
}
// A genuine emulated touch event, not only responsive desktop viewport dimensions.
await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
await send("Page.navigate",{url:url+"/vitrine.html"});
await until("document.querySelectorAll('.survey-point').length && document.querySelector('#sonarSweep').disabled");
await ev("document.querySelector('#surveyMobile').scrollIntoView({block:'center'})");await pause(550);
const surveyTouch=await ev("(()=>{const r=document.querySelector('.survey-mobile-stage[data-stage=\"1\"] summary').getBoundingClientRect();return {x:r.left+r.width*.5,y:r.top+r.height*.5}})()");
await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[surveyTouch]});await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
await until("document.querySelector('.survey-mobile-stage[data-stage=\"1\"]').open");
await ev("(()=>{const s=document.querySelector('.survey-mobile-stage[data-stage=\"1\"] select');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))})()");
await until("document.querySelector('.survey-point.selected') && !document.querySelector('#surveyLink').hidden");
checks.push({name:"emulated touch survey",selected:await ev("document.querySelector('#surveyRead').textContent")});
await ev("document.querySelector('#surveyDetail').open=true");
await ev("document.querySelector('#sonarChart').scrollIntoView({block:'center'})");await pause(750);
const rayPoint=await ev("(()=>{const s=document.querySelector('#sonarChart svg'),r=s.getBoundingClientRect();return {x:r.left+r.width*.5,y:r.top+r.height*.22}})()");
await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[rayPoint]});await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
await until("document.querySelector('.ray-focus') && !document.querySelector('#sonarLink').hidden");
checks.push({name:"emulated touch ray",selected:await ev("document.querySelector('#sonarRead').textContent"),reduced:true});await ss("signature-touch-390");
await send("Page.navigate",{url:url+"/index.html#cockpit"});
await until("document.querySelector('.ck-asset-mobile') && document.querySelector('.ck-ranges button')");
await ev("document.querySelector('.ck-tools').scrollIntoView({block:'center'})");await pause(400);
const rangePoint=await ev("(()=>{const b=[...document.querySelectorAll('.ck-ranges button')].find(e=>e.textContent==='14 j'),r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[rangePoint]});await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
await until("document.querySelector('.ck-ranges button[aria-pressed=true]')?.textContent==='14 j'");
checks.push({name:"emulated touch market",period:"14 j",height:await ev("document.querySelector('.ck-ranges button').getBoundingClientRect().height")});
await ss("market-touch-390");
await send("Network.setBlockedURLs",{urls:["https://*","*strategy_ledger.json*"]});
await send("Page.navigate",{url:url+"/vitrine.html"});
await until("document.querySelector('#sonarChart').textContent==='Registre indisponible' && document.querySelector('#surveyChart').textContent==='Registre indisponible' && document.querySelector('#surveyDate').textContent==='ND' && document.querySelector('#surveyMobile').textContent==='Registre indisponible'");
if(!await ev("document.querySelector('#sonarCompare').disabled && document.querySelector('#sonarFilter').disabled && document.querySelector('#sonarSweep').disabled && [...document.querySelectorAll('[data-n]')].every(e=>e.textContent==='ND')"))throw Error("missing ledger fail-open");
checks.push({name:"missing ledger",allND:true,controlsDisabled:true});
await fs.writeFile(path.join(out,"qa.json"),JSON.stringify({checks,errors},null,2));
console.log(JSON.stringify({checks,errors},null,2));
}finally{ws.close();server.close();edge.kill();}
