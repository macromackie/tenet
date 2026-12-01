import crypto from 'node:crypto';

export const open = (password: string) => crypto.createDecipher('aes-256-cbc', password);
