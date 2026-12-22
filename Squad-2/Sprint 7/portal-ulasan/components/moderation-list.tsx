'use client';

import { useState } from 'react';
import { setReviewStatus } from '@/lib/review-client';
import type { Review, ReviewStatus } from '@/lib/review-types';
import { ReviewCard } from './review-card';

export function ModerationList({ reviews }: { reviews: Review[] }) {
  const [statuses, setStatuses] = useState<Record<string, ReviewStatus>>(() => Object.fromEntries(reviews.map((r) => [r.review_id, r.status])));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hiddenCount = Object.values(statuses).filter((s) => s === 'hidden').length;

  async function toggle(review: Review) {
    const next: ReviewStatus = statuses[review.review_id] === 'hidden' ? 'published' : 'hidden';
    setBusyId(review.review_id);
    setError(null);
    const result = await setReviewStatus(review.review_id, next);
    setBusyId(null);
    if (result.ok) setStatuses((prev) => ({ ...prev, [review.review_id]: next }));
    else setError(result.message);
  }

  return (
    <>
      <p className="muted small" role="status" aria-live="polite">{reviews.length} ulasan · {hiddenCount} disembunyikan</p>
      {error && <p className="rv-error" role="alert">{error}</p>}
      <ul className="rv-list">
        {reviews.map((review) => {
          const status = statuses[review.review_id];
          return (
            <li key={review.review_id} className="rv-mod">
              <ReviewCard review={review} status={status} />
              <div className="rv-mod-actions">
                <span className="muted small">{review.destination_name}</span>
                <button type="button" className="secondary-button" disabled={busyId === review.review_id} onClick={() => toggle(review)}>
                  {status === 'hidden' ? 'Pulihkan' : 'Sembunyikan'}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
