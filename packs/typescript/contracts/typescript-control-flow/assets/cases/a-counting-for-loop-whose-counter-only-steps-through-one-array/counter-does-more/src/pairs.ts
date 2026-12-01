export function pairs(names: string[], ids: readonly number[], flags: boolean[]): string[] {
  const out: string[] = [];

  for (let i = 0; i < names.length; i++) {
    out.push(`${i}:${names[i]}`);
  }

  for (let i = 0; i < names.length; i++) {
    out.push(`${names[i]}${ids[i]}`);
  }

  for (let i = 0; i < flags.length; i += 1) {
    flags[i] = !flags[i];
  }

  for (let i = 0; i < names.length; i += 2) {
    out.push(names[i]);
  }

  for (let i = ids.length - 1; i >= 0; i -= 1) {
    out.push(String(ids[i]));
  }

  return out;
}
