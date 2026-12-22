// Aturan murni (tanpa database dan tanpa Nest) agar mudah diuji.
import type { ReviewStatus } from '../common/contracts';

export const COMMENT_MIN = 10;
export const COMMENT_MAX = 1000;
export const MAX_PAGE_SIZE = 50;
export const DEFAULT_PAGE_SIZE = 20;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_RE.test(value);

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

export interface ReviewInput {
  visitId: string;
  rating: number;
  comment: string;
}

export function parseReviewInput(body: unknown): ParseResult<ReviewInput> {
  const raw: Record<string, unknown> = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (!isUuid(raw.visit_id)) return { ok: false, message: 'visit_id harus berupa UUID yang valid' };
  const rating = raw.rating;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, message: 'rating harus bilangan bulat 1 sampai 5' };
  }
  if (typeof raw.comment !== 'string') return { ok: false, message: 'comment wajib diisi' };
  const comment = raw.comment.trim();
  if (comment.length < COMMENT_MIN) return { ok: false, message: `comment minimal ${COMMENT_MIN} karakter` };
  if (comment.length > COMMENT_MAX) return { ok: false, message: `comment maksimal ${COMMENT_MAX} karakter` };
  return { ok: true, value: { visitId: raw.visit_id, rating, comment } };
}

export function parseStatus(value: unknown): ReviewStatus | null {
  return value === 'published' || value === 'hidden' ? value : null;
}

export interface PointConfig {
  review: number;
  approval: number;
  dailyCap: number;
}

function readInt(value: string | undefined, fallback: number, min: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min ? parsed : fallback;
}

/** Nilai tidak valid jatuh ke bawaan (10, 50, 30). */
export function readPointConfig(env: Record<string, string | undefined>): PointConfig {
  return {
    review: readInt(env.REVIEW_POINTS, 10, 1),
    approval: readInt(env.APPROVAL_POINTS, 50, 1),
    dailyCap: readInt(env.REVIEW_DAILY_POINT_CAP, 30, 0),
  };
}

/** Poin yang boleh diberikan untuk satu ulasan, memperhitungkan batas harian. */
export function reviewPointsToAward(earnedToday: number, config: PointConfig): number {
  return Math.max(0, Math.min(config.review, config.dailyCap - Math.max(0, earnedToday)));
}

/** Nama untuk ditampilkan publik: nama depan + inisial nama berikutnya. */
export function displayName(fullName: string | null | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Wisatawan';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1].charAt(0).toUpperCase()}.`;
}

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
