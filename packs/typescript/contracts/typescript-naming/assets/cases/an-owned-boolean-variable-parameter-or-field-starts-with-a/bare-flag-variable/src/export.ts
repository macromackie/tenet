export function exportRows({ rows }: { rows: readonly string[] }): readonly string[] {
  let done = false;
  const lines = rows.map((row) => row.trim());

  done = true;

  return done ? lines : [];
}
