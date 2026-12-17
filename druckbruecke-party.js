/* Party-Druckbrücke (Getränke-Bestellung Louis & Nico)
   Gleiche Technik wie die CaSa Druck-Brücke: Bons gehen als ESC/POS an Port 9100 des Epson-Bondruckers.
   - liefert die Bestellseite ans iPad aus:  http://<IP dieses Macs>:9181
   - vergibt die Nummern und führt die Top 5 des Tages (für iPad und Handys gemeinsam)
   - nimmt Handy-Bestellungen über den QR-Code an (über ntfy.sh, Thema aus TOPIC bzw. party-config.json)
   Start: TOPIC=<geheimes-thema> node druckbruecke-party.js   (oder Doppelklick auf „Party-Druckbrücke starten“) */
const http=require("http"),https=require("https"),net=require("net"),os=require("os"),fs=require("fs"),path=require("path");
const PORT=+process.env.PORT||9181,HOST=process.env.HOST||"0.0.0.0",DIR=__dirname,CFG_FILE=path.join(DIR,"party-config.json");
const lan=ip=>/^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(ip);
const log=(...a)=>console.log(new Date().toLocaleTimeString("de-DE"),...a);
function send(res,code,obj){res.writeHead(code,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});res.end(JSON.stringify(obj))}
function myIps(){return Object.values(os.networkInterfaces()).flat().filter(i=>i&&i.family==="IPv4"&&!i.internal).map(i=>i.address)}

/* ---------- Einstellungen, Nummern, Tagesstatistik (Tag läuft von 6 bis 6 Uhr) ---------- */
let CFG={printerIp:"192.168.0.129",topic:"",num:0,day:"",stats:{},people:{},lastId:""};
try{Object.assign(CFG,JSON.parse(fs.readFileSync(CFG_FILE,"utf8")))}catch(e){}
if(process.env.TOPIC)CFG.topic=process.env.TOPIC.trim();
if(process.env.PRINTER)CFG.printerIp=process.env.PRINTER.trim();
const save=()=>{try{fs.writeFileSync(CFG_FILE,JSON.stringify(CFG,null,1))}catch(e){log("Konnte Einstellungen nicht speichern:",e.message)}};
function dayKey(){const d=new Date(Date.now()-6*3600e3);return d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate()}
function stats(){if(CFG.day!==dayKey()){CFG.day=dayKey();CFG.stats={};CFG.people={}}if(!CFG.people)CFG.people={};return CFG.stats}
/* Promille-Schätzung pro Name: Gramm Alkohol (Standardwerte), Widmark mit 75 kg und r = 0,6, Abbau 0,15 ‰ pro Stunde */
const GR={"Pils vom Fass 0,25 l":9.6,"Pils vom Fass 0,5 l":19.2,"Radler":6.6,"Aperol Spritz":13.2,"Weißwein trocken":19.2,"Weißwein süß & fruchtig":16,"Weißweinschorle":12,"Rotwein Merlot trocken":20.8,"Shot":5.6};
const grams=n=>GR[n]!=null?GR[n]:(/vodka|wodka|bacardi|rum|gin|whisk/i.test(n)?10.5:0);
function pmCalc(d,now){let pm=0,last=null;d.forEach(([t,g])=>{if(last!=null)pm=Math.max(0,pm-.15*(t-last)/3600e3);pm+=g/45;last=t});if(last!=null)pm=Math.max(0,pm-.15*(now-last)/3600e3);return Math.round(pm*100)/100}
const nkey=n=>n.toLowerCase().replace(/\s+/g," ").trim();
function sauf(names){const P=CFG.people,now=Date.now(),all=Object.values(P).map(p=>[p.name,pmCalc(p.d,now)]).filter(e=>e[1]>0).sort((a,b)=>b[1]-a[1]);
  const mine=[...new Set((names||[]).map(nkey))].map(k=>P[k]).filter(Boolean).map(p=>({name:p.name,pm:pmCalc(p.d,now),before:pmCalc(p.d.filter(x=>x[0]<p.last),p.last),rank:all.findIndex(e=>e[0]===p.name)+1}));return {top:all.slice(0,5),mine}}
/* Wer hat welches Glas? who = Namen pro Glas; ohne who zählt alles für den Besteller */
function attrib(items,name,anon){const m={};items.forEach(i=>{const g=grams(i.n);if(i.who&&i.who.length)i.who.forEach(w=>{const k=nkey(w);(m[k]=m[k]||{name:w,g:0}).g+=g});else if(!anon&&name&&g>0){const k=nkey(name);(m[k]=m[k]||{name,g:0}).g+=g*i.q}});return m}

