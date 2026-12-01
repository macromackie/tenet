import { useState } from 'react';
import { createApiKey } from './api';

export function ApiKeyForm() {
  const [secret, setSecret] = useState<string | undefined>(undefined);

  async function submit(name: string) {
    const created = await createApiKey({ name });

    setSecret(created.secret);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget).get('name') as string);
      }}
    >
      <input name="name" />
      <button type="submit">Create key</button>
      {secret === undefined ? null : <code>{secret}</code>}
    </form>
  );
}
