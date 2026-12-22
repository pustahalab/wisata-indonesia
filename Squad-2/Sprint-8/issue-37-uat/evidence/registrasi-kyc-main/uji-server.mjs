import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cookieJar } from './stubs/next-headers.mjs';
import { revalidatedPaths } from './stubs/next-cache.mjs';
import { getDocumentRequirements } from './src/lib/partner-types.ts';
import * as A from './src/lib/mock/actions.ts';

let pass = 0, fail = 0, observation = 0;
function check(id, description, expected, actual, ok, observe = false) {
  const state = observe ? 'OBSERVASI' : ok ? 'PASS' : 'FAIL';
  if (observe) observation++; else if (ok) pass++; else fail++;
  console.log(`[${state}] ${id} | ${description} | ${expected} | ${actual}`);
}
const pdfBytes = new Uint8Array([0x25,0x50,0x44,0x46,0x2d,0x31,0x2e,0x37,0x20,0x75,0x61,0x74]);
const pngBytes = new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]);
const pdf = (name = 'dokumen.pdf', bytes = pdfBytes, type = 'application/pdf') => new File([bytes], name, { type });
function form(type = 'attraction', overrides = {}, omit = []) {
  const f = new FormData();
  f.set('partnerType', type); f.set('businessName', 'PT Uji KYC'); f.set('bankName', 'Bank Nusantara');
  f.set('accountNumber', '1234567890'); f.set('accountHolder', 'Pemilik Uji');
  for (const req of getDocumentRequirements(type) ?? []) if (req.required && !omit.includes(req.key)) f.set(req.key, pdf(`${req.key}.pdf`));
  for (const [key, value] of Object.entries(overrides)) f.set(key, value);
  return f;
}
const storagePath = path.join(process.cwd(), '.mock-data', 'kyc.json');
const rows = () => fs.existsSync(storagePath) ? JSON.parse(fs.readFileSync(storagePath, 'utf8')) : [];
const good = (r) => r?.ok === true;

process.env.KYC_DEMO = 'true'; process.env.NODE_ENV = 'test';
cookieJar.clear();
const firstResult = await A.submitMock(form('attraction'));
const firstId = cookieJar.get('kyc_demo_id');
check('B-M1-submit-attraction','Submit Attraction lengkap','ok, status pending',`${firstResult.ok ? 'ok' : 'gagal'}${firstResult.ok ? `, status ${firstResult.data.status}` : `, ${firstResult.message}`}`,good(firstResult) && firstResult.data.status === 'pending');
check('B-M1-persisted','Baris Attraction tersimpan di JSON','1 baris di file',`${rows().length} baris`,rows().length===1 && fs.existsSync(storagePath));
check('B-M1-cookie','Cookie kyc_demo_id terset','id sama dengan pengajuan',String(firstId),Boolean(firstId) && rows()[0]?.id===firstId);
check('B-M1-status-pending','statusMock mengembalikan pending','pending',JSON.stringify(await A.statusMock()),(await A.statusMock()).ok && (await A.statusMock()).data?.status==='pending');
const listed = await A.listMock();
check('B-M1-list','listMock memuat pengajuan','memuat id pengajuan',JSON.stringify(listed.ok && listed.data.map(x=>x.id)),listed.ok && listed.data.some(x=>x.id===firstId));
const storedText=fs.readFileSync(storagePath,'utf8');
check('B-M1-account-private','Nomor rekening tidak disimpan','accountNumber dan nomor rekening tidak ada',`${storedText.includes('accountNumber')?'accountNumber ditemukan':'accountNumber tidak ada'}; ${storedText.includes('1234567890')?'nomor ditemukan':'nomor tidak ada'}`,!storedText.includes('accountNumber')&&!storedText.includes('1234567890'));
check('B-M1-revalidate','Path status/admin direvalidasi','/partner/status dan /admin/reviews',JSON.stringify(revalidatedPaths),revalidatedPaths.includes('/partner/status')&&revalidatedPaths.includes('/admin/reviews'));
const otherIds=[];
for(const type of ['tour_agent','accommodation','transport']){const r=await A.submitMock(form(type));otherIds.push(cookieJar.get('kyc_demo_id'));check(`B-M1-submit-${type}`,`Submit ${type} lengkap`,'ok, status pending',r.ok?`ok, status ${r.data.status}`:`gagal: ${r.message}`,good(r)&&r.data.status==='pending');}
check('B-OBS-cookie-latest','Satu cookie browser menunjuk pengajuan terakhir','cookie menunjuk id submit terakhir',String(cookieJar.get('kyc_demo_id')),cookieJar.get('kyc_demo_id')===otherIds.at(-1),true);

