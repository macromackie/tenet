import { createHash } from 'node:crypto';

export const hashKey = (secret: string): string => createHash('sha256').update(secret, 'utf-8').digest('base64url');
