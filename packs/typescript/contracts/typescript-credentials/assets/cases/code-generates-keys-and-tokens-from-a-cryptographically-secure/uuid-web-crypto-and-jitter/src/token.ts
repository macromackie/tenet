import { randomUUID } from 'node:crypto';

export const sessionToken = (): string => randomUUID();

export const apiKey = (): string => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');

export const retryDelayMs = (attempt: number): number => 100 * 2 ** attempt * (1 + Math.random());
