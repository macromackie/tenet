import type { Span } from '@opentelemetry/api';

export function describe(span: Span, error: Error): void {
  span.setAttribute('error.type', error.name);
  span.setAttribute('error.message', error.message);
}
