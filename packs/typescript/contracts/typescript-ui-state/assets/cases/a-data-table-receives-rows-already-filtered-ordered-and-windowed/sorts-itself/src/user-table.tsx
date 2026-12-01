import { useState } from 'react';

type User = { readonly id: string; readonly name: string };

export function UserTable({ rows }: { readonly rows: readonly User[] }) {
  const [descending, setDescending] = useState(false);
  const ordered = [...rows].sort((a, b) => (descending ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name)));

  return (
    <div>
      <button type="button" onClick={() => setDescending(!descending)}>
        Name
      </button>
      <ul>
        {ordered.map((user) => (
          <li key={user.id}>{user.name}</li>
        ))}
      </ul>
    </div>
  );
}
