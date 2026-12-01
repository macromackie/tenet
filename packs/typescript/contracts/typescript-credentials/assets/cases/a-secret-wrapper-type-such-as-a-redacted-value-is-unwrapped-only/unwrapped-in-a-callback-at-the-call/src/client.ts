import type { Secret } from './secret.ts';

const bearer = (value: string): Record<string, string> => ({ authorization: `Bearer ${value}` });

export const send = (url: string, token: Secret): Promise<Response> => fetch(url, { headers: bearer(token.reveal()) });
