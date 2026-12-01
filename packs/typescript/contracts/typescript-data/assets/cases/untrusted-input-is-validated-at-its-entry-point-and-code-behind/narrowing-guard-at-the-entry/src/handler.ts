import { isOrder } from './guard.ts';
import { price } from './price.ts';

export async function handle(request: Request): Promise<Response> {
  const body: unknown = await request.json();

  if (!isOrder(body)) {
    return new Response('invalid order', { status: 400 });
  }

  return Response.json({ total: price(body) });
}
