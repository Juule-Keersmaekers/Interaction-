'use strict';
const express=require('express');
const http=require('http');
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const {WebSocketServer}=require('ws');
const app=express();
const PORT=process.env.PORT||3000;
const ADMIN_KEY=process.env.ADMIN_KEY;
const TIME_ZONE=process.env.MEADOW_TIME_ZONE||'Europe/Brussels';
const FILE=path.join(__dirname,'insects.json');
const PRINT_FILE=path.join(__dirname,'print-jobs.json');
const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const dayKey=(t=Date.now())=>{const p=Object.fromEntries(dayFmt.formatToParts(new Date(t)).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`};
function load(file){try{const x=JSON.parse(fs.readFileSync(file,'utf8'));return Array.isArray(x)?x:[]}catch{return []}}
let items=load(FILE),jobs=load(PRINT_FILE),nextId=Math.max(0,...items.map(x=>Number(x.id)||0),...jobs.map(x=>Number(x.id)||0))+1;
let currentDay=dayKey();
let saveTimer;
function save(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>{fs.writeFile(FILE,JSON.stringify(items),e=>e&&console.error(e));fs.writeFile(PRINT_FILE,JSON.stringify(jobs),e=>e&&console.error(e))},150)}
const server=http.createServer(app);
const wss=new WebSocketServer({server,maxPayload:2100000});
const send=(ws,msg)=>{if(ws.readyState===1)ws.send(JSON.stringify(msg))};
const broadcast=msg=>wss.clients.forEach(ws=>send(ws,msg));
function resetDay(){const d=dayKey();if(d!==currentDay){currentDay=d;items=[];broadcast({type:'clear'});save()}}
items=items.filter(x=>x.ts&&dayKey(x.ts)===currentDay);save();
setInterval(resetDay,1000).unref();
// Printbalie met wachtwoord zodra STAFF_PASSWORD is ingesteld (lokaal mag het leeg blijven).
function staffAuth(req,res,next){
 const pass=process.env.STAFF_PASSWORD;
 if(!pass)return next();
 const given=Buffer.from((req.headers.authorization||'').replace(/^Basic /,''),'base64').toString();
 if(given.slice(given.indexOf(':')+1)===pass)return next();
 res.set('WWW-Authenticate','Basic realm="Medewerkers"').status(401).send('Wachtwoord nodig');
}
app.get('/',(_,res)=>res.sendFile(path.join(__dirname,'index.html')));
app.get('/style.css',(_,res)=>res.sendFile(path.join(__dirname,'style.css')));
app.get('/grasveld.jpg',(_,res)=>res.sendFile(path.join(__dirname,'grasveld.jpg')));
app.get('/medewerkers',staffAuth,(_,res)=>res.sendFile(path.join(__dirname,'medewerkers.html')));
app.get('/api/print-jobs',staffAuth,(_,res)=>res.json(jobs.map(({img,...rest})=>rest)));
app.get('/api/print-jobs/:id/image',staffAuth,(req,res)=>{const j=jobs.find(x=>x.id===req.params.id);if(!j)return res.sendStatus(404);res.type('png').send(Buffer.from(j.img.split(',')[1],'base64'))});
app.post('/api/print-jobs/:id/printed',staffAuth,(req,res)=>{const j=jobs.find(x=>x.id===req.params.id);if(!j)return res.sendStatus(404);j.status='afgedrukt';j.printedAt=Date.now();save();res.json({ok:true})});
app.post('/api/print-jobs/:id/pending',staffAuth,(req,res)=>{const j=jobs.find(x=>x.id===req.params.id);if(!j)return res.sendStatus(404);j.status='wacht';delete j.printedAt;save();res.json({ok:true})});
app.get('/print/:id',(req,res)=>{const item=items.find(x=>x.id===req.params.id);if(!item)return res.status(404).send('Insect niet gevonden');res.type('html').send('<!doctype html><html lang="nl"><meta charset="utf-8"><title>Insect afdrukken</title><style>body{text-align:center;font-family:system-ui}img{width:min(90vw,500px)}@media print{button{display:none}}</style><h1>Insectenwei</h1><img alt="Insect" src="'+item.img+'"><p><button onclick="print()">Afdrukken</button></p></html>')});
wss.on('connection',ws=>{
 resetDay();send(ws,{type:'init',items});
 ws.on('message',raw=>{
  resetDay();let m;try{m=JSON.parse(raw.toString())}catch{return}
  if(m.type==='add'){
   if(typeof m.img!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(m.img)||m.img.length>2000000)return;
   const id=String(nextId++),name=typeof m.name==='string'?m.name.trim().slice(0,40)||'Mijn fantasie-insect':'Mijn fantasie-insect';
   const item={id,code:'INS-'+id.padStart(5,'0'),name,img:m.img,ts:Date.now(),flying:!!m.flying};
   items.push(item);broadcast({type:'add',item});while(items.length>80){const old=items.shift();broadcast({type:'remove',id:old.id})}
   if(m.print===true)jobs.push({id,code:item.code,name,img:item.img,ts:item.ts,status:'wacht'});
   save();send(ws,{type:'saved',id,code:item.code});
  }else if(m.type==='clear'&&ADMIN_KEY&&m.key===ADMIN_KEY){items=[];broadcast({type:'clear'});save()}
 });
});
server.listen(PORT,'0.0.0.0',()=>{
 console.log('Op deze computer: http://localhost:'+PORT);
 for(const net of Object.values(require('os').networkInterfaces()).flat())
  if(net&&(net.family==='IPv4'||net.family===4)&&!net.internal)console.log('Op je iPad:       http://'+net.address+':'+PORT+'/#vlieg');
});
