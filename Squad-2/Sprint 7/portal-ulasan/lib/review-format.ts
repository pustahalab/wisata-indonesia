export const DASH = '—';

export function formatDate(value: string | null | undefined): string {
  if (!value) return DASH;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return DASH;
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(date);
}

export function formatRating(value: number): string {
  return Number.isFinite(value) && value > 0 ? value.toFixed(1) : DASH;
}
