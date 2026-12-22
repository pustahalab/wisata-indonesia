'use client';

import { useState } from 'react';
import { formatDate } from '@/lib/review-format';
import type { ReviewableVisit } from '@/lib/review-types';
import { ReviewForm } from './review-form';

export function VisitList({ visits, initialOpenId }: { visits: ReviewableVisit[]; initialOpenId?: string }) {
  const [openId, setOpenId] = useState<string | null>(initialOpenId ?? null);
  const [awarded, setAwarded] = useState<Record<string, number>>({});
  const doneCount = Object.keys(awarded).length;

  return (
    <>
      <p className="muted small" role="status" aria-live="polite">
        {doneCount > 0 ? `Terima kasih, ${doneCount} ulasan terkirim.` : `${visits.length} kunjungan menunggu ulasan`}
      </p>
      <ul className="rv-list">
        {visits.map((visit) => {
          const points = awarded[visit.visit_id];
          const isOpen = openId === visit.visit_id && points === undefined;
          return (
            <li key={visit.visit_id} className="rv-card">
              <div className="rv-head">
                <div>
                  <strong>{visit.destination_name}</strong>
                  <div className="rv-meta">
                    {visit.booking_code} · kunjungan {formatDate(visit.visit_date)} · tiket dipindai {formatDate(visit.scanned_at)}
                  </div>
                </div>
                {points !== undefined ? (
                  <span className="pill ok">Terkirim · +{points} poin</span>
                ) : (
                  <button type="button" className="secondary-button" aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? null : visit.visit_id)}>
                    {isOpen ? 'Tutup' : 'Tulis ulasan'}
                  </button>
                )}
              </div>
              {isOpen && (
                <ReviewForm
                  visit={visit}
                  onSubmitted={(p) => {
                    setAwarded((prev) => ({ ...prev, [visit.visit_id]: p }));
                    setOpenId(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
