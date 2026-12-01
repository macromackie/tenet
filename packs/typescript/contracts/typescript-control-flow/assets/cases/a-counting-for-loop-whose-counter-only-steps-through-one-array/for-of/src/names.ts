export function trimmed(names: readonly string[]): string[] {
  const out: string[] = [];

  for (const name of names) {
    out.push(name.trim());
  }

  return out;
}
