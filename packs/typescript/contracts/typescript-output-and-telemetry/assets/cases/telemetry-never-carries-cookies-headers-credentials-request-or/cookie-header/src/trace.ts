import type { Span } from '@opentelemetry/api';

export function describe(span: Span, request: Request): void {
  span.setAttribute('http.route', '/orders/:id');
  span.setAttribute('http.request.header.cookie', request.headers.get('cookie') ?? '');
}
