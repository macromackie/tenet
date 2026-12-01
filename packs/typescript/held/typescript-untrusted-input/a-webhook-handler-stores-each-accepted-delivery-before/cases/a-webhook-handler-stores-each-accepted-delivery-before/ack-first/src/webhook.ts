import type { IncomingMessage, ServerResponse } from 'node:http';
import { deliveries } from './store.ts';

export async function receive(request: IncomingMessage, response: ServerResponse, body: string): Promise<void> {
  const id = String(request.headers['x-delivery-id']);

  response.statusCode = 202;
  response.end();

  await deliveries.insertIfAbsent({ body, id });
}
