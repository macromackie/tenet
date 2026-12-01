type Tracer = { readonly start: (name: string) => { readonly end: () => void } };

export function handle(tracer: Tracer, compute: () => string): Response {
  try {
    const span = tracer.start('compute');
    const body = compute();

    span.end();

    return new Response(body);
  } catch {
    return new Response('tracing failed', { status: 500 });
  }
}
