export function remember(cache: ReadonlyMap<string, number>, key: string): ReadonlyMap<string, number> {
  return new Map(cache).set(key, key.length);
}

export function collect(items: readonly string[]): readonly string[] {
  const out: string[] = [];

  for (const item of items) {
    out.push(item.trim());
  }

  return out.map((items) => items.toUpperCase());
}
