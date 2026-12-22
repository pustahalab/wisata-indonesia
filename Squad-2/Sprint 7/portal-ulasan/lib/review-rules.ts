export const COMMENT_MIN = 10;
export const COMMENT_MAX = 1000;
/** Usulan; angka final ditetapkan backend. Dipakai hanya untuk petunjuk di form. */
export const POINTS_PER_REVIEW = 10;

export type ReviewErrors = { rating?: string; comment?: string };

export function validateReview(rating: number, comment: string): ReviewErrors {
  const errors: ReviewErrors = {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Pilih rating 1 sampai 5.';
  const length = comment.trim().length;
  if (length < COMMENT_MIN) errors.comment = `Ulasan minimal ${COMMENT_MIN} karakter.`;
  else if (length > COMMENT_MAX) errors.comment = `Ulasan maksimal ${COMMENT_MAX} karakter.`;
  return errors;
}

export const LEVELS = [
  { name: 'Perintis', min: 0 },
  { name: 'Penjelajah', min: 100 },
  { name: 'Petualang', min: 300 },
  { name: 'Legenda', min: 600 },
] as const;

export type LevelInfo = {
  name: string;
  next: { name: string; min: number } | null;
  remaining: number;
  progress: number; // 0..1 menuju level berikutnya
};

export function levelFor(points: number): LevelInfo {
  const safe = Number.isFinite(points) ? Math.max(0, points) : 0;
  let index = 0;
  LEVELS.forEach((level, i) => {
    if (safe >= level.min) index = i;
  });
  const current = LEVELS[index];
  const next = LEVELS[index + 1] ?? null;
  if (!next) return { name: current.name, next: null, remaining: 0, progress: 1 };
  const span = next.min - current.min;
  return {
    name: current.name,
    next: { name: next.name, min: next.min },
    remaining: next.min - safe,
    progress: (safe - current.min) / span,
  };
}

export function averageRating(ratings: number[]): number {
  if (ratings.length === 0) return 0;
  const sum = ratings.reduce((a, b) => a + b, 0);
  return Math.round((sum / ratings.length) * 10) / 10;
}