const baseline=rows().length;
const invalids=[
  ['missing-doc','dokumen wajib kurang',form('attraction',{},['management'])],
  ['no-docs','tanpa dokumen',form('attraction',{},['identity','management'])],
  ['name-empty','nama usaha kosong',form('attraction',{businessName:''})],
  ['name-spaces','nama usaha spasi',form('attraction',{businessName:'   '})],
  ['name-long','nama usaha 201 karakter',form('attraction',{businessName:'x'.repeat(201)})],
  ['account-letters','rekening berisi huruf',form('attraction',{accountNumber:'12AB'})],
  ['bank-empty','bank kosong',form('attraction',{bankName:' '})],
  ['holder-empty','pemilik rekening kosong',form('attraction',{accountHolder:''})],
  ['type-empty','jenis mitra kosong',form('')],
  ['type-invalid','jenis mitra tidak valid',form('bogus')],
  ['too-large','file 200 KB + 1 byte',form('attraction',{identity:pdf('besar.pdf',new Uint8Array(200*1024+1))})],
  ['zero-byte','file 0 byte',form('attraction',{identity:pdf('kosong.pdf',new Uint8Array(0))})],
  ['mime-mismatch','byte PNG dengan MIME PDF',form('attraction',{identity:pdf('salah.pdf',pngBytes,'application/pdf')})],
];
for(const [id,description,f] of invalids){const r=await A.submitMock(f);check(`B-M2-${id}`,`Submit gagal: ${description}`,'ok=false',r.ok?'ok=true':`ok=false (${r.message})`,!good(r));}
check('B-M2-no-growth','Jumlah row tidak bertambah setelah semua submit invalid',`${baseline} baris`,`${rows().length} baris`,rows().length===baseline);

cookieJar.set('kyc_demo_id',firstId);
const verified=await A.decisionMock(firstId,{status:'verified'});
check('B-M3-decision-verified','decisionMock verified pengajuan pending','ok, verified',verified.ok?`ok, ${verified.data.status}`:`gagal: ${verified.message}`,good(verified)&&verified.data.status==='verified');
check('B-M3-persist-verified','Status verified dibaca ulang dari disk','verified',String(rows().find(r=>r.id===firstId)?.status),rows().find(r=>r.id===firstId)?.status==='verified');
cookieJar.set('kyc_demo_id',firstId); const statusVerified=await A.statusMock();
check('B-M3-applicant-verified','Pemohon melihat verified','verified',JSON.stringify(statusVerified),statusVerified.ok&&statusVerified.data?.status==='verified');
const verifiedList=await A.listMock('verified');
check('B-M3-filter-verified','listMock(verified) memuat pengajuan','memuat id pengajuan',JSON.stringify(verifiedList.ok&&verifiedList.data.map(x=>x.id)),verifiedList.ok&&verifiedList.data.some(x=>x.id===firstId));

const rejectId=otherIds[0];
const rejectMissing=await A.decisionMock(rejectId,{status:'rejected'});
check('B-M4-reject-no-reason','Rejected tanpa alasan gagal','ok=false dan pending tetap',`${rejectMissing.ok?'ok=true':'ok=false'}; ${rows().find(r=>r.id===rejectId)?.status}`,!rejectMissing.ok&&rows().find(r=>r.id===rejectId)?.status==='pending');
const rejectSpaces=await A.decisionMock(rejectId,{status:'rejected',reason:'   '});
check('B-M4-reject-spaces','Alasan rejected spasi gagal','ok=false dan pending tetap',`${rejectSpaces.ok?'ok=true':'ok=false'}; ${rows().find(r=>r.id===rejectId)?.status}`,!rejectSpaces.ok&&rows().find(r=>r.id===rejectId)?.status==='pending');
const rejectGood=await A.decisionMock(rejectId,{status:'rejected',reason:'  Dokumen tidak sesuai  '});
check('B-M4-reject-reason','Rejected dengan alasan berhasil dan trim','rejected; alasan Dokumen tidak sesuai',rejectGood.ok?`${rejectGood.data.status}; alasan ${rejectGood.data.rejectionReason}`:`gagal: ${rejectGood.message}`,good(rejectGood)&&rejectGood.data.status==='rejected'&&rejectGood.data.rejectionReason==='Dokumen tidak sesuai');
cookieJar.set('kyc_demo_id',rejectId); const statusRejected=await A.statusMock();
check('B-M4-applicant-rejected','Pemohon melihat rejected beserta alasan','rejected + alasan trimmed',JSON.stringify(statusRejected),statusRejected.ok&&statusRejected.data?.status==='rejected'&&statusRejected.data.rejectionReason==='Dokumen tidak sesuai');

