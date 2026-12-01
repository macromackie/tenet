export function fetchRows(query: { table: string; limit: number }): string[] {
  return [query.table];
}
