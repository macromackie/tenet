type Exporter = { readonly send: (name: string) => Promise<void> };

export async function traced<T>(exporter: Exporter, name: string, operation: () => Promise<T>): Promise<T> {
  const result = await operation();

  await exporter.send(name);

  return result;
}
