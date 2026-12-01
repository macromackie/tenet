import { randomUUID } from 'node:crypto';
import { deliveries } from './store.ts';

export async function receive(request: Request): Promise<Response> {
  const body = await request.text();

  await deliveries.insert({ body, id: randomUUID() });

  return new Response(null, { status: 202 });
}
