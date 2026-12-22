// Kontrak tampilan Issue #32. Bentuk ini harus sama dengan respons API (lihat IMPLEMENTATION_PLAN.md).

export type ReviewStatus = 'published' | 'hidden';

export type Review = {
  review_id: string;
  destination_id: string;
  destination_name: string;
  rating: number; // 1-5
  comment: string;
  /** true bila penulis punya scan tiket SUCCESS di destinasi ini. */
  verified: boolean;
  author_name: string;
  visit_date: string | null; // YYYY-MM-DD
  created_at: string | null; // ISO
  status: ReviewStatus;
};

export type DestinationReviews = {
  destination_name: string;
  rating_avg: number;
  review_count: number;
  reviews: Review[];
};

export type ReviewableVisit = {
  visit_id: string;
  booking_code: string;
  destination_id: string;
  destination_name: string;
  visit_date: string | null;
  scanned_at: string | null;
};

export type PointTransaction = {
  id: string;
  points: number;
  reason: 'review_posted' | 'destination_approved' | 'adjustment';
  description: string;
  created_at: string | null;
};

export type PointSummary = { balance: number; transactions: PointTransaction[] };

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: 'not_connected' | 'failed'; message: string };
