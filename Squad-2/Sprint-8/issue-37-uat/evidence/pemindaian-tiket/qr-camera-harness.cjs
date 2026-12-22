/* Independent test-only wrapper, no source app changes. Never use in production. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const base=path.resolve(process.argv[2]), work=path.resolve(process.argv[3]), jsqr=path.resolve(process.argv[4]);
fs.mkdirSync(work,{recursive:true});
process.env.HMAC_TICKET_SECRET='local-test-'+crypto.randomBytes(32).toString('hex');
const express=require(path.join(base,'node_modules/express'));
const QRCode=require(path.join(base,'node_modules/qrcode'));
const app=require(path.join(base,'src/app.js'));
const tickets=require(path.join(base,'src/data/tickets.mock.js'));
const hash=(s)=>crypto.createHash('sha256').update(s).digest('hex');
const today=new Date().toISOString().slice(0,10), tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
const t1=tickets.find(t=>t.ticketId==='TKT-001'), t2=tickets.find(t=>t.ticketId==='TKT-002');
t1.visitDate=today;t2.visitDate=today;
// Synthetic in-memory fixtures; no actual ticket data or source changes.
tickets.push({...structuredClone(t1),ticketId:'UAT-FUTURE',bookingId:'UAT-BOOKING-FUTURE',visitorName:'Synthetic test',visitDate:tomorrow,status:'ACTIVE'});
tickets.push({...structuredClone(t1),ticketId:'UAT-CANCELLED',bookingId:'UAT-BOOKING-CANCELLED',visitorName:'Synthetic test',status:'CANCELLED'});
const wrapper=express(), cases={};
wrapper.get('/jsqr.js',(_,res)=>res.sendFile(jsqr));
wrapper.get('/case/:id',(req,res)=>{const c=cases[req.params.id];if(!c)return res.sendStatus(404);res.json(c)});
wrapper.get('/state/:id',(req,res)=>{const c=cases[req.params.id];if(!c)return res.sendStatus(404);const t=tickets.find(t=>t.ticketId===c.ticketId);res.json({status:t?.status,visitDate:t?.visitDate});});
wrapper.get('/',(_,res)=>res.send(`<!doctype html>
<html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Issue #37 | Uji teknis QR</title>
<style>*{box-sizing:border-box}body{font-family:system-ui,sans-serif;margin:0;background:#f1f5f9;color:#0f172a}header{background:#0b263c;color:white;padding:24px 38px}header h1{font-size:26px;margin:0 0 6px}header p{margin:0;color:#dce7f2}main{max-width:1160px;margin:22px auto;padding:0 16px}.notice{border:1px solid #b6c5d3;background:#fff;padding:14px 18px;border-radius:10px;font-size:15px}#layout{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:18px}section{background:white;border:1px solid #ccd6df;border-radius:12px;padding:20px}h2{margin:0 0 12px;font-size:20px}video{display:block;width:100%;aspect-ratio:4/3;background:#111;border:1px solid #d5dce4;border-radius:8px}small{font-size:13px;color:#475569;display:block;margin-top:12px}button{background:#1d4ed8;color:white;font-weight:700;font-size:15px;padding:12px 15px;border:0;border-radius:8px;margin-top:15px}button:disabled{opacity:.65}.kv{display:grid;grid-template-columns:1fr 1.25fr;padding:12px 0;gap:8px;border-bottom:1px solid #e2e8f0;font-size:15px}.kv span:first-child{color:#475569}.kv span:last-child{font-weight:650;overflow-wrap:anywhere}#result{padding:15px;margin-top:15px;border:1px solid #cbd5e1;border-radius:10px;font-weight:750;font-size:18px}#result.pass{color:#166534;background:#dcfce7;border-color:#86efac}#result.fail{color:#991b1b;background:#fee2e2;border-color:#fca5a5}.footer{color:#475569;font-size:13px;margin-top:14px}#detail{font-size:14px;color:#475569;margin-top:14px}</style>
<header><h1>Issue #37 · Uji teknis pemindaian QR</h1><p>NusantaraGo · Squad 2 · Dokumentasi Lala</p></header><main>
<div class="notice"><b>Harness independen — bukan UI scanner asli.</b> Kamera virtual Chromium menerima bingkai video dari gambar QR uji lokal. Hasil berasal dari endpoint asli Squad 5 dengan database mock in-memory. Tidak melibatkan pengguna nyata.</div>
<div id="layout"><section><h2 id="caseTitle">Skenario</h2><video id="camera" autoplay muted playsinline></video><canvas id="canvas" hidden></canvas><button id="start">Mulai pemindaian virtual</button><small id="cameraState">Menunggu kamera virtual...</small></section>
<section><h2>Hasil respons aktual</h2>
<div class="kv"><span>Fixture / gerbang</span><span id="fixture">—</span></div>
<div class="kv"><span>Ekspektasi</span><span id="expected">—</span></div>
<div class="kv"><span>Decode bingkai QR</span><span id="decoded">—</span></div>
<div class="kv"><span>HTTP / status API</span><span id="http">—</span></div>
<div class="kv"><span>Perubahan status tiket</span><span id="state">—</span></div>
<div class="kv"><span>Success API</span><span id="success">—</span></div>
<div id="result">BELUM DIUJI</div><div id="detail"></div><small id="record"></small>
</section></div><div class="footer">Bukti screenshot aktual dari test harness lokal; bukan screenshot aplikasi produksi. QR menggunakan secret acak khusus sesi uji.</div>
<script src="/jsqr.js"></script><script>
const id=new URLSearchParams(location.search).get('case'),el=x=>document.getElementById(x);
let c;function put(k,v){el(k).textContent=v}
async function meta(){c=await(await fetch('/case/'+id)).json();put('caseTitle',id+' — '+c.title);put('fixture',c.ticketId+' / '+c.gate);put('expected',c.expectedHttp+' · '+c.expectedCode+' · '+c.after);el('start').disabled=false}
el('start').disabled=true;meta().catch(e=>put('result',String(e)));
el('start').onclick=async()=>{el('start').disabled=true;try{
 const pre=await(await fetch('/state/'+id)).json();
 const video=el('camera'),canvas=el('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 video.srcObject=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480},audio:false});
 await video.play();let qr=null;const begin=performance.now();
 while(!qr&&performance.now()-begin<10000){if(video.videoWidth){canvas.width=video.videoWidth;canvas.height=video.videoHeight;ctx.drawImage(video,0,0);const raw=ctx.getImageData(0,0,canvas.width,canvas.height);qr=jsQR(raw.data,raw.width,raw.height,{inversionAttempts:'attemptBoth'});}if(!qr)await new Promise(r=>setTimeout(r,80))}
 if(!qr)throw Error('QR tidak dapat didekode dari aliran video');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(qr.data)))).map(x=>x.toString(16).padStart(2,'0')).join('');
 const decodedMatch=digest===c.expectedHash;
 put('decoded',decodedMatch?'Terbaca · SHA-256 cocok':'Terbaca · hash tidak cocok');
 put('cameraState','Bingkai kamera aktif: '+video.videoWidth+' × '+video.videoHeight+' px');
 const response=await fetch('/api/v1/tickets/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({qrToken:qr.data,gateDestinationId:c.gate,gateScannerId:'UAT-VIRTUAL'})});
 const body=await response.json(); const after=await(await fetch('/state/'+id)).json();
 const expectedOk=c.expectedHttp==='4xx'?response.status>=400&&response.status<500&&body.success===false:response.status===c.expectedHttp&&body.validationStatus===c.expectedCode&&body.success===(c.expectedHttp===200);
 const ok=decodedMatch&&expectedOk&&pre.status===c.before&&after.status===c.after;
 put('http',response.status+' · '+body.validationStatus);put('state',pre.status+' → '+after.status);put('success',String(body.success));
 put('result',ok?'PASS — sesuai ekspektasi':'FAIL — tidak sesuai ekspektasi');el('result').className=ok?'pass':'fail';put('detail',body.validationStatus==='ACCESS_GRANTED'?'API memberi akses.':'API menolak akses.');
 put('record','Hasil tercatat: '+new Date().toISOString()+' UTC');
 window.testResult={id,decodedMatch,width:video.videoWidth,height:video.videoHeight,http:response.status,status:body.validationStatus,success:body.success,before:pre.status,after:after.status,expectedHttp:c.expectedHttp,expectedStatus:c.expectedCode,expectedBefore:c.before,expectedAfter:c.after,result:ok?'PASS':'FAIL'};
 }catch(e){put('result','ERROR — '+String(e));el('result').className='fail';window.testResult={id,result:'ERROR',error:String(e)}}};
</script></main></html>`));
wrapper.use(app);const server=wrapper.listen(0,'127.0.0.1');
(async()=>{
await new Promise(r=>server.once('listening',r));const origin='http://127.0.0.1:'+server.address().port;
async function generate(id){const response=await fetch(origin+'/api/v1/tickets/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticketId:id})});const result=await response.json();assert.equal(response.status,200);assert.equal(result.success,true);assert.ok(result.data.qrImage.startsWith('data:image/png;base64,'));return {token:result.data.qrToken,png:Buffer.from(result.data.qrImage.split(',')[1],'base64')}}
function add(id,title,ticketId,gate,qr,expectedHttp,expectedCode,before,after){
 fs.writeFileSync(path.join(work,id+'.png'),qr.png);
 cases[id]={title,ticketId,gate,expectedHash:hash(qr.token),expectedHttp,expectedCode,before,after};
}
const valid=await generate('TKT-001'), normal2=await generate('TKT-002'), expired=await generate('TKT-004'), future=await generate('UAT-FUTURE'), cancelled=await generate('UAT-CANCELLED');
const corrupted=JSON.parse(Buffer.from(normal2.token,'base64').toString());corrupted.bookingId='UAT-TAMPERED-MOCK';
const token=Buffer.from(JSON.stringify(corrupted)).toString('base64');
const fake={token,png:await QRCode.toBuffer(token,{errorCorrectionLevel:'M',margin:2,scale:6})};
add('T1','Tiket QR valid','TKT-001','DEST-Kelimutu',valid,200,'ACCESS_GRANTED','ACTIVE','USED');
add('T2','QR dimodifikasi','TKT-002','DEST-BROMO',fake,403,'TAMPERED_QR','ACTIVE','ACTIVE');
add('T3','Tiket kedaluwarsa','TKT-004','DEST-Safari',expired,410,'EXPIRED','Aktif','EXPIRED');
add('T4','Scan ulang tiket T1','TKT-001','DEST-Kelimutu',valid,409,'Already_Used','USED','USED');
add('BUG01','Tiket tanggal mendatang','UAT-FUTURE','DEST-Kelimutu',future,'4xx','REJECTED','ACTIVE','ACTIVE');
add('BUG02','Tiket dibatalkan','UAT-CANCELLED','DEST-Kelimutu',cancelled,'4xx','REJECTED','CANCELLED','CANCELLED');
fs.writeFileSync(path.join(work,'ready.json'),JSON.stringify({origin,cases:Object.keys(cases),utcDate:today,node:process.version}));
console.log('Test-only server ready. QR images generated. No ticket token or secret printed.');
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
