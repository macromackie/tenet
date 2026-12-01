import { createHmac } from 'node:crypto';

const SECRET = 'placeholder-secret';

export async function receive(request: Request): Promise<Response> {
  const text = await request.text();
  const expected = createHmac('sha256', SECRET).update(text).digest('hex');

  if (expected !== request.headers.get('x-signature')) {
    return new Response(null, { status: 401 });
  }

  const event = JSON.parse(text) as { type: string };

  return Response.json({ received: event.type });
}
