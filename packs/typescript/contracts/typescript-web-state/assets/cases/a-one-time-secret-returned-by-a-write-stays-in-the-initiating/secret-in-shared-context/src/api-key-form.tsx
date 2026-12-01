import { createApiKey } from './api';
import { useLatestSecret } from './api-key-context';

export function ApiKeyForm() {
  const { setSecret } = useLatestSecret();

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();

        const created = await createApiKey({ name: new FormData(event.currentTarget).get('name') as string });

        setSecret(created.secret);
      }}
    >
      <input name="name" />
      <button type="submit">Create key</button>
    </form>
  );
}
