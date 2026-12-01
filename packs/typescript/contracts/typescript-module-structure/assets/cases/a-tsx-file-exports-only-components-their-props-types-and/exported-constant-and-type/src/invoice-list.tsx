export const ROW_LIMIT = 20;

export type SortOrder = 'asc' | 'desc';

export function InvoiceList({ ids }: { ids: string[] }) {
  return <ul>{ids.slice(0, ROW_LIMIT).map((id) => <li key={id}>{id}</li>)}</ul>;
}
