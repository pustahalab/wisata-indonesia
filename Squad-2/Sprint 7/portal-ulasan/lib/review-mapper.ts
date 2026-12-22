import type { DestinationReviews, PointSummary, PointTransaction, Review, ReviewableVisit } from './review-types';

type Raw = Record<string, unknown>;

const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' && v.trim() ? v : fallback);
const nullableStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const DASH_CODE = '—';
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Menerima array langsung atau { items: [...] }. */
export function toList(payload: unknown): Raw[] {
  const list = Array.isArray(payload) ? payload : isRaw(payload) && Array.isArray(payload.items) ? payload.items : [];
  return list.filter(isRaw);
}

export function mapReview(raw: Raw): Review {
  return {
    review_id: str(raw.review_id),
    destination_id: str(raw.destination_id),
    destination_name: str(raw.destination_name, 'Destinasi'),
    rating: Math.min(5, Math.max(1, Math.round(num(raw.rating)) || 1)),
    comment: str(raw.comment),
    verified: raw.verified === true,
    author_name: str(raw.author_name, 'Wisatawan'),
    visit_date: nullableStr(raw.visit_date),
    created_at: nullableStr(raw.created_at),
    status: raw.status === 'hidden' ? 'hidden' : 'published',
  };
}

export function mapDestinationReviews(payload: unknown): DestinationReviews {
  const raw: Raw = isRaw(payload) ? payload : {};
  const reviews = toList(payload).map(mapReview);
  return {
    destination_name: str(raw.destination_name, reviews[0]?.destination_name ?? 'Destinasi'),
    rating_avg: num(raw.rating_avg),
    review_count: num(raw.review_count) || reviews.length,
    reviews,
  };
}

export function mapVisit(raw: Raw): ReviewableVisit {
  return {
    visit_id: str(raw.visit_id),
    booking_code: str(raw.booking_code, DASH_CODE),
    destination_id: str(raw.destination_id),
    destination_name: str(raw.destination_name, 'Destinasi'),
    visit_date: nullableStr(raw.visit_date),
    scanned_at: nullableStr(raw.scanned_at),
  };
}
const REASONS: PointTransaction['reason'][] = ['review_posted', 'destination_approved', 'adjustment'];

export function mapPoints(payload: unknown): PointSummary {
  const raw: Raw = isRaw(payload) ? payload : {};
  return {
    balance: Math.max(0, num(raw.balance)),
    transactions: toList(payload).map((t) => ({
      id: str(t.id),
      points: num(t.points),
      reason: REASONS.find((r) => r === t.reason) ?? 'adjustment',
      description: str(t.description, 'Perubahan poin'),
      created_at: nullableStr(t.created_at),
    })),
  };
}
