import { useQueryClient } from '@tanstack/react-query';
import { useReducer } from 'react';
import { createApiKey } from './api';

type KeySummary = { readonly id: string; readonly prefix: string };

export function ApiKeyForm() {
  const queryClient = useQueryClient();
  const [secret, show] = useReducer((_: string | undefined, next: string | undefined) => next, undefined);

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();

        const { id, prefix, secret: value } = await createApiKey({ name: new FormData(event.currentTarget).get('name') as string });

        queryClient.setQueryData<KeySummary[]>(['api-keys'], (keys = []) => [...keys, { id, prefix }]);
        show(value);
      }}
    >
      <input name="name" />
      <button type="submit">Create key</button>
      {secret === undefined ? null : <code onBlur={() => show(undefined)}>{secret}</code>}
    </form>
  );
}
