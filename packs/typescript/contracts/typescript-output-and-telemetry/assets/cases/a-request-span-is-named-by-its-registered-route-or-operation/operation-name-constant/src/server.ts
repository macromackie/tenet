import { trace } from '@opentelemetry/api';

const tracer = trace.getTracer('shop');

export function handle(request: Request): Response {
  const url = new URL(request.url);
  const operation = url.pathname.startsWith('/orders/') ? 'orders.get' : 'unknown';
  const span = tracer.startSpan(operation);

  span.end();

  return new Response(null, { status: 204 });
}
