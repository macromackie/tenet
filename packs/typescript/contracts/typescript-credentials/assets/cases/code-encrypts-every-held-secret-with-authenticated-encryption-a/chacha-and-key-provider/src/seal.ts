import { createCipheriv, randomBytes } from 'node:crypto';

export interface KeyProvider {
  readonly current: () => Buffer;
}

export function seal(plain: string, { keys }: { keys: KeyProvider }): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('chacha20-poly1305', keys.current(), nonce, { authTagLength: 16 });

  return Buffer.concat([nonce, cipher.update(plain, 'utf-8'), cipher.final(), cipher.getAuthTag()]);
}
