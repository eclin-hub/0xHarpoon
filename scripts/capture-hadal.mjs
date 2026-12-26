
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url)), site=path.join(root,"site");
const out=path.join(root,"docs","ui-refonte","hadal"); await fs.mkdir(out,{recursive:true});
const types={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".woff2":"font/woff2",".svg":"image/svg+xml",".webp":"image/webp"};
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

try{
 await send("Page.enable");await send("Runtime.enable");await send("Network.enable");await send("Network.setBlockedURLs",{urls:["https://*"]});
 await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
 for(const w of [360,390,1440]){
  await send("Emulation.setDeviceMetricsOverride",{width:w,height:w===1440?1000:844,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate",{url:url+"/vitrine.html"});
  await until("document.querySelector('#hadalPhoto').naturalWidth>0 && document.querySelector('[data-n=total]').textContent!=='ND'");
  await ev("document.fonts.ready.then(()=>true)");
  await until("document.querySelectorAll('.survey-point').length>0");
  await ss("hero-"+w);
  await ev("document.querySelector('.hadal-survey').scrollIntoView({block:'center'})");await pause(450);await ss("survey-"+w);
 }
 console.log("errors",errors);
}finally{ws.close();server.close();edge.kill();}
