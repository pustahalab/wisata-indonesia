/** Menghapus spasi dan tanda hubung dari input nomor rekening. */
export function normalizeAccountNumber(value: string): string {
  return value.replace(/[\s-]/g, '');
}

/** Contoh: "1234567890" menjadi "•••• 7890". */
export function maskAccountNumber(value: string): string {
  const digits = normalizeAccountNumber(value);
  if (!digits) return '-';
  return `•••• ${digits.slice(-4)}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
