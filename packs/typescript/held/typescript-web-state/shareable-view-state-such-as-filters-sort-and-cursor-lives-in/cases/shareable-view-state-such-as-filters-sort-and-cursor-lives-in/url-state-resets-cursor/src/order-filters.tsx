type Search = { readonly status: string; readonly cursor?: string };

export function OrderFilters({
  search,
  onSearchChange,
}: {
  readonly search: Search;
  readonly onSearchChange: (next: Search) => void;
}) {
  return (
    <select
      value={search.status}
      onChange={(event) => onSearchChange({ ...search, status: event.target.value, cursor: undefined })}
    >
      <option value="open">Open</option>
      <option value="closed">Closed</option>
    </select>
  );
}
