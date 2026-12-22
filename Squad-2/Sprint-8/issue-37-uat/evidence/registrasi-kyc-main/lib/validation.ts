import { normalizeAccountNumber } from './format';
import { MAX_DOCUMENT_SIZE } from './mock/document-meta';
import { getDocumentRequirements, type RegistrationDraft, type ReviewDecision } from './partner-types';

export type FieldErrors = Record<string, string>;

// Batas 200 karakter mengikuti kolom business_name VARCHAR(200) pada schema.sql.
export const BUSINESS_NAME_MAX_LENGTH = 200;

export function validatePartnerType(draft: RegistrationDraft): FieldErrors {
  return draft.partnerType ? {} : { partnerType: 'Pilih jenis mitra terlebih dahulu.' };
}

export function validateBusinessData(draft: RegistrationDraft): FieldErrors {
  const errors: FieldErrors = {};
  const name = draft.businessName.trim();
  if (!name) errors.businessName = 'Nama usaha wajib diisi.';
  else if (name.length > BUSINESS_NAME_MAX_LENGTH) errors.businessName = `Nama usaha maksimal ${BUSINESS_NAME_MAX_LENGTH} karakter.`;

  if (!draft.bankName.trim()) errors.bankName = 'Nama bank wajib diisi.';

  const account = normalizeAccountNumber(draft.accountNumber);
  if (!account) errors.accountNumber = 'Nomor rekening wajib diisi.';
  else if (!/^\d+$/.test(account)) errors.accountNumber = 'Nomor rekening hanya boleh berisi angka.';

  if (!draft.accountHolder.trim()) errors.accountHolder = 'Nama pemilik rekening wajib diisi.';
  return errors;
}

// Validasi ukuran di sisi form untuk umpan balik awal; Server Action tetap
// wajib memvalidasi ulang ukuran dan signature byte sebelum penyimpanan.
// PENDING-DECISION doc-required / doc-types: lihat lib/partner-types.ts.
export function validateDocuments(draft: RegistrationDraft): FieldErrors {
  const requirements = getDocumentRequirements(draft.partnerType);
  if (!requirements) {
    return { form: 'Pendaftaran untuk jenis mitra ini belum dapat dilanjutkan karena persyaratan dokumen belum ditetapkan.' };
  }
  const errors: FieldErrors = {};
  for (const requirement of requirements) {
    const file = draft.documents[requirement.key] ?? null;
    if (!file) {
      if (requirement.required) errors[requirement.key] = 'Dokumen ini wajib diunggah.';
    } else if (file.size === 0) {
      errors[requirement.key] = 'File kosong. Pilih file lain.';
    } else if (file.size > MAX_DOCUMENT_SIZE) {
      errors[requirement.key] = `Ukuran file maksimal ${Math.floor(MAX_DOCUMENT_SIZE / 1024)} KB.`;
    }
  }
  return errors;
}

export function validateDecision(status: ReviewDecision['status'] | null, reason: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!status) errors.decision = 'Pilih hasil pemeriksaan terlebih dahulu.';
  else if (status === 'rejected' && !reason.trim()) errors.reason = 'Alasan penolakan wajib diisi.';
  return errors;
}

export function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0;
}
