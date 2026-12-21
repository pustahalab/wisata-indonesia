import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class LockTokenCrypto {
  private readonly key = this.readKey();

  encrypt(value: unknown): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64')).join('.');
  }

  decrypt<T>(value: string): T {
    try {
      const [iv, tag, ciphertext] = value.split('.').map((part) => Buffer.from(part, 'base64'));
      const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString()) as T;
    } catch {
      throw new ServiceUnavailableException('Kunci reservasi tidak dapat dibuka');
    }
  }

  private readKey() {
    const encoded = process.env.CHECKOUT_LOCK_TOKEN_KEY;
    const key = encoded ? Buffer.from(encoded, 'base64') : Buffer.alloc(0);
    if (key.length !== 32) throw new ServiceUnavailableException('CHECKOUT_LOCK_TOKEN_KEY harus berisi 32 byte dalam base64');
    return key;
  }
}
