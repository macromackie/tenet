const cache = new Map<string, string>();

export function userName(id: string, load: (id: string) => string): string {
  const known = cache.get(id);

  if (known !== undefined) {
    return known;
  }

  const name = load(id);

  cache.set(id, name);

  return name;
}
