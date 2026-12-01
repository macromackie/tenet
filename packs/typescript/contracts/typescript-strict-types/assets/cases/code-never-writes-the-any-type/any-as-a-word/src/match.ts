// Accepts any value and reports whether it is text.
type Match = { readonly any: boolean; readonly label: string };

export function readMatch(value: unknown): Match {
  const label = 'any';
  const any = typeof value === 'string';
  return { any, label };
}
