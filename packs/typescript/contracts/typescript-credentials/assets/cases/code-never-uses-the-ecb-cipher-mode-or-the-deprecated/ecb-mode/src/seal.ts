import { createCipheriv } from 'node:crypto';

export const seal = (key: Buffer) => createCipheriv('aes-128-ecb', key, null);

export const sealWide = (key: Buffer, bits: number) => createCipheriv(`aes-${bits}-ecb`, key, null);
