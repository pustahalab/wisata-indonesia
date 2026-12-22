import { describe, expect, it } from 'vitest';
import { mapDestinationReviews, mapPoints, mapReview, mapVisit, toList } from '../lib/review-mapper';

describe('mapReview', () => {
  it('memetakan respons lengkap', () => {
    const review = mapReview({ review_id: 'r1', destination_id: 'd1', destination_name: 'Kawah Bromo', rating: 5, comment: 'Bagus sekali', verified: true, author_name: 'Dewi', visit_date: '2026-12-06', created_at: '2026-12-07T09:10:00+07:00', status: 'published' });
    expect(review.rating).toBe(5);
    expect(review.verified).toBe(true);
    expect(review.status).toBe('published');
  });

  it('mengisi nilai bawaan yang aman untuk field kosong', () => {
    const review = mapReview({ review_id: 'r2', rating: 99 });
    expect(review.author_name).toBe('Wisatawan');
    expect(review.destination_name).toBe('Destinasi');
    expect(review.rating).toBe(5);
    expect(review.verified).toBe(false);
    expect(review.visit_date).toBeNull();
    expect(review.status).toBe('published');
  });

  it('status selain hidden dianggap published, verified harus tepat true', () => {
    expect(mapReview({ status: 'hidden' }).status).toBe('hidden');
    expect(mapReview({ status: 'aneh', verified: 'true' }).status).toBe('published');
    expect(mapReview({ verified: 'true' }).verified).toBe(false);
  });
});

describe('toList dan mapDestinationReviews', () => {
  it('menerima array maupun { items }', () => {
    expect(toList([{ a: 1 }])).toHaveLength(1);
    expect(toList({ items: [{ a: 1 }, { a: 2 }] })).toHaveLength(2);
    expect(toList(null)).toHaveLength(0);
    expect(toList({ items: 'x' })).toHaveLength(0);
  });

  it('memakai rating_avg dan review_count dari API, bukan menghitung ulang', () => {
    const result = mapDestinationReviews({ destination_name: 'Kawah Bromo', rating_avg: '4.3', review_count: 120, items: [{ review_id: 'r1', rating: 5 }] });
    expect(result.rating_avg).toBe(4.3);
    expect(result.review_count).toBe(120);
    expect(result.reviews).toHaveLength(1);
  });
});

describe('mapVisit dan mapPoints', () => {
  it('kunjungan tanpa kode booking tampil sebagai —', () => {
    expect(mapVisit({ visit_id: 'v1' }).booking_code).toBe('—');
  });

  it('poin: saldo tidak negatif dan alasan tak dikenal menjadi adjustment', () => {
    const summary = mapPoints({ balance: -4, items: [{ id: 'p1', points: 10, reason: 'review_posted' }, { id: 'p2', points: 5, reason: 'lain' }] });
    expect(summary.balance).toBe(0);
    expect(summary.transactions[0].reason).toBe('review_posted');
    expect(summary.transactions[1].reason).toBe('adjustment');
  });
});
