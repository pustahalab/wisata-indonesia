import { formatRating } from '@/lib/review-format';
import { Stars } from './stars';

export function RatingSummary({ average, count }: { average: number; count: number }) {
  return (
    <section className="panel rv-summary" aria-label="Ringkasan rating">
      <div className="rv-score">{formatRating(average)}</div>
      <div>
        <Stars value={average} />
        <div className="muted small">dari {count} ulasan terverifikasi</div>
      </div>
    </section>
  );
}
