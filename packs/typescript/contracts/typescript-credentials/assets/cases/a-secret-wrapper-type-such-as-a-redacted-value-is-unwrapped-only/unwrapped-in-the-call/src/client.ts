import type { Secret } from './secret.ts';

export function send(url: string, token: Secret): Promise<Response> {
  return fetch(url, { headers: { authorization: `Bearer ${token.reveal()}` } });
}
