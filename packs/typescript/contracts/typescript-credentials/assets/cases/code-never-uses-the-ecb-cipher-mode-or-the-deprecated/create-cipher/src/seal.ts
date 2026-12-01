import { createCipher } from 'node:crypto';

export const seal = (password: string) => createCipher('aes-256-cbc', password);
