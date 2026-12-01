export function trimmed(names: readonly string[]): string[] {
  const out: string[] = [];

  for (let i = 0; i < names.length; i++) {
    out.push(names[i].trim());
  }

  return out;
}
