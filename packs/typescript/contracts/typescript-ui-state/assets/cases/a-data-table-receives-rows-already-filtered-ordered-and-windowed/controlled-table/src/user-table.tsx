type User = { readonly id: string; readonly name: string };
type Sort = { readonly key: 'name'; readonly direction: 'asc' | 'desc' };

export function UserTable({
  rows,
  sort,
  page,
  pageCount,
  onSortChange,
  onPageChange,
}: {
  readonly rows: readonly User[];
  readonly sort: Sort;
  readonly page: number;
  readonly pageCount: number;
  readonly onSortChange: (sort: Sort) => void;
  readonly onPageChange: (page: number) => void;
}) {
  return (
    <div>
      <button type="button" onClick={() => onSortChange({ key: 'name', direction: sort.direction === 'asc' ? 'desc' : 'asc' })}>
        Name
      </button>
      <ul>
        {rows.map((user) => (
          <li key={user.id}>{user.name}</li>
        ))}
      </ul>
      <button type="button" disabled={page + 1 >= pageCount} onClick={() => onPageChange(page + 1)}>
        Next
      </button>
    </div>
  );
}
