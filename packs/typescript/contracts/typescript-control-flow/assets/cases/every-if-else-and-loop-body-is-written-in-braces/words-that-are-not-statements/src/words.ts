const KEYWORDS = { else: 3, for: 2, if: 1 };

export function words(text: string, table: { if: number; for: number }): number {
  let n = KEYWORDS.if + table.if + KEYWORDS.else;
  const note = 'if (x) return; else for (;;) n += 1';

  do {
    n -= 1;
  } while (n > table.for);

  return note.length + n;
}
