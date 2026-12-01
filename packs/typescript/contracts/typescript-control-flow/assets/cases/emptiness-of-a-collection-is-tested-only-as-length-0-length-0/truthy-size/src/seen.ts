export function describe(seen: Set<string>): string {
  if (seen.size) {
    return 'some';
  }

  return 'none';
}
