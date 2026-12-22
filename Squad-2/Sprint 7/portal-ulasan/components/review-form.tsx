'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { submitReview } from '@/lib/review-client';
import { COMMENT_MAX, POINTS_PER_REVIEW, validateReview } from '@/lib/review-rules';
import type { ReviewErrors } from '@/lib/review-rules';
import type { ReviewableVisit } from '@/lib/review-types';

export function ReviewForm({ visit, onSubmitted }: { visit: ReviewableVisit; onSubmitted: (points: number) => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<ReviewErrors>({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const fieldId = `comment-${visit.visit_id}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validateReview(rating, comment);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setServerError(null);
    const result = await submitReview({ visit_id: visit.visit_id, destination_id: visit.destination_id, rating, comment });
    setBusy(false);
    if (result.ok) onSubmitted(result.data.points_awarded);
    else setServerError(result.message);
  }

  return (
    <form className="rv-form" onSubmit={handleSubmit} noValidate>
      <div role="radiogroup" aria-label="Rating" className="rv-rate">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} bintang`} className={n <= rating ? 'rv-star on' : 'rv-star'} onClick={() => setRating(n)}>
            ★
          </button>
        ))}
      </div>
      {errors.rating && <p className="rv-error" role="alert">{errors.rating}</p>}

      <label htmlFor={fieldId} className="rv-label">Ceritakan kunjunganmu</label>
      <textarea id={fieldId} className="rv-textarea" rows={4} maxLength={COMMENT_MAX} value={comment} onChange={(e) => setComment(e.target.value)} aria-invalid={errors.comment ? true : undefined} />
      <div className="rv-count muted small">{comment.trim().length}/{COMMENT_MAX}</div>
      {errors.comment && <p className="rv-error" role="alert">{errors.comment}</p>}
      {serverError && <p className="rv-error" role="alert">{serverError}</p>}

      <div className="rv-actions">
        <button type="submit" className="primary-button" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim ulasan'}</button>
        <span className="muted small">Hingga +{POINTS_PER_REVIEW} poin, mengikuti batas poin harian.</span>
      </div>
    </form>
  );
}
