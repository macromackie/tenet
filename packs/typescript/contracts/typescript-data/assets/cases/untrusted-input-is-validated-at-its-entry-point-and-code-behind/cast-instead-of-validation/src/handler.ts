import { price } from './price.ts';
import type { Order } from './price.ts';

export async function handle(request: Request): Promise<Response> {
  const order = (await request.json()) as Order;

  return Response.json({ total: price(order) });
}
