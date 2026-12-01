export function readPage({ page, rows }: { page: number; rows: readonly string[] }): readonly string[] {
  const start = (page - 1) * 20;

  return rows.slice(start, start + 20);
}
