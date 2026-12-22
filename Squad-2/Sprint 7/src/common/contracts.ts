// Bentuk respons yang disepakati dengan frontend (lihat ../../IMPLEMENTATION_PLAN.md bagian 3).

export type ReviewStatus = 'published' | 'hidden';
export type PointReason = 'review_posted' | 'destination_approved' | 'adjustment';

export interface ReviewView {
  review_id: string;
  destination_id: string;
  destination_name: string;
  rating: number;
  comment: string;
  verified: boolean;
  author_name: string;
  visit_date: string | null;
  created_at: string | null;
  status: ReviewStatus;
}

export interface ReviewableVisitView {
  visit_id: string;
  booking_code: string;
  destination_id: string;
  destination_name: string;
  visit_date: string | null;
  scanned_at: string | null;
}

export interface PointTransactionView {
  id: string;
  points: number;
  reason: PointReason;
  description: string;
  created_at: string | null;
}