/* ---------- Bon als ESC/POS (Codepage 858 für Umlaute und €) ---------- */
const CP858={"ä":0x84,"ö":0x94,"ü":0x81,"Ä":0x8E,"Ö":0x99,"Ü":0x9A,"ß":0xE1,"€":0xD5,"é":0x82,"è":0x8A,"à":0x85,"–":0x2D,"„":0x22,"“":0x22,"”":0x22,"’":0x27,"×":0x78};
function bon(o,test){const b=[0x1B,0x40,0x1B,0x74,19];
  const line=(s,{a=1,bold=0,sz=0}={})=>{b.push(0x1B,0x61,a,0x1B,0x45,bold,0x1D,0x21,sz);for(const ch of String(s)){const c=ch.charCodeAt(0);b.push(c<128?c:(CP858[ch]!=null?CP858[ch]:0x3F))}b.push(0x0A)};
  const wrap=(s,w)=>{const out=[];let cur="";String(s).split(/\s+/).forEach(wd=>{if(!cur)cur=wd;else if((cur+" "+wd).length<=w)cur+=" "+wd;else{out.push(cur);cur="   "+wd}});if(cur)out.push(cur);return out};
  if(test){line("TESTDRUCK",{bold:1,sz:0x11});line("Party-Druckbrücke ok");line("Umlaute: ä ö ü ß €")}
  else{line(o.src==="handy"?"HANDY-BESTELLUNG":"NUMMER",{bold:1});line(String(o.num),{bold:1,sz:0x55});
    if(o.name)wrap(o.name,21).forEach(l=>line(l,{bold:1,sz:0x11}));
    line("-".repeat(42),{a:0});
    o.items.forEach(i=>{wrap(i.q+"x "+i.n,21).forEach(l=>line(l,{a:0,bold:1,sz:0x11}));if(i.who&&i.who.length)wrap("   "+i.who.join(", "),42).forEach(l=>line(l,{a:0,bold:1}))});
    if(o.note){line("-".repeat(42),{a:0});wrap("Hinweis: "+o.note,21).forEach(l=>line(l,{a:0,bold:1,sz:0x11}))}
    line("-".repeat(42),{a:0});line(new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})+" Uhr",{a:1})}
  b.push(0x1D,0x21,0,0x1B,0x45,0,0x1B,0x61,0,0x1B,0x64,4,0x1D,0x56,66,0);return Buffer.from(b)}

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
  if(!lan(ip))return bad(new Error("Drucker-IP muss im eigenen Netz liegen"));
  const s=net.connect({host:ip,port},()=>s.end(data));
  s.setTimeout(8000,()=>s.destroy(new Error("Drucker antwortet nicht")));
  s.on("error",e=>fin(e));s.on("close",()=>fin())}));LOCK=run.catch(()=>{});return run}

/* ---------- Eine Bestellung: Nummer vergeben, zählen, drucken ---------- */
const cs=(v,n)=>String(v||"").replace(/[\u0000-\u001f]/g,"").slice(0,n).trim();
function clean(o){const items=(Array.isArray(o.items)?o.items:[]).slice(0,20).map(i=>{const x={n:cs(i&&i.n,40),q:Math.max(1,Math.min(9,parseInt(i&&i.q,10)||1))};
    const w=Array.isArray(i&&i.who)?i.who.slice(0,x.q).map(v=>cs(v,20)).filter(Boolean):[];if(w.length)x.who=w;return x}).filter(i=>i.n);
  return {items,anon:!!o.anon,nobon:!!o.nobon,name:String(o.name||"").replace(/[\u0000-\u001f]/g,"").slice(0,20).trim(),note:String(o.note||"").replace(/[\u0000-\u001f]/g," ").slice(0,80).trim()}}
async function order(o,src){const c=clean(o);if(!c.items.length)return {ok:false,error:"Keine Getränke"};
  let num=null;if(!c.nobon){CFG.num=CFG.num>=999?1:CFG.num+1;num=CFG.num}
  const st=stats(),prev=Object.assign({},st);c.items.forEach(i=>st[i.n]=(st[i.n]||0)+i.q);
  const m=attrib(c.items,c.name,c.anon),t=Date.now();Object.entries(m).forEach(([k,v])=>{const p=CFG.people[k]||(CFG.people[k]={name:v.name,d:[]});p.last=t;if(v.g>0)p.d.push([t,Math.round(v.g*10)/10])});
  save();
  let printed=true,error="";
  if(c.nobon)log("Nachgetragen (kein Bon):",c.items.map(i=>i.q+"x "+i.n+(i.who?" ("+i.who.join(", ")+")":"")).join(", "));
  else try{await printNet(CFG.printerIp,9100,bon({num,name:c.name,note:c.note,items:c.items,src}));log("Bon Nr.",num,src==="handy"?"(Handy, "+(c.name||"ohne Name")+")":"(iPad)",c.items.map(i=>i.q+"x "+i.n).join(", "))}
  catch(e){printed=false;error=e.message;log("Druckfehler Nr.",num+":",e.message)}
  return {ok:true,num,prev,now:Object.assign({},st),printed,error,name:c.name,note:c.note,items:c.items,sauf:sauf(Object.values(m).map(v=>v.name))}}
