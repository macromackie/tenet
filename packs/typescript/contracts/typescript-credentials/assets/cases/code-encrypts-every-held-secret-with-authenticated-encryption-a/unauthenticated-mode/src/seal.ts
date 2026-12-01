import { createCipheriv, randomBytes } from 'node:crypto';

export function seal(plain: string, key: Buffer): { ciphertext: string; nonce: string } {
  const nonce = randomBytes(16);
  const cipher = createCipheriv('aes-256-cbc', key, nonce);

  return { ciphertext: Buffer.concat([cipher.update(plain, 'utf-8'), cipher.final()]).toString('base64'), nonce: nonce.toString('base64') };
}
