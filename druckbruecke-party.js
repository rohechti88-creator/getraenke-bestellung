/* Party-Druckbrücke (Getränke-Bestellung Louis & Nico)
   Gleiche Technik wie die CaSa Druck-Brücke (tools/druckbruecke.js im CaSa Hub):
   Bons gehen als ESC/POS an Port 9100 des Epson-Bondruckers.
   Zusätzlich liefert sie die Bestellseite aus, damit das iPad sie über das Netzwerkkabel öffnen kann:
     iPad: http://<IP dieses Macs>:9181   (im Mondo-Netz: http://192.168.0.10:9181)
   Start: node druckbruecke-party.js   (oder Doppelklick auf „Party-Druckbrücke starten“) */
const http=require("http"),net=require("net"),os=require("os"),fs=require("fs"),path=require("path");
const PORT=+process.env.PORT||9181,HOST=process.env.HOST||"0.0.0.0",DIR=__dirname;
const lan=ip=>/^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(ip);
const log=(...a)=>console.log(new Date().toLocaleTimeString("de-DE"),...a);
function send(res,code,obj){res.writeHead(code,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});res.end(JSON.stringify(obj))}
function myIps(){return Object.values(os.networkInterfaces()).flat().filter(i=>i&&i.family==="IPv4"&&!i.internal).map(i=>i.address)}

/* Drucker im Netz suchen (Port 9100), wie bei der CaSa Druck-Brücke */
function probe(ip,port,ms){return new Promise(r=>{const s=net.connect({host:ip,port});let d=false;const fin=ok=>{if(d)return;d=true;s.destroy();r(ok)};
  s.setTimeout(ms,()=>fin(false));s.on("connect",()=>fin(true));s.on("error",()=>fin(false))})}
async function scan(){const nets=new Set(myIps().filter(lan).map(a=>a.split(".").slice(0,3).join(".")));
  const ips=[];nets.forEach(n=>{for(let h=1;h<255;h++)ips.push(n+"."+h)});const found=[];let k=0;
  await Promise.all(Array.from({length:96},async()=>{while(k<ips.length){const ip=ips[k++];if(await probe(ip,9100,600))found.push(ip)}}));
  return {nets:[...nets],found:found.sort((a,b)=>+a.split(".")[3]-+b.split(".")[3])}}

/* Bons nacheinander drucken, nie zwei gleichzeitig */
let LOCK=Promise.resolve();
function printNet(ip,port,data){const run=LOCK.then(()=>new Promise((ok,bad)=>{let done=false;const fin=e=>{if(done)return;done=true;e?bad(e):ok()};
  const s=net.connect({host:ip,port},()=>s.end(data));
  s.setTimeout(8000,()=>s.destroy(new Error("Drucker antwortet nicht")));
  s.on("error",e=>fin(e));s.on("close",()=>fin())}));LOCK=run.catch(()=>{});return run}

const TYPES={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".png":"image/png",".json":"application/json"};
http.createServer((req,res)=>{
  res.setHeader("Access-Control-Allow-Origin","*");
  res.setHeader("Access-Control-Allow-Headers","Content-Type");
  res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Private-Network","true");
  if(req.method==="OPTIONS"){res.writeHead(204);return res.end()}
  const url=decodeURIComponent(req.url.split("?")[0]);
  if(req.method==="GET"&&url==="/bridge")return send(res,200,{ok:true,name:"Party-Druckbrücke",version:1});
  if(req.method==="GET"&&url==="/scan"){log("Suche Drucker im Netz …");return scan().then(r=>{log("Gefunden:",r.found.join(", ")||"keine");send(res,200,{ok:true,...r})},e=>send(res,500,{ok:false,error:e.message}))}
  if(req.method==="POST"&&url==="/print"){
    let body="";req.on("data",c=>{body+=c;if(body.length>1e6)req.destroy()});
    req.on("end",async()=>{let j;try{j=JSON.parse(body)}catch(e){return send(res,400,{ok:false,error:"Kein gültiger Auftrag"})}
      const ip=String(j.ip||"").trim(),port=+j.port||9100,data=Buffer.from(String(j.data||""),"base64");
      if(!lan(ip))return send(res,400,{ok:false,error:"Drucker-IP muss im eigenen Netz liegen"});
      try{await printNet(ip,port,data);log("Bon an",ip+":"+port,(j.note||"")+"",data.length,"Bytes");send(res,200,{ok:true})}
      catch(e){log("Fehler:",e.message);send(res,502,{ok:false,error:e.message})}});return}
  if(req.method!=="GET")return send(res,404,{ok:false});
  /* Bestellseite ausliefern */
  const file=url==="/"?"index.html":path.basename(url);
  if(!/^(index\.html|sw\.js)$/.test(file))return send(res,404,{ok:false});
  fs.readFile(path.join(DIR,file),(e,buf)=>{if(e){res.writeHead(404);return res.end("Datei fehlt: "+file)}
    res.writeHead(200,{"Content-Type":TYPES[path.extname(file)]||"application/octet-stream","Cache-Control":"no-cache"});res.end(buf)});
}).listen(PORT,HOST,()=>{
  console.log("\nParty-Druckbrücke läuft.");
  console.log("Bestellseite auf diesem Mac:  http://localhost:"+PORT);
  myIps().filter(lan).forEach(a=>console.log("Bestellseite auf dem iPad:    http://"+a+":"+PORT));
  console.log("Dieses Fenster offen lassen, solange bestellt wird.\n")})
 .on("error",e=>{console.log(e.code==="EADDRINUSE"?"Die Party-Druckbrücke läuft schon (Port "+PORT+" belegt).":"Fehler: "+e.message)});
