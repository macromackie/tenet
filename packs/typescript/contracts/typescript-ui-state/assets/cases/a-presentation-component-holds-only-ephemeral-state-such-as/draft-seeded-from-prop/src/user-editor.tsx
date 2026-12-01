import { useState } from 'react';

type User = { readonly id: string; readonly name: string };

export function UserEditor({
  users,
  onSave,
}: {
  readonly users: readonly User[];
  readonly onSave: (id: string, name: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [draftName, setDraftName] = useState('');
  const selected = users.find((user) => user.id === selectedId);

  return (
    <div>
      {users.map((user) => (
        <button
          key={user.id}
          type="button"
          onClick={() => {
            setSelectedId(user.id);
            setDraftName(user.name);
          }}
        >
          {user.name}
        </button>
      ))}
      {selected ? (
        <form onSubmit={() => onSave(selected.id, draftName)}>
          <input value={draftName} onChange={(event) => setDraftName(event.target.value)} />
        </form>
      ) : null}
    </div>
  );
}
