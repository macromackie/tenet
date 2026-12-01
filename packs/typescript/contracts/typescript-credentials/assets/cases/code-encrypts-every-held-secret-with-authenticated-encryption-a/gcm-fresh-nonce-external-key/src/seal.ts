import { createCipheriv, randomBytes } from 'node:crypto';

export function seal(plain: string, key: Buffer): { ciphertext: string; nonce: string; tag: string } {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf-8'), cipher.final()]);

  return { ciphertext: ciphertext.toString('base64'), nonce: nonce.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}
