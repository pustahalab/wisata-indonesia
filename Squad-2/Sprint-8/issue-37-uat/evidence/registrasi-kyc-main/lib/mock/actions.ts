'use server';
import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getDocumentRequirements, getPartnerType, isKycStatus, type PartnerType, type RegistrationDraft, type RegistrationStatus, type PartnerSubmission, type ReviewDecision, type KycStatus } from '../partner-types';
import { validateBusinessData, validateDocuments, hasErrors } from '../validation';
import type { ServiceResult } from '../partner-service';
import { change, readAll, publicRow, type Stored } from './repository';
import { MAX_DOCUMENT_SIZE, safeFileName, validateDocumentBytes } from './document-meta';
const enabled = () => process.env.KYC_DEMO === 'true' && process.env.NODE_ENV !== 'production';
const fail = <T>(message: string): ServiceResult<T> => ({ok:false,code:'failed',message});
const ok = <T>(data:T): ServiceResult<T> => ({ok:true,data});
const refresh = () => { revalidatePath('/partner/status'); revalidatePath('/admin/reviews'); };
export async function submitMock(form:FormData): Promise<ServiceResult<RegistrationStatus>> {
  if (!enabled()) return fail('Aktifkan KYC_DEMO=true untuk demo lokal.');
  const str = (key:string) => String(form.get(key) ?? '');
  const type = str('partnerType') as PartnerType;
  if (!getPartnerType(type)) return fail('Jenis mitra tidak valid.');
  const requirements = getDocumentRequirements(type)!;
  const draft:RegistrationDraft = {partnerType:type,businessName:str('businessName'),bankName:str('bankName'),accountNumber:str('accountNumber'),accountHolder:str('accountHolder'),documents:{}};
  const files: Record<string, string> = {};
  const fileMeta: Record<string, { name: string; type: string }> = {};
  const id = randomUUID();
  for (const req of requirements) {
    const file = form.get(req.key);
    if (file && typeof file !== 'string') {
      if (file.size === 0) return fail(`File ${req.title} kosong.`);
      if (file.size > MAX_DOCUMENT_SIZE) return fail('Ukuran file demo maksimal 200 KB per dokumen.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const detected = validateDocumentBytes(bytes, file.type);
      if (!detected) return fail(`Tipe file ${req.title} tidak sesuai dengan signature file yang terdeteksi.`);
      draft.documents[req.key] = file;
      files[req.key] = Buffer.from(bytes).toString('base64');
      fileMeta[req.key] = {
        name: safeFileName(file.name, req.key, detected.ext),
        type: detected.mime,
      };
    }
  }
  if (hasErrors({...validateBusinessData(draft),...validateDocuments(draft)})) return fail('Data usaha atau dokumen wajib belum lengkap.');
  const row:Stored = {id,businessName:draft.businessName.trim(),partnerType:type,status:'pending',createdAt:new Date().toISOString(),rejectionReason:null,files,fileMeta,requiredKeys:requirements.filter(r=>r.required).map(r=>r.key),documents:requirements.map(r=>({key:r.key,title:r.title,fileUrl:files[r.key]?`/api/mock/documents/${id}/${r.key}`:null}))};
  await change(rows=>{rows.push(row);});
  (await cookies()).set('kyc_demo_id',id,{httpOnly:true,sameSite:'lax',path:'/'});
  refresh(); return ok({status:'pending',rejectionReason:null});
}
export async function statusMock():Promise<ServiceResult<RegistrationStatus|null>> {
  if (!enabled()) return fail('Demo belum diaktifkan.');
  const id=(await cookies()).get('kyc_demo_id')?.value;
  const row=(await readAll()).find(r=>r.id===id);
  return ok(row?{status:row.status,rejectionReason:row.rejectionReason}:null);
}
export async function listMock(filter?:KycStatus):Promise<ServiceResult<PartnerSubmission[]>> {
  if (!enabled()) return fail('Demo belum diaktifkan.');
  if (filter!==undefined && !isKycStatus(filter)) return fail('Filter tidak valid.');
  return ok((await readAll()).filter(r=>!filter||r.status===filter).reverse().map(publicRow));
}
export async function detailMock(id:string):Promise<ServiceResult<PartnerSubmission|null>> {
  if (!enabled()) return fail('Demo belum diaktifkan.');
  const row=(await readAll()).find(r=>r.id===id); return ok(row?publicRow(row):null);
}
export async function decisionMock(id:string,decision:ReviewDecision):Promise<ServiceResult<PartnerSubmission>> {
  if (!enabled()) return fail('Demo belum diaktifkan.');
  if (!decision || !['verified','rejected'].includes(decision.status)) return fail('Keputusan tidak valid.');
  if (decision.status==='rejected' && (typeof decision.reason!=='string'||!decision.reason.trim())) return fail('Alasan penolakan wajib diisi.');
  const result=await change<ServiceResult<PartnerSubmission>>(rows=>{
    const row=rows.find(r=>r.id===id);
    if (!row) return fail('Pengajuan tidak ditemukan.');
    if (row.status!=='pending') return fail('Pengajuan sudah diputuskan.');
    if (decision.status==='verified' && row.requiredKeys.some(k=>!row.files[k])) return fail('Dokumen wajib belum lengkap.');
    row.status=decision.status; row.rejectionReason=decision.status==='rejected'?decision.reason!.trim():null;
    return ok(publicRow(row));
  });
  refresh(); revalidatePath(`/admin/reviews/${id}`); return result;
}
