// Tipe data frontend untuk portal mitra dan dashboard pemeriksaan.
//
// PENDING-DECISION api-contract: bentuk PartnerSubmission, RegistrationStatus,
// ReviewDecision, PartnerType, dan KycStatus adalah tipe frontend sementara.
// Sesuaikan dengan kontrak API resmi sebelum integrasi backend.

export type PartnerType = 'attraction' | 'tour_agent' | 'accommodation' | 'transport';
export type KycStatus = 'pending' | 'verified' | 'rejected';
export type DocumentKey = 'identity' | 'nib' | 'management' | 'pokdarwis' | 'operational';

export type PartnerTypeOption = {
  value: PartnerType;
  title: string;
  description: string;
  /** Sebutan peran pada wireflow; baru tersedia untuk Attraction. */
  roleLabel?: string;
};

export const partnerTypes: PartnerTypeOption[] = [
  { value: 'attraction', title: 'Attraction', description: 'Objek wisata dan pengelolanya', roleLabel: 'Pengelola Objek Wisata' },
  { value: 'tour_agent', title: 'Tour Agent', description: 'Agen perjalanan dan paket wisata' },
  { value: 'accommodation', title: 'Accommodation', description: 'Penginapan dan akomodasi' },
  { value: 'transport', title: 'Transport', description: 'Transportasi pariwisata' },
];

export function getPartnerType(value: PartnerType | ''): PartnerTypeOption | undefined {
  return partnerTypes.find((item) => item.value === value);
}

export function isKycStatus(value: string | undefined): value is KycStatus {
  return value === 'pending' || value === 'verified' || value === 'rejected';
}

export type DocumentRequirement = {
  key: DocumentKey;
  title: string;
  note: string;
  required: boolean;
};

// PENDING-DECISION doc-types: wireflow hanya mendefinisikan dokumen untuk Attraction.
// Jenis mitra lain sengaja tidak diisi sampai ada keputusan MS/PO.
// PENDING-DECISION doc-required: penanda `required` adalah usulan sementara. Wireflow
// hanya menandai NIB dan SK Pokdarwis sebagai "jika berlaku".
export const documentRequirements: Partial<Record<PartnerType, DocumentRequirement[]>> = {
  attraction: [
    { key: 'identity', title: 'KTP penanggung jawab', note: 'Identitas pemilik atau penanggung jawab', required: true },
    { key: 'nib', title: 'NIB (jika berlaku)', note: 'Legalitas usaha sesuai kondisi pengelola', required: false },
    { key: 'management', title: 'Bukti Hak Pengelolaan / Izin Objek Wisata', note: 'Dokumen kewenangan mengelola objek wisata', required: true },
    { key: 'pokdarwis', title: 'SK Pokdarwis (jika berlaku)', note: 'Jika dikelola Kelompok Sadar Wisata', required: false },
  ],
  ...Object.fromEntries((['tour_agent', 'accommodation', 'transport'] as const).map(type => [type, [
    { key: 'identity', title: 'KTP penanggung jawab', note: 'Identitas penanggung jawab', required: true },
    { key: 'nib', title: 'NIB', note: 'Legalitas usaha', required: true },
    { key: 'operational', title: {tour_agent: 'Izin operasional agen perjalanan', accommodation: 'Izin operasional akomodasi', transport: 'Izin operasional transportasi'}[type], note: 'Izin sesuai jenis usaha (aturan demo)', required: true },
  ]])),
};

/** Mengembalikan null bila persyaratan dokumen untuk jenis mitra belum ditetapkan. */
export function getDocumentRequirements(type: PartnerType | ''): DocumentRequirement[] | null {
  if (!type) return null;
  return documentRequirements[type] ?? null;
}

export type RegistrationDraft = {
  partnerType: PartnerType | '';
  businessName: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  documents: Partial<Record<DocumentKey, File | null>>;
};

export type RegistrationStatus = {
  status: KycStatus;
  rejectionReason: string | null;
};

export type SubmissionDocument = {
  key: DocumentKey;
  title: string;
  /** Alamat berkas dari backend (mis. tautan bertanda tangan). Null bila belum tersedia. */
  fileUrl: string | null;
};

export type PartnerSubmission = {
  id: string;
  businessName: string;
  partnerType: PartnerType;
  status: KycStatus;
  createdAt: string | null;
  documents: SubmissionDocument[];
  rejectionReason: string | null;
};

export type ReviewDecision = {
  status: Extract<KycStatus, 'verified' | 'rejected'>;
  /** Wajib diisi bila status rejected. */
  reason?: string;
};
