import { trace } from '@opentelemetry/api';

const tracer = trace.getTracer('shop');

export function handle(request: Request, match: { readonly pattern: string }): Response {
  const span = tracer.startSpan(`${request.method} ${match.pattern}`);

  span.end();

  return new Response(null, { status: 204 });
}
