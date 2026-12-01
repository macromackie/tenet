import { useQueryClient } from '@tanstack/react-query';
import { createApiKey } from './api';

export function ApiKeyForm() {
  const queryClient = useQueryClient();

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();

        const created = await createApiKey({ name: new FormData(event.currentTarget).get('name') as string });

        queryClient.setQueryData(['api-key', created.id], created);
      }}
    >
      <input name="name" />
      <button type="submit">Create key</button>
    </form>
  );
}
