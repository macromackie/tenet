import { createCipheriv, createDecipheriv } from 'node:crypto';

export const seal = (key: Buffer, nonce: Buffer) => createCipheriv('aes-256-gcm', key, nonce);

export const open = (key: Buffer, nonce: Buffer) => createDecipheriv('aes-256-gcm', key, nonce);
