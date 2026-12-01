import type { Span } from '@opentelemetry/api';

export function describe(span: Span, user: { readonly email: string; readonly plan: string }): void {
  span.setAttributes({ 'enduser.email': user.email, 'tenant.plan': user.plan });
}
