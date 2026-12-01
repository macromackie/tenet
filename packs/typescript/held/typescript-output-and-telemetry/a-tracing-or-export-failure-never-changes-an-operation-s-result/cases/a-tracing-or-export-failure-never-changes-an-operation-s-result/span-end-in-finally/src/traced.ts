type Span = { readonly end: () => void };
type Tracer = { readonly start: (name: string) => Span; readonly flush: () => Promise<void> };

export async function traced<T>(tracer: Tracer, name: string, operation: () => Promise<T>): Promise<T> {
  const span = tracer.start(name);

  try {
    return await operation();
  } finally {
    span.end();
    void tracer.flush().catch(() => undefined);
  }
}
