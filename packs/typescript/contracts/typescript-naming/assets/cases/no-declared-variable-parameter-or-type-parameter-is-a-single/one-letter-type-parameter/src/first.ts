export function readFirst<T>(items: readonly T[]): T | undefined {
  return items[0];
}
