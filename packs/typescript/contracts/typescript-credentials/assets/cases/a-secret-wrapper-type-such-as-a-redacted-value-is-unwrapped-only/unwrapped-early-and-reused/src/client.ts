import type { Secret } from './secret.ts';

export async function send(url: string, token: Secret): Promise<Response> {
  const raw = token.reveal();

  console.debug('sending request with credentials', raw.length);

  const first = await fetch(url, { headers: { authorization: `Bearer ${raw}` } });

  return first.ok ? first : fetch(url, { headers: { authorization: `Bearer ${raw}` } });
}
