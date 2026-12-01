export function readRows(text: string): readonly string[] {
  const rows = JSON.parse(text) as any[];
  return rows.map((row) => String(row));
}
