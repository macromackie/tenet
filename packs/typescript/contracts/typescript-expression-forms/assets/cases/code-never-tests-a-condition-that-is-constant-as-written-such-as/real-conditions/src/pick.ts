export function pick(first: string, second: string, count: number): string {
  if (count > 0) {
    return first;
  }

  return second;
}
