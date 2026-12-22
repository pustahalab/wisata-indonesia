import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { isUuid } from './review-policy';

// PENDING-DECISION auth: autentikasi belum disepakati tim. Untuk sementara identitas dibaca dari header
// x-user-id dan x-user-role yang HARUS diisi gateway/JWT guard. API ini tidak boleh diekspos langsung ke publik
// sebelum guard sungguhan dipasang, karena header ini bisa dipalsukan.
export function requireUser(userId: string | undefined): string {
  // Di produksi header identitas ditolak, kecuali operator menyatakan ada gateway yang menimpanya.
  if (process.env.NODE_ENV === 'production' && process.env.TRUST_IDENTITY_HEADERS !== 'true') {
    throw new ServiceUnavailableException('Autentikasi produksi belum dikonfigurasi');
  }
  if (!isUuid(userId)) throw new UnauthorizedException('Header x-user-id wajib berisi UUID pengguna');
  return userId;
}

export function requireAdmin(userId: string | undefined, role: string | undefined): string {
  const id = requireUser(userId);
  if (role !== 'admin') throw new ForbiddenException('Hanya admin yang boleh melakukan ini');
  return id;
}
