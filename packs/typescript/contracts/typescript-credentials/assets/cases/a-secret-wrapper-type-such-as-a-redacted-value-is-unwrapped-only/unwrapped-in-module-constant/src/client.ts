import { Secret } from './secret.ts';

const TOKEN = new Secret(process.env.API_TOKEN ?? '').reveal();

export const send = (url: string): Promise<Response> => fetch(url, { headers: { authorization: `Bearer ${TOKEN}` } });
