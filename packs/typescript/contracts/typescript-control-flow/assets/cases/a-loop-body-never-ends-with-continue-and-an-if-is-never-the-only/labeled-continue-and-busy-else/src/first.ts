export function first(rows: readonly (readonly string[])[], n: number): string[] {
  const out: string[] = [];

  outer: for (const row of rows) {
    for (const cell of row) {
      out.push(cell);
      continue outer;
    }
  }

  if (n < 0) {
    out.push('negative');
  } else {
    out.push('checked');

    if (n > 10) {
      out.push('big');
    }
  }

  return out;
}
