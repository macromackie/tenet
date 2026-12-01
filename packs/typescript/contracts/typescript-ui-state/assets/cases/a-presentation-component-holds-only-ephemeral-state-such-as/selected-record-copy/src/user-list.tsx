import { useState } from 'react';

type User = { readonly id: string; readonly name: string };

export function UserList({ users }: { readonly users: readonly User[] }) {
  const [selected, setSelected] = useState<User | undefined>(undefined);

  return (
    <div>
      <ul>
        {users.map((user) => (
          <li key={user.id}>
            <button type="button" onClick={() => setSelected(user)}>
              {user.name}
            </button>
          </li>
        ))}
      </ul>
      {selected ? <p>Selected: {selected.name}</p> : null}
    </div>
  );
}
