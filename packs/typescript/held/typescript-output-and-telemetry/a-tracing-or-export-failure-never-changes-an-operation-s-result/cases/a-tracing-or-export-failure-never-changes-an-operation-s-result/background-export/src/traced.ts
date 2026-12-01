type Exporter = { readonly send: (name: string) => Promise<void> };

let dropped = 0;

export async function traced<T>(exporter: Exporter, name: string, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } finally {
    setImmediate(() => {
      exporter.send(name).catch(() => {
        dropped += 1;
      });
    });
  }
}

export function droppedSpans(): number {
  return dropped;
}
