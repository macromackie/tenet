import { useState } from 'react';

type User = { readonly id: string; readonly name: string };

const PAGE_SIZE = 20;

export function UserTable({ rows }: { readonly rows: readonly User[] }) {
  const [page, setPage] = useState(0);
  const visible = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div>
      <ul>
        {visible.map((user) => (
          <li key={user.id}>{user.name}</li>
        ))}
      </ul>
      <button type="button" onClick={() => setPage(page + 1)}>
        Next
      </button>
    </div>
  );
}
