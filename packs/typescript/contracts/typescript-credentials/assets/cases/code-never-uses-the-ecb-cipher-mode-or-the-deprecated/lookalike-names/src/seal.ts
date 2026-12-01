import { createCipheriv, getCiphers } from 'node:crypto';

// createCipher and aes-128-ecb are not used here.
const createCipherSuite = (key: Buffer, nonce: Buffer) => createCipheriv('aes-256-gcm', key, nonce);

export const NOTE = 'ecb';

export const REASON = 'decrypt-ecb-notes';

export const known = (name: string) => getCiphers().includes(name);

export const suite = createCipherSuite;
