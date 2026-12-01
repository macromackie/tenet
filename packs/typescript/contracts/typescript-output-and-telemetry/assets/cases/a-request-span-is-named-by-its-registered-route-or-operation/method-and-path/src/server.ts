import { trace } from '@opentelemetry/api';

const tracer = trace.getTracer('shop');

export function handle(request: Request): Response {
  const url = new URL(request.url);
  const span = tracer.startSpan(`${request.method} ${url.pathname}`);

  span.end();

  return new Response(null, { status: 204 });
}
