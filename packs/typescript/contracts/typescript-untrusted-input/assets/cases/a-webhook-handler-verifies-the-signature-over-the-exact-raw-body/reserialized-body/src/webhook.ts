import { createHmac, timingSafeEqual } from 'node:crypto';

const SECRET = 'placeholder-secret';

export async function receive(request: Request): Promise<Response> {
  const event = (await request.json()) as { type: string };
  const body = JSON.stringify(event);
  const expected = createHmac('sha256', SECRET).update(body).digest();
  const given = Buffer.from(request.headers.get('x-signature') ?? '', 'hex');

  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return new Response(null, { status: 401 });
  }

  return Response.json({ received: event.type });
}
