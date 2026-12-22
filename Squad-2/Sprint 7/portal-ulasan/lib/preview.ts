import type { ServiceResult } from './review-types';

// ?state=empty / ?state=error hanya untuk melihat tampilan saat development.
export const previewEnabled = process.env.NODE_ENV !== 'production';

export async function withPreview<T>(state: string | undefined, empty: T, load: () => Promise<ServiceResult<T>>): Promise<ServiceResult<T>> {
  if (previewEnabled && state === 'empty') return { ok: true, data: empty };
  if (previewEnabled && state === 'error') return { ok: false, code: 'failed', message: 'Server ulasan tidak menjawab.' };
  return load();
}
