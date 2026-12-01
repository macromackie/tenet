import { readFileSync } from 'node:fs';

export const CONFIG = readFileSync('config.json', 'utf-8');
