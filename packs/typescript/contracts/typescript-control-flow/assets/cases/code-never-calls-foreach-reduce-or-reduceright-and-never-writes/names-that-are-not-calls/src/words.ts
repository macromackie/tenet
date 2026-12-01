const COUNTS = { forEach: 1, reduce: 2 };

export function forEach(rows: readonly string[], run: (row: string) => void): number {
  // A for...in or rows.forEach(run) loop would be wrong here.
  const note = 'rows.reduce is not used';
  let seen = 0;

  for (let at = 0; 'a' in COUNTS && at < rows.length; at += 1) {
    run(rows[at] ?? note);
    seen += COUNTS.forEach + COUNTS.reduce;
  }

  return seen;
}
