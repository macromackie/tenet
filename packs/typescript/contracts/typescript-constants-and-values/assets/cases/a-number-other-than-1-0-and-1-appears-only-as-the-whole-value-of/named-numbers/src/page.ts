const PAGE_SIZE = 20;

export function readPage({ page, rows }: { page: number; rows: readonly string[] }): { first: string | undefined; rows: readonly string[]; size: number } {
  const start = (page - 1) * PAGE_SIZE;

  return { first: rows[2], rows: rows.slice(start, start + PAGE_SIZE), size: 50 };
}
