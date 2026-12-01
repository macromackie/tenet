export function readPort(value: unknown): number {
  if (typeof value === 'number') {
    return value;
  }

  return 8080;
}
