// Aksi dari browser (kirim ulasan, moderasi). Tanpa NEXT_PUBLIC_REVIEWS_API_URL berjalan sebagai simulasi.
import { POINTS_PER_REVIEW } from './review-rules';
import type { ReviewStatus } from './review-types';

export type ActionResult<T> = { ok: true; data: T } | { ok: false; message: string };

export type SubmitReviewInput = { visit_id: string; destination_id: string; rating: number; comment: string };

const base = () => process.env.NEXT_PUBLIC_REVIEWS_API_URL;
const wait = () => new Promise<void>((resolve) => setTimeout(resolve, process.env.NODE_ENV === 'test' ? 0 : 400));

async function send(method: string, path: string, body: unknown, asAdmin = false): Promise<ActionResult<Record<string, unknown>>> {
  try {
    // Khusus development: header identitas yang di produksi diisi gateway.
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const devId = asAdmin ? process.env.NEXT_PUBLIC_REVIEWS_DEV_ADMIN_ID : process.env.NEXT_PUBLIC_REVIEWS_DEV_USER_ID;
    if (devId) headers['x-user-id'] = devId;
    if (devId && asAdmin) headers['x-user-role'] = 'admin';
    const response = await fetch(`${base()}${path}`, {
      method,
      headers,
      credentials: 'include', // PENDING-DECISION auth
      body: JSON.stringify(body),
    });
    const payload: unknown = await response.json().catch(() => ({}));
    const data = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {};
    if (!response.ok) return { ok: false, message: typeof data.message === 'string' ? data.message : 'Permintaan ditolak server.' };
    return { ok: true, data };
  } catch {
    return { ok: false, message: 'Tidak dapat menghubungi server.' };
  }
}

export async function submitReview(input: SubmitReviewInput): Promise<ActionResult<{ points_awarded: number }>> {
  if (!base()) {
    await wait();
    return { ok: true, data: { points_awarded: POINTS_PER_REVIEW } };
  }
  const result = await send('POST', `/destinations/${encodeURIComponent(input.destination_id)}/reviews`, {
    visit_id: input.visit_id,
    rating: input.rating,
    comment: input.comment.trim(),
  });
  if (!result.ok) return result;
  const awarded = Number(result.data.points_awarded);
  return { ok: true, data: { points_awarded: Number.isFinite(awarded) ? awarded : 0 } };
}

export async function setReviewStatus(reviewId: string, status: ReviewStatus): Promise<ActionResult<{ status: ReviewStatus }>> {
  if (!base()) {
    await wait();
    return { ok: true, data: { status } };
  }
  const result = await send('PATCH', `/reviews/${encodeURIComponent(reviewId)}/status`, { status }, true);
  return result.ok ? { ok: true, data: { status } } : result;
}

/** Dipanggil SETELAH admin mengubah status destinasi menjadi approved. Aman diulang. */
export async function awardApprovalPoints(destinationId: string): Promise<ActionResult<{ points_awarded: number; already_awarded: boolean }>> {
  if (!base()) {
    await wait();
    return { ok: true, data: { points_awarded: 50, already_awarded: false } };
  }
  const result = await send('POST', `/admin/destinations/${encodeURIComponent(destinationId)}/approval-points`, {}, true);
  if (!result.ok) return result;
  return { ok: true, data: { points_awarded: Number(result.data.points_awarded) || 0, already_awarded: result.data.already_awarded === true } };
}
