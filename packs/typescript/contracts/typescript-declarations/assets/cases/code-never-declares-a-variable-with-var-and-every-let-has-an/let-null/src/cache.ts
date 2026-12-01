let current: string | null = null;

export function remember(value: string): string | null {
  const previous = current;

  current = value;

  return previous;
}
