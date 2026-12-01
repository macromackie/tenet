export function pick(first: string, second: string, enabled: boolean): string {
  if (enabled || true) {
    return first;
  }

  return second;
}
