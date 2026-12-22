// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ModerationList } from '../components/moderation-list';
import { PointsPanel } from '../components/points-panel';
import { ReviewCard } from '../components/review-card';
import { ReviewForm } from '../components/review-form';
import { VisitList } from '../components/visit-list';
import { mockPoints, mockReviews, mockVisits } from '../lib/mock/reviews';

// Vitest tanpa globals tidak membersihkan DOM otomatis.
afterEach(cleanup);

describe('ReviewCard', () => {
  it('menampilkan label Terverifikasi dan isi ulasan', () => {
    render(<ReviewCard review={mockReviews[0]} />);
    expect(screen.getByText('Terverifikasi')).toBeTruthy();
    expect(screen.getByText('Dewi A.')).toBeTruthy();
  });

  it('ulasan yang disembunyikan diberi label Disembunyikan', () => {
    render(<ReviewCard review={mockReviews[3]} />);
    expect(screen.getByText('Disembunyikan')).toBeTruthy();
  });
});

describe('ReviewForm', () => {
  it('menolak kirim kosong dan menampilkan pesan kesalahan', () => {
    render(<ReviewForm visit={mockVisits[0]} onSubmitted={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Kirim ulasan' }));
    expect(screen.getByText('Pilih rating 1 sampai 5.')).toBeTruthy();
    expect(screen.getByText('Ulasan minimal 10 karakter.')).toBeTruthy();
  });
});

describe('VisitList', () => {
  it('form ulasan terbuka saat tombol Tulis ulasan ditekan', () => {
    render(<VisitList visits={mockVisits} />);
    expect(screen.queryByLabelText('Ceritakan kunjunganmu')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Tulis ulasan' })[0]);
    expect(screen.getByLabelText('Ceritakan kunjunganmu')).toBeTruthy();
  });
});

describe('ModerationList', () => {
  it('menyediakan tombol Sembunyikan untuk ulasan terbit dan Pulihkan untuk yang tersembunyi', () => {
    render(<ModerationList reviews={mockReviews} />);
    expect(screen.getAllByRole('button', { name: 'Sembunyikan' })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Pulihkan' })).toHaveLength(1);
  });
});

describe('PointsPanel', () => {
  it('menampilkan saldo, level, dan riwayat', () => {
    render(<PointsPanel summary={mockPoints} />);
    expect(screen.getByText('Penjelajah')).toBeTruthy();
    expect(screen.getByText('180 poin lagi menuju Petualang')).toBeTruthy();
    expect(screen.getAllByText('+10')).toHaveLength(2);
  });
});
