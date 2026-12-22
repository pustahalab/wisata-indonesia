import { describe, expect, it } from 'vitest';
import { averageRating, COMMENT_MAX, levelFor, validateReview } from '../lib/review-rules';

describe('validateReview', () => {
  it('menerima rating 1-5 dan komentar cukup panjang', () => {
    expect(validateReview(5, 'Pemandangan sangat bagus')).toEqual({});
  });

  it('menolak rating kosong, di luar 1-5, atau pecahan', () => {
    expect(validateReview(0, 'Pemandangan sangat bagus').rating).toBeTruthy();
    expect(validateReview(6, 'Pemandangan sangat bagus').rating).toBeTruthy();
    expect(validateReview(3.5, 'Pemandangan sangat bagus').rating).toBeTruthy();
  });

  it('menolak komentar terlalu pendek atau hanya spasi', () => {
    expect(validateReview(4, 'bagus').comment).toBeTruthy();
    expect(validateReview(4, '            ').comment).toBeTruthy();
  });

  it('menolak komentar lebih dari batas', () => {
    expect(validateReview(4, 'a'.repeat(COMMENT_MAX + 1)).comment).toBeTruthy();
    expect(validateReview(4, 'a'.repeat(COMMENT_MAX))).toEqual({});
  });
});

describe('levelFor', () => {
  it('level awal dan progres menuju level berikutnya', () => {
    const info = levelFor(0);
    expect(info.name).toBe('Perintis');
    expect(info.next?.name).toBe('Penjelajah');
    expect(info.remaining).toBe(100);
    expect(info.progress).toBe(0);
  });

  it('naik level tepat di batasnya', () => {
    expect(levelFor(100).name).toBe('Penjelajah');
    expect(levelFor(120).remaining).toBe(180);
    expect(levelFor(300).name).toBe('Petualang');
  });

  it('level tertinggi tidak punya level berikutnya', () => {
    const info = levelFor(5000);
    expect(info.name).toBe('Legenda');
    expect(info.next).toBeNull();
    expect(info.progress).toBe(1);
  });

  it('nilai negatif atau tidak valid diperlakukan sebagai 0', () => {
    expect(levelFor(-5).name).toBe('Perintis');
    expect(levelFor(Number.NaN).name).toBe('Perintis');
  });
});

describe('averageRating', () => {
  it('rata-rata satu desimal, kosong menjadi 0', () => {
    expect(averageRating([5, 4, 3])).toBe(4);
    expect(averageRating([5, 4])).toBe(4.5);
    expect(averageRating([])).toBe(0);
  });
});
