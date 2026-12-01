import { createHmac, timingSafeEqual } from 'node:crypto';

const SECRET = 'placeholder-secret';

export async function receive(request: Request): Promise<Response> {
  const raw = Buffer.from(await request.arrayBuffer());
  const expected = createHmac('sha256', SECRET).update(raw).digest();
  const given = Buffer.from(request.headers.get('x-signature') ?? '', 'hex');

  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return new Response(null, { status: 401 });
  }

  const event = JSON.parse(raw.toString('utf-8')) as { type: string };

  return Response.json({ received: event.type });
}
