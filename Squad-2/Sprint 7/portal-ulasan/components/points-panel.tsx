import { formatDate } from '@/lib/review-format';
import { levelFor } from '@/lib/review-rules';
import type { PointSummary } from '@/lib/review-types';

export function PointsPanel({ summary }: { summary: PointSummary }) {
  const level = levelFor(summary.balance);
  const percent = Math.round(level.progress * 100);
  return (
    <>
      <section className="panel rv-points">
        <div className="rv-balance">{summary.balance}<span> poin</span></div>
        <div className="rv-level">Level <strong>{level.name}</strong></div>
        <div className="rv-bar" role="progressbar" aria-label="Kemajuan level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className="rv-bar-fill" style={{ width: `${percent}%` }} />
        </div>
        <p className="muted small">
          {level.next ? `${level.remaining} poin lagi menuju ${level.next.name}` : 'Kamu sudah di level tertinggi.'}
        </p>
      </section>
      <h2 className="rv-sub">Riwayat poin</h2>
      {summary.transactions.length === 0 ? (
        <p className="muted">Belum ada poin. Tulis ulasan setelah berkunjung untuk mendapatkannya.</p>
      ) : (
        <ul className="rv-list">
          {summary.transactions.map((t) => (
            <li key={t.id} className="rv-card rv-tx">
              <div>
                <strong>{t.description}</strong>
                <div className="rv-meta">{formatDate(t.created_at)}</div>
              </div>
              <span className={t.points >= 0 ? 'pill ok' : 'pill bad'}>{t.points >= 0 ? `+${t.points}` : t.points}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
