import { createCipheriv } from 'node:crypto';

const NONCE = Buffer.alloc(12);

export function seal(plain: string, key: Buffer): { ciphertext: string; tag: string } {
  const cipher = createCipheriv('aes-256-gcm', key, NONCE);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf-8'), cipher.final()]);

  return { ciphertext: ciphertext.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}
