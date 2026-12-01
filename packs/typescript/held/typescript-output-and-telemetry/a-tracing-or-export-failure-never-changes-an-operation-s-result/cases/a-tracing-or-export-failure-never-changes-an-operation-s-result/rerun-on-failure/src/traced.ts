type Tracer = { readonly wrap: <T>(name: string, operation: () => Promise<T>) => Promise<T> };

export async function traced<T>(tracer: Tracer, name: string, operation: () => Promise<T>): Promise<T> {
  try {
    return await tracer.wrap(name, operation);
  } catch {
    return operation();
  }
}