/* Liste der Bestellungen für Theken-Geräte im eigenen WLAN (ohne Internet) */
let FEED=[],SEQ=0;
function feedLocal(r,src){FEED.push({seq:++SEQ,num:r.num,name:r.name,note:r.note,items:r.items,src,t:Date.now()});if(FEED.length>300)FEED.shift()}
/* Jede Bestellung auch an die Theken-Geräte melden (Code-Anmeldung), mit Nummer, Name und Hinweis */
function feed(r,src,id){if(r.num!=null)feedLocal(r,src);if(!CFG.topic)return;const t=top5(r);reply({id,ok:true,num:r.num,name:r.name,note:r.note,items:r.items,src,t:Date.now(),top:t.top,prev:t.prev,printed:r.printed,sauf:r.sauf})}
function top5(r){const top=Object.entries(r.now).sort((a,b)=>b[1]-a[1]).slice(0,5);return {top,prev:Object.fromEntries(top.map(([n])=>[n,r.prev[n]||0]))}}

/* ---------- Handy-Bestellungen über ntfy.sh ---------- */
const NTFY=process.env.NTFY_URL||"https://ntfy.sh/",NH=NTFY.startsWith("https")?https:http;
const seen=new Set();let replies=[],flushT=null,lastMsg=0;
function ntfyPost(topic,body){return new Promise(ok=>{const req=NH.request(NTFY+encodeURIComponent(topic),{method:"POST",headers:{"Content-Type":"text/plain; charset=utf-8"},timeout:10000},res=>{res.resume();res.on("end",()=>ok(res.statusCode))});
  req.on("error",e=>{log("Antwort an Handys fehlgeschlagen:",e.message);ok(0)});req.on("timeout",()=>req.destroy(new Error("Zeitüberschreitung")));req.end(body)})}
function flush(){flushT=null;if(!replies.length)return;const batch=[];let size=10;
  while(replies.length&&size+JSON.stringify(replies[0]).length<3800){const r=replies.shift();size+=JSON.stringify(r).length+1;batch.push(r)}
  ntfyPost(CFG.topic+"-r",JSON.stringify({r:batch})).then(code=>{if(code===429){log("ntfy bremst (zu viele Antworten), versuche gleich nochmal");replies=batch.concat(replies)}if(replies.length&&!flushT)flushT=setTimeout(flush,code===429?10000:1500)})}
function reply(r){replies.push(r);if(!flushT)flushT=setTimeout(flush,1200)}
async function onMessage(m){if(m.event!=="message")return;lastMsg=Date.now();CFG.lastId=m.id;
  let o;try{o=JSON.parse(m.message)}catch(e){return}
  if(!o||!o.id||seen.has(o.id))return;seen.add(o.id);if(seen.size>2000)seen.delete(seen.values().next().value);
  if(Math.abs(Date.now()-(+o.ts||0))>10*60e3){log("Alte Handy-Bestellung übersprungen");return}
  const r=await order(o,"handy");if(!r.ok)return reply({id:o.id,ok:false,error:r.error});
  feed(r,"handy",o.id)}
let alive=0,LREQ=null,again=null;
function relisten(ms,why){if(again)return;if(why)log(why);again=setTimeout(()=>{again=null;listen()},ms)}
function listen(){if(!CFG.topic){log("Kein Thema für Handy-Bestellungen eingestellt (TOPIC). Nur iPad-Bestellungen.");return}
  if(LREQ)try{LREQ.destroy()}catch(e){}
  const since=CFG.lastId?"&since="+encodeURIComponent(CFG.lastId):"";let buf="";alive=Date.now();
  const req=LREQ=NH.get(NTFY+encodeURIComponent(CFG.topic)+"/json?x=1"+since,res=>{
    if(res.statusCode!==200){res.resume();return relisten(res.statusCode===429?20000:5000,"Handy-Empfang: ntfy antwortet "+res.statusCode)}
    log("Handy-Bestellungen: verbunden");
    res.setEncoding("utf8");res.on("data",d=>{alive=Date.now();buf+=d;let i;while((i=buf.indexOf("\n"))>=0){const l=buf.slice(0,i).trim();buf=buf.slice(i+1);if(l)try{const m=JSON.parse(l);lastMsg=Date.now();onMessage(m)}catch(e){}}});
    res.on("close",()=>relisten(2000,"Handy-Empfang getrennt, verbinde neu …"))});
  req.on("error",e=>relisten(10000,"Handy-Empfang: kein Internet? ("+e.message+") Neuer Versuch in 10 s"))}
