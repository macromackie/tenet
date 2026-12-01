export function remember({ cache, key }: { cache: Map<string, number>; key: string }): number {
  cache.set(key, key.length);

  return key.length;
}
