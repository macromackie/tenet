import type { Span } from '@opentelemetry/api';

export function describe(span: Span, input: { readonly route: string; readonly status: number; readonly error?: Error }): void {
  span.setAttributes({ 'http.response.status_code': input.status, 'http.route': input.route });

  if (input.error !== undefined) {
    span.setAttribute('error.type', input.error.name);
  }
}
