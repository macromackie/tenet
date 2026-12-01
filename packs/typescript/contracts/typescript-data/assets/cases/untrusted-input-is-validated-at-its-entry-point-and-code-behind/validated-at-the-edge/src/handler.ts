import { parseOrder } from './order.ts';
import { price } from './price.ts';

export async function handle(request: Request): Promise<Response> {
  const order = parseOrder(await request.json());

  return Response.json({ total: price(order) });
}