const finalAgain=await A.decisionMock(firstId,{status:'rejected',reason:'ubah'});
check('B-M5-final-immutable','Keputusan final tidak dapat diubah','gagal; status tetap verified',`${finalAgain.ok?'ok':'gagal'}; ${rows().find(r=>r.id===firstId)?.status}`,!finalAgain.ok&&rows().find(r=>r.id===firstId)?.status==='verified');
const noId=await A.decisionMock('id-tidak-ada',{status:'verified'});
check('B-M5-missing-id','decisionMock id tidak ada','gagal',noId.ok?'ok':`gagal: ${noId.message}`,!noId.ok);
const badDecision=await A.decisionMock(otherIds[1],{status:'pending'});
check('B-M5-invalid-decision','Status keputusan pending tidak valid','gagal',badDecision.ok?'ok':`gagal: ${badDecision.message}`,!badDecision.ok);
const badFilter=await A.listMock('invalid');
check('B-M5-invalid-filter','Filter listMock tidak valid','gagal',badFilter.ok?'ok':`gagal: ${badFilter.message}`,!badFilter.ok);
const noDetail=await A.detailMock('id-tidak-ada');
check('B-M5-detail-null','detailMock id tidak ada','ok dan data null',JSON.stringify(noDetail),noDetail.ok&&noDetail.data===null);
const raceId=otherIds[1];
const race=await Promise.all([A.decisionMock(raceId,{status:'verified'}),A.decisionMock(raceId,{status:'rejected',reason:'race'})]);
check('B-M5-concurrent-decisions','Dua decisionMock bersamaan hanya satu berhasil','1 berhasil, 1 gagal',`${race.filter(good).length} berhasil, ${race.filter(x=>!good(x)).length} gagal`,race.filter(good).length===1&&race.filter(x=>!good(x)).length===1);
const missingDocId=otherIds[2];
const missingRows=rows(); const damaged=missingRows.find(r=>r.id===missingDocId);
if(damaged) delete damaged.files[damaged.requiredKeys[0]];
fs.writeFileSync(storagePath,JSON.stringify(missingRows));
const noRequired=await A.decisionMock(missingDocId,{status:'verified'});
check('B-M5-verified-missing-doc','Verified saat dokumen wajib hilang ditolak','gagal; status tetap pending',`${noRequired.ok?'ok':'gagal'}; ${rows().find(r=>r.id===missingDocId)?.status}`,!noRequired.ok&&rows().find(r=>r.id===missingDocId)?.status==='pending');
process.env.KYC_DEMO='false';
const disabledSubmit=await A.submitMock(form('attraction'));
check('B-M5-demo-disabled-submit','KYC_DEMO=false menonaktifkan submit','gagal',disabledSubmit.ok?'ok':`gagal: ${disabledSubmit.message}`,!disabledSubmit.ok);
const disabledDecision=await A.decisionMock(firstId,{status:'rejected',reason:'uji'});
check('B-M5-demo-disabled-decision','KYC_DEMO=false menonaktifkan decision','gagal',disabledDecision.ok?'ok':`gagal: ${disabledDecision.message}`,!disabledDecision.ok);
process.env.KYC_DEMO='true';

console.log(`TOTAL: ${pass} PASS, ${fail} FAIL, ${observation} OBSERVASI, ${pass+fail+observation} pemeriksaan`);
if (fail) process.exitCode=1;
