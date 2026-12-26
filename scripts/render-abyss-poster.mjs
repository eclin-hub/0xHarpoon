
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url)),pub=path.join(root,"public"),out=path.join(root,"docs","ui-refonte","abyss");await fs.mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{try{
 const name=new URL(req.url,"http://127.0.0.1").pathname;
 if(name==="/preview.html"){res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;background:#021019}canvas{display:block;width:100vw;height:100vh}</style><canvas id="art"></canvas><script type="module">import {createAbyss} from "/abyss-scene.js"; window.art=createAbyss(document.querySelector("#art"),{portrait:innerWidth<1000});window.art.resize(innerWidth,innerHeight);window.plateReady=await window.art.ready;window.art.render(3,.0);window.ready=true;</script>');return;}
 const file=path.resolve(pub,"."+name);if(!file.startsWith(pub+path.sep))throw Error("path");const b=await fs.readFile(file);res.writeHead(200,{"content-type":name.endsWith(".webp")?"image/webp":"application/javascript"});res.end(b);
 } catch{if(!res.headersSent)res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const url="http://127.0.0.1:"+server.address().port;
const profile=await fs.mkdtemp(path.join(os.tmpdir(),"harpoon-abyss-edge-"));
const edge=spawn(process.env.EDGE_EXE||String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`,["--headless=new","--disable-extensions","--no-first-run","--disable-background-networking","--remote-debugging-port=0","--enable-unsafe-swiftshader","--use-angle=swiftshader","--user-data-dir="+profile,"about:blank"],{windowsHide:true,stdio:"ignore"});
const pause=ms=>new Promise(r=>setTimeout(r,ms));let port;for(let i=0;i<100;i++){try{port=+(await fs.readFile(path.join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0];break}catch{await pause(100);}}
if(!port)throw Error("No devtools port");const list=await (await fetch("http://127.0.0.1:"+port+"/json")).json();const ws=new WebSocket(list.find(x=>x.type==="page").webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener("open",r,{once:true});ws.addEventListener("error",j,{once:true})});
let id=0;const pending=new Map(),errors=[];ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}else if(m.method==="Runtime.exceptionThrown")errors.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);else if(m.method==="Log.entryAdded"&&m.params.entry.level==="error")errors.push(m.params.entry.text);};
const send=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
const ev=async expression=>{const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const until=async expr=>{for(let i=0;i<100;i++){try{if(await ev(expr))return}catch{}await pause(100);}throw Error("timeout "+expr+" "+errors.join("\n"));};
try{
 await send("Runtime.enable");await send("Page.enable");await send("Log.enable");
 for(const [name,w,h] of [["wide",1540,730],["portrait",780,600]]){
   await send("Emulation.setDeviceMetricsOverride",{width:w,height:h,deviceScaleFactor:1,mobile:false});
   await send("Page.navigate",{url:url+"/preview.html"});await until("window.ready");if(!await ev("window.plateReady"))throw Error("plate failed to load");
   const data=await ev("(()=>{art.render(3,0);return {url:document.querySelector('#art').toDataURL('image/webp',.94),info:art.info}})()");
   if(!data.url.startsWith("data:image/webp"))throw Error("webp unavailable");
   await fs.writeFile(path.join(pub,"media","abyss-"+name+".webp"),Buffer.from(data.url.split(",")[1],"base64"));
   const img=await send("Page.captureScreenshot",{format:"png",fromSurface:true});await fs.writeFile(path.join(out,"art-"+name+".png"),Buffer.from(img.data,"base64"));
   console.log(name,data.info);
 }
 console.log("errors",errors);
}finally{ws.close();server.close();edge.kill();}
