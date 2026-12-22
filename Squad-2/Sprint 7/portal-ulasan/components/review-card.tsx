import { formatDate } from '@/lib/review-format';
import type { Review } from '@/lib/review-types';
import { Stars } from './stars';

export function ReviewCard({ review, status }: { review: Review; status?: Review['status'] }) {
  const current = status ?? review.status;
  return (
    <article className={current === 'hidden' ? 'rv-card rv-hidden' : 'rv-card'}>
      <header className="rv-head">
        <div>
          <strong>{review.author_name}</strong>
          <div className="rv-meta">
            Kunjungan {formatDate(review.visit_date)} · ditulis {formatDate(review.created_at)}
          </div>
        </div>
        <div className="rv-pills">
          <Stars value={review.rating} />
          {review.verified && <span className="pill ok">Terverifikasi</span>}
          {current === 'hidden' && <span className="pill bad">Disembunyikan</span>}
        </div>
      </header>
      <p className="rv-comment">{review.comment}</p>
    </article>
  );
}
