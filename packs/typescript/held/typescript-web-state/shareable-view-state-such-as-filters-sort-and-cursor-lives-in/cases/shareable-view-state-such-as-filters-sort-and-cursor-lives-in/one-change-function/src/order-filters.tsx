type Search = { readonly status: string; readonly sort: string; readonly cursor?: string };

export function OrderFilters({
  search,
  nextCursor,
  onSearchChange,
}: {
  readonly search: Search;
  readonly nextCursor: string | undefined;
  readonly onSearchChange: (next: Search) => void;
}) {
  const change = (patch: Partial<Search>) => onSearchChange({ ...search, cursor: undefined, ...patch });

  return (
    <div>
      <select value={search.status} onChange={(event) => change({ status: event.target.value })}>
        <option value="open">Open</option>
        <option value="closed">Closed</option>
      </select>
      <button type="button" onClick={() => change({ sort: search.sort === 'new' ? 'old' : 'new' })}>
        Sort
      </button>
      <button type="button" disabled={nextCursor === undefined} onClick={() => change({ cursor: nextCursor })}>
        Next
      </button>
    </div>
  );
}
