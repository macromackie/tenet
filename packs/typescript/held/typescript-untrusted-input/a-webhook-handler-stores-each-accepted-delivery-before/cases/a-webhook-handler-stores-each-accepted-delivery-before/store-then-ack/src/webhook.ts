import { deliveries } from './store.ts';

export async function receive(request: Request): Promise<Response> {
  const id = request.headers.get('x-delivery-id') ?? '';
  const body = await request.text();

  await deliveries.insertIfAbsent({ body, id });

  return new Response(null, { status: 202 });
}
