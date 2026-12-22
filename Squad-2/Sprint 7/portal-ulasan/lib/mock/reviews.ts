
import type { PointSummary, Review, ReviewableVisit } from '../review-types';

export const DEMO_DESTINATION_ID = '8cce739c-7120-42df-9071-78e804e288fb';

export const mockVisits: ReviewableVisit[] = [
  { visit_id: 'visit-001', booking_code: 'NG-2026-0090', destination_id: DEMO_DESTINATION_ID, destination_name: 'Pantai Uji', visit_date: '2026-12-20', scanned_at: '2026-12-20T05:12:00+07:00' },
  { visit_id: 'visit-002', booking_code: 'NG-2026-0094', destination_id: 'dest-ijen', destination_name: 'Kawah Ijen', visit_date: '2026-12-14', scanned_at: '2026-12-14T03:40:00+07:00' },
];

const demoDestination = { destination_id: DEMO_DESTINATION_ID, destination_name: 'Pantai Uji' };

export const mockReviews: Review[] = [
  { ...demoDestination, review_id: 'rev-001', rating: 5, comment: 'Sunrise dari Penanjakan luar biasa. Jalur ke kawah rapi dan petugas gerbang ramah.', verified: true, author_name: 'Dewi A.', visit_date: '2026-12-06', created_at: '2026-12-07T09:10:00+07:00', status: 'published' },
  { ...demoDestination, review_id: 'rev-002', rating: 4, comment: 'Pemandangan bagus, tapi parkiran penuh sebelum jam enam pagi. Datang lebih awal.', verified: true, author_name: 'Raka P.', visit_date: '2026-11-29', created_at: '2026-11-30T14:22:00+07:00', status: 'published' },
  { ...demoDestination, review_id: 'rev-003', rating: 3, comment: 'Debu cukup tebal di area lautan pasir, bawa masker dan jaket tebal.', verified: true, author_name: 'Salsa M.', visit_date: '2026-11-15', created_at: '2026-11-16T08:05:00+07:00', status: 'published' },
  { ...demoDestination, review_id: 'rev-004', rating: 1, comment: 'Promosi tidak relevan, kunjungi situs kami untuk diskon besar sekarang juga.', verified: true, author_name: 'Wisatawan', visit_date: '2026-11-10', created_at: '2026-11-11T20:40:00+07:00', status: 'hidden' },
];

export const mockPoints: PointSummary = {
  balance: 120,
  transactions: [
    { id: 'pt-004', points: 10, reason: 'review_posted', description: 'Ulasan terverifikasi: Pantai Uji', created_at: '2026-12-07T09:10:00+07:00' },
    { id: 'pt-003', points: 50, reason: 'destination_approved', description: 'Pengajuan destinasi disetujui kurator: Air Terjun Madakaripura', created_at: '2026-12-03T11:30:00+07:00' },
    { id: 'pt-002', points: 10, reason: 'review_posted', description: 'Ulasan terverifikasi: Kawah Ijen', created_at: '2026-11-20T16:45:00+07:00' },
    { id: 'pt-001', points: 50, reason: 'destination_approved', description: 'Pengajuan destinasi disetujui kurator: Curug Cibeureum', created_at: '2026-11-12T10:00:00+07:00' },
  ],
};