/* ntfy schickt regelmäßig ein Lebenszeichen; kommt 2 Minuten lang nichts, Verbindung neu aufbauen */
setInterval(()=>{if(CFG.topic&&Date.now()-alive>120000)relisten(0,"Handy-Empfang hängt, verbinde neu …")},30000);

/* ---------- Webserver für iPad ---------- */
const TYPES={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8"};
function body(req){return new Promise(ok=>{let b="";req.on("data",c=>{b+=c;if(b.length>1e6)req.destroy()});req.on("end",()=>{try{ok(JSON.parse(b))}catch(e){ok(null)}})})}
http.createServer(async(req,res)=>{
  res.setHeader("Access-Control-Allow-Origin","*");
  res.setHeader("Access-Control-Allow-Headers","Content-Type");
  res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Private-Network","true");
  if(req.method==="OPTIONS"){res.writeHead(204);return res.end()}
  const url=decodeURIComponent(req.url.split("?")[0]);
  if(req.method==="GET"&&url==="/bridge")return send(res,200,{ok:true,name:"Party-Druckbrücke",version:2,central:true});
  if(req.method==="GET"&&url==="/state")return send(res,200,{ok:true,printerIp:CFG.printerIp,next:CFG.num>=999?1:CFG.num+1,stats:stats(),names:Object.values(CFG.people).map(p=>p.name),sauf:sauf([]).top,handy:!!CFG.topic,handyOnline:Date.now()-lastMsg<90000});
  if(req.method==="GET"&&url==="/orders"){const after=+(new URL(req.url,"http://x").searchParams.get("after")||0);return send(res,200,{ok:true,seq:SEQ,orders:FEED.filter(o=>o.seq>after)})}
  if(req.method==="GET"&&url==="/scan"){log("Suche Drucker im Netz …");return scan().then(r=>{log("Gefunden:",r.found.join(", ")||"keine");send(res,200,{ok:true,...r})},e=>send(res,500,{ok:false,error:e.message}))}
  if(req.method==="POST"&&url==="/order"){const j=await body(req);if(!j)return send(res,400,{ok:false,error:"Kein gültiger Auftrag"});const src=j.src==="handy"?"handy":"ipad";const r=await order(j,src);if(r.ok)feed(r,src);return send(res,200,r)}
  if(req.method==="POST"&&url==="/config"){const j=await body(req)||{};
    if(j.printerIp&&lan(String(j.printerIp).trim()))CFG.printerIp=String(j.printerIp).trim();
    if(j.next>=1&&j.next<=999)CFG.num=(+j.next)-1;
    if(j.resetStats){CFG.day=dayKey();CFG.stats={};CFG.people={}}
    save();
    if(j.test){try{await printNet(CFG.printerIp,9100,bon(null,true));log("Testdruck an",CFG.printerIp);return send(res,200,{ok:true})}catch(e){return send(res,502,{ok:false,error:e.message})}}
    return send(res,200,{ok:true})}
  if(req.method==="POST"&&url==="/print"){const j=await body(req);if(!j)return send(res,400,{ok:false,error:"Kein gültiger Auftrag"});
    try{await printNet(String(j.ip||CFG.printerIp).trim(),+j.port||9100,Buffer.from(String(j.data||""),"base64"));send(res,200,{ok:true})}catch(e){send(res,502,{ok:false,error:e.message})}return}
  if(req.method!=="GET")return send(res,404,{ok:false});
  const file=url==="/"?"index.html":path.basename(url);
  if(!/^(index\.html|sw\.js)$/.test(file))return send(res,404,{ok:false});
  fs.readFile(path.join(DIR,file),(e,buf)=>{if(e){res.writeHead(404);return res.end("Datei fehlt: "+file)}
    res.writeHead(200,{"Content-Type":TYPES[path.extname(file)]||"application/octet-stream","Cache-Control":"no-cache"});res.end(buf)});
}).listen(PORT,HOST,()=>{
  console.log("\nParty-Druckbrücke läuft. Drucker: "+CFG.printerIp);
  console.log("Bestellseite auf diesem Mac:  http://localhost:"+PORT);
  myIps().filter(lan).forEach(a=>console.log("Bestellseite auf dem iPad:    http://"+a+":"+PORT));
  console.log(CFG.topic?"Handy-Bestellungen per QR-Code: an (Mac braucht Internet, z. B. WLAN oder Hotspot)":"Handy-Bestellungen: aus");
  console.log("Dieses Fenster offen lassen, solange bestellt wird.\n");listen()})
 .on("error",e=>{console.log(e.code==="EADDRINUSE"?"Die Party-Druckbrücke läuft schon (Port "+PORT+" belegt).":"Fehler: "+e.message)});
