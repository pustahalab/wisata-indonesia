// Pembaca data di server. Mock secara default; REVIEWS_SOURCE=api memakai API Issue #32.
import { mockPoints, mockReviews, mockVisits } from './mock/reviews';
import { averageRating } from './review-rules';
import { mapDestinationReviews, mapPoints, mapVisit, mapReview, toList } from './review-mapper';
import type { DestinationReviews, PointSummary, Review, ReviewableVisit, ServiceResult } from './review-types';

const isApiMode = () => process.env.REVIEWS_SOURCE === 'api';

async function getJson(path: string, asAdmin = false): Promise<ServiceResult<unknown>> {
  const base = process.env.REVIEWS_API_URL;
  if (!base) return { ok: false, code: 'not_connected', message: 'REVIEWS_API_URL belum diisi di .env.local.' };
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    // PENDING-DECISION auth: mekanisme login wisatawan/admin belum disepakati.
    if (process.env.REVIEWS_API_TOKEN) headers.Authorization = `Bearer ${process.env.REVIEWS_API_TOKEN}`;
    // Khusus development: API Issue #32 membaca identitas dari header ini (diisi gateway di produksi).
    const devId = asAdmin ? process.env.REVIEWS_DEV_ADMIN_ID : process.env.REVIEWS_DEV_USER_ID;
    if (devId) headers['x-user-id'] = devId;
    if (devId && asAdmin) headers['x-user-role'] = 'admin';
    const response = await fetch(`${base}${path}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) return { ok: false, code: 'failed', message: `Server menjawab ${response.status}.` };
    return { ok: true, data: await response.json() };
  } catch {
    return { ok: false, code: 'failed', message: 'Server ulasan tidak menjawab.' };
  }
}

function fromApi<T>(result: ServiceResult<unknown>, map: (payload: unknown) => T): ServiceResult<T> {
  return result.ok ? { ok: true, data: map(result.data) } : result;
}

export async function getReviewableVisits(): Promise<ServiceResult<ReviewableVisit[]>> {
  if (!isApiMode()) return { ok: true, data: mockVisits };
  return fromApi(await getJson('/users/me/reviewable-visits'), (p) => toList(p).map(mapVisit));
}

export async function getDestinationReviews(destinationId: string): Promise<ServiceResult<DestinationReviews>> {
  if (!isApiMode()) {
    const reviews = mockReviews.filter((r) => r.destination_id === destinationId && r.status === 'published');
    return {
      ok: true,
      data: {
        destination_name: mockReviews.find((r) => r.destination_id === destinationId)?.destination_name ?? 'Destinasi',
        rating_avg: averageRating(reviews.map((r) => r.rating)),
        review_count: reviews.length,
        reviews,
      },
    };
  }
  return fromApi(await getJson(`/destinations/${encodeURIComponent(destinationId)}/reviews`), mapDestinationReviews);
}

export async function getPoints(): Promise<ServiceResult<PointSummary>> {
  if (!isApiMode()) return { ok: true, data: mockPoints };
  return fromApi(await getJson('/users/me/points'), mapPoints);
}

export async function getModerationQueue(): Promise<ServiceResult<Review[]>> {
  if (!isApiMode()) return { ok: true, data: mockReviews };
  return fromApi(await getJson('/admin/reviews', true), (p) => toList(p).map(mapReview));
}
