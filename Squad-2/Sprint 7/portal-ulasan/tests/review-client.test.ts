import { describe, expect, it } from 'vitest';
import { setReviewStatus, submitReview } from '../lib/review-client';

// NEXT_PUBLIC_REVIEWS_API_URL tidak diisi saat tes, jadi client berjalan dalam mode simulasi.
describe('review-client (mode simulasi)', () => {
  it('kirim ulasan berhasil dan mengembalikan poin', async () => {
    const result = await submitReview({ visit_id: 'v1', destination_id: 'd1', rating: 5, comment: 'Bagus sekali tempatnya' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.points_awarded).toBe(10);
  });

  it('moderasi mengembalikan status yang diminta', async () => {
    const hidden = await setReviewStatus('r1', 'hidden');
    expect(hidden.ok).toBe(true);
    if (hidden.ok) expect(hidden.data.status).toBe('hidden');
  });
});
