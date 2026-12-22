// Daftar keputusan tim yang belum final. Sumber tunggal untuk catatan "menunggu keputusan"
// di UI (hanya tampil saat development) dan di README.

export type PendingDecisionId =
  | 'api-contract'
  | 'doc-types'
  | 'doc-required'
  | 'file-rules'
  | 'auth'
  | 'resubmission'
  | 'admin-list';

export const pendingDecisions: Record<PendingDecisionId, { title: string; assumption: string }> = {
  'api-contract': {
    title: 'Kontrak API dan skema dokumen/alasan penolakan dari backend',
    assumption: 'tipe data dan service layer frontend terpisah di lib/.',
  },
  'doc-types': {
    title: 'Persyaratan dokumen untuk Tour Agent, Accommodation, dan Transport',
    assumption: 'empat jenis mitra menggunakan aturan demo; perlu konfirmasi MS/PO.',
  },
  'doc-required': {
    title: 'Dokumen wajib dan opsional',
    assumption: 'KTP dan Bukti Hak Pengelolaan wajib; NIB dan SK Pokdarwis opsional.',
  },
  'file-rules': {
    title: 'Format dan ukuran file dokumen',
    assumption: 'demo menerima file tidak kosong maksimal 200 KB per berkas; gunakan dokumen dummy.',
  },
  auth: {
    title: 'Login, peran admin, dan otorisasi area internal',
    assumption: 'belum ada login atau route guard; titik pemasangan ada di app/admin/layout.tsx dan app/partner/layout.tsx.',
  },
  resubmission: {
    title: 'Alur pengajuan ulang setelah ditolak',
    assumption: 'halaman Rejected hanya menampilkan alasan, tanpa tombol ajukan ulang.',
  },
  'admin-list': {
    title: 'Daftar dan filter pengajuan di dashboard admin',
    assumption: 'dipertahankan sebagai pintu ke halaman detail; wireflow hanya memuat layar detail.',
  },
};
