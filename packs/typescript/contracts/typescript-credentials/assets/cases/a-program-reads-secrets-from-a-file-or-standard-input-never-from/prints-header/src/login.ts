import { readFileSync } from 'node:fs';

const token = readFileSync(0, 'utf-8').trim();
const headers = { authorization: `Bearer ${token}` };

console.log('sending request with', headers);
