import { validateBusinessData, validateDocuments, validateDecision, hasErrors } from './lib/validation.ts';
import { getDocumentRequirements } from './lib/partner-types.ts';
import { detectType, safeFileName, validateDocumentBytes } from './lib/mock/document-meta.ts';

let pass = 0, fail = 0, observation = 0;
function check(id, description, expected, actual, ok, observe = false) {
  const state = observe ? 'OBSERVASI' : ok ? 'PASS' : 'FAIL';
  if (observe) observation++; else if (ok) pass++; else fail++;
  console.log(`[${state}] ${id} | ${description} | ${expected} | ${actual}`);
}
const base = (partnerType = 'attraction', overrides = {}) => ({
  partnerType, businessName: 'PT Uji KYC', bankName: 'Bank Nusantara', accountNumber: '1234567890', accountHolder: 'Pemilik Uji', documents: {}, ...overrides,
});
const bytes = {
  png: new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]),
  pdf: new Uint8Array([0x25,0x50,0x44,0x46,0x2d,0x31]),
  exe: new Uint8Array([0x4d,0x5a,0x00,0x00]),
};
const file = (name, data = bytes.pdf, type = 'application/pdf') => new File([data], name, { type });
function completeDraft(type) {
  const draft = base(type);
  for (const req of getDocumentRequirements(type) ?? []) if (req.required) draft.documents[req.key] = file(`${req.key}.pdf`);
  return draft;
}
function validAll(d) { return { ...validateBusinessData(d), ...validateDocuments(d) }; }

for (const type of ['attraction','tour_agent','accommodation','transport']) {
  const d = completeDraft(type), errors = validAll(d);
  check(`A-M1-${type}`, `${type}: data dan dokumen wajib lengkap`, '0 error', `${Object.keys(errors).length} error`, !hasErrors(errors));
}
const attr = completeDraft('attraction');
const missing = {...attr, documents:{identity:attr.documents.identity}};
check('A-M2-required-missing','Dokumen wajib management hilang','ada error management',Object.keys(validateDocuments(missing)).join(',') || 'tidak ada error',Boolean(validateDocuments(missing).management));
check('A-M2-no-docs','Semua dokumen kosong','ada error dokumen wajib',Object.keys(validateDocuments({...attr,documents:{}})).join(',') || 'tidak ada error',hasErrors(validateDocuments({...attr,documents:{}})));
for (const [id,name] of [['empty',''],['spaces','   ']]) { const e=validateBusinessData(base('attraction',{businessName:name})); check(`A-M2-name-${id}`,'Nama usaha kosong/spasi','error businessName',Object.keys(e).join(',') || 'tidak ada error',Boolean(e.businessName)); }
const longName=validateBusinessData(base('attraction',{businessName:'x'.repeat(201)}));
check('A-M2-name-201','Nama usaha 201 karakter','error businessName',Object.keys(longName).join(',') || 'tidak ada error',Boolean(longName.businessName));
const alphaAccount=validateBusinessData(base('attraction',{accountNumber:'12AB'}));
check('A-M2-account-letters','Nomor rekening berisi huruf','error accountNumber',Object.keys(alphaAccount).join(',') || 'tidak ada error',Boolean(alphaAccount.accountNumber));
for (const [field, overrides] of [['bank',{bankName:' '}],['holder',{accountHolder:''}]]) { const e=validateBusinessData(base('attraction',overrides)); check(`A-M2-${field}-empty`,`${field} kosong`,'error field terkait',Object.keys(e).join(',') || 'tidak ada error',Object.keys(e).includes(field==='bank'?'bankName':'accountHolder')); }
const emptyType=base('');
check('A-M2-type-empty','Jenis mitra kosong','error partnerType + persyaratan belum tersedia',`${Object.keys(validateBusinessData(emptyType)).join(',')}; ${Object.keys(validateDocuments(emptyType)).join(',')}`,hasErrors({...validateBusinessData(emptyType),...validateDocuments(emptyType)}));
const over=validateDocuments({...attr,documents:{...attr.documents,identity:file('big.pdf',new Uint8Array(200*1024+1))}});
check('A-M2-size-over','File 200 KB + 1 byte','error identity',Object.keys(over).join(',') || 'tidak ada error',Boolean(over.identity));
const zero=validateDocuments({...attr,documents:{...attr.documents,identity:file('zero.pdf',new Uint8Array(0))}});
check('A-M2-zero','File 0 byte','error identity',Object.keys(zero).join(',') || 'tidak ada error',Boolean(zero.identity));
const mismatch=validateDocumentBytes(bytes.png,'application/pdf');
check('A-M2-mime-mismatch','Byte PNG dengan MIME PDF','ditolak (null)',String(mismatch),mismatch===null);
const unsafe=safeFileName('../../a<b>.png','identity','png');
check('A-M2-unsafe-name','Nama ../../a<b>.png disanitasi','nama aman tanpa slash atau < >',unsafe,!/[\\/<>]/.test(unsafe));
const verified=validateDecision('verified','');
check('A-DEC-verified-no-reason','verified tanpa alasan','tidak ada error',JSON.stringify(verified),!hasErrors(verified));
const rejectedEmpty=validateDecision('rejected','');
check('A-DEC-rejected-no-reason','rejected tanpa alasan','error reason',Object.keys(rejectedEmpty).join(',') || 'tidak ada error',Boolean(rejectedEmpty.reason));
const rejectedReason=validateDecision('rejected','Dokumen tidak sesuai');
check('A-DEC-rejected-reason','rejected dengan alasan','tidak ada error',JSON.stringify(rejectedReason),!hasErrors(rejectedReason));
const undecided=validateDecision(null,'');
check('A-DEC-undecided','Keputusan belum dipilih','error decision',Object.keys(undecided).join(',') || 'tidak ada error',Boolean(undecided.decision));
const exe=validateDocumentBytes(bytes.exe,'application/x-msdownload');
check('A-OBS-exe','Byte EXE / format tidak dikenal','dicatat apa adanya; fallback octet-stream',JSON.stringify(exe),exe?.mime==='application/octet-stream',true);
const oneDigit=validateBusinessData(base('attraction',{accountNumber:'7'}));
check('A-OBS-one-digit','Nomor rekening satu digit','dicatat apa adanya; validasi bisnis tidak memberi error',JSON.stringify(oneDigit),!oneDigit.accountNumber,true);
console.log(`TOTAL: ${pass} PASS, ${fail} FAIL, ${observation} OBSERVASI, ${pass+fail+observation} pemeriksaan`);
if (fail) process.exitCode=1;
