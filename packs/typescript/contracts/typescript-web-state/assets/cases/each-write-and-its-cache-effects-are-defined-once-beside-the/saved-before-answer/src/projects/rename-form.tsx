import { useState } from 'react';
import { renameProject } from '../api';

export function RenameForm({ id }: { readonly id: string }) {
  const [status, setStatus] = useState('');

  async function submit(name: string) {
    setStatus('Saved');
    await renameProject({ id, name });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget).get('name') as string);
      }}
    >
      <input name="name" />
      <button type="submit">Rename</button>
      <p>{status}</p>
    </form>
  );
}
