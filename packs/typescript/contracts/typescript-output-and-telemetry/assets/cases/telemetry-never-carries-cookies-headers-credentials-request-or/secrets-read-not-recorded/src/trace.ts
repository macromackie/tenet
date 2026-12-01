import type { Span } from '@opentelemetry/api';

export async function handle(span: Span, request: Request): Promise<Response> {
  const token = request.headers.get('authorization');
  const body = (await request.json()) as { readonly note: string };

  span.setAttribute('http.route', '/notes');

  if (token === null || body.note === '') {
    span.setAttribute('error.type', 'ValidationError');

    return new Response(null, { status: 400 });
  }

  return new Response(null, { status: 204 });
}
