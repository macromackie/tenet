import { trace } from '@opentelemetry/api';

const tracer = trace.getTracer('shop');

export function handle(request: Request): Response {
  const span = tracer.startSpan(request.url);

  span.end();

  return new Response(null, { status: 204 });
}
