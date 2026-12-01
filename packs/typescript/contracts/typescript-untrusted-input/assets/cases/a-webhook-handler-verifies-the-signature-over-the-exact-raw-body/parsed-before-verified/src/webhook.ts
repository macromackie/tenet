import { createHmac, timingSafeEqual } from 'node:crypto';

const SECRETS: Record<string, string> = { alpha: 'placeholder-alpha', beta: 'placeholder-beta' };

export async function receive(request: Request): Promise<Response> {
  const text = await request.text();
  const event = JSON.parse(text) as { account: string; type: string };
  const expected = createHmac('sha256', SECRETS[event.account] ?? '').update(text).digest();
  const given = Buffer.from(request.headers.get('x-signature') ?? '', 'hex');

  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return new Response(null, { status: 401 });
  }

  return Response.json({ received: event.type });
}
