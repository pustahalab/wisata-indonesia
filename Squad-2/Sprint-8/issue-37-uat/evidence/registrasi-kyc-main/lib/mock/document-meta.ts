// Helper penyimpanan dan penyajian dokumen demo.
// Tipe file ditentukan dari signature byte, bukan nama atau MIME dari browser.

export type DetectedType = { mime: string; ext: string; inline: boolean };

const FALLBACK: DetectedType = { mime: 'application/octet-stream', ext: 'bin', inline: false };
export const MAX_DOCUMENT_SIZE = 200 * 1024;

export function detectType(bytes: Uint8Array): DetectedType {
  const starts = (sig: number[], offset = 0) =>
    sig.every((b, i) => bytes[offset + i] === b);

  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf', ext: 'pdf', inline: true };
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: 'png', inline: true };
  if (starts([0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg', inline: true };
  if (starts([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || starts([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) {
    return { mime: 'image/gif', ext: 'gif', inline: true };
  }
  if (bytes.length >= 12 && starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) {
    return { mime: 'image/webp', ext: 'webp', inline: true };
  }
  return FALLBACK;
}

/** Validasi signature dan konsistensi MIME browser bila MIME disediakan. */
export function validateDocumentBytes(bytes: Uint8Array, declaredMime: string): DetectedType | null {
  if (bytes.byteLength === 0) return null;
  const detected = detectType(bytes);
  // Format tak dikenal tetap dapat disimpan, tetapi selalu disajikan sebagai
  // application/octet-stream + attachment; MIME dari klien tidak dipercaya.
  if (detected === FALLBACK) return FALLBACK;
  if (declaredMime && declaredMime !== detected.mime && declaredMime !== 'application/octet-stream') return null;
  return detected;
}

/** Simpan nama aman dengan ekstensi yang mengikuti tipe byte aktual. */
export function safeFileName(name: string | undefined, fallbackBase: string, ext: string): string {
  const basename = (name ?? '').split(/[\\/]/).pop() ?? '';
  const withoutExtension = basename.replace(/\.[^.]*$/, '');
  const cleaned = withoutExtension
    .replace(/[\u0000-\u001f\u007f"\\/;:*?<>|]/g, '')
    .replace(/[^\w.\- ()]/g, '_')
    .trim()
    .replace(/\.+$/g, '')
    .slice(0, 100);
  const safeFallback = fallbackBase.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'document';
  const base = cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : safeFallback;
  if (ext === 'bin') {
    const originalExt = basename.match(/\.([a-zA-Z0-9]{1,10})$/)?.[1]?.toLowerCase();
    return originalExt ? `${base}.${originalExt}` : `${base}.bin`;
  }
  return `${base}.${ext}`;
}
