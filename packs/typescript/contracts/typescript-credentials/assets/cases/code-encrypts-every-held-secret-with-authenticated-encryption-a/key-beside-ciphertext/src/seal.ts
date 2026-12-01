import { createCipheriv, randomBytes } from 'node:crypto';

export const rows: Record<string, string>[] = [];

export function saveSecret(id: string, plain: string): void {
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf-8'), cipher.final()]);

  rows.push({ ciphertext: ciphertext.toString('base64'), id, key: key.toString('base64'), nonce: nonce.toString('base64'), tag: cipher.getAuthTag().toString('base64') });
}
