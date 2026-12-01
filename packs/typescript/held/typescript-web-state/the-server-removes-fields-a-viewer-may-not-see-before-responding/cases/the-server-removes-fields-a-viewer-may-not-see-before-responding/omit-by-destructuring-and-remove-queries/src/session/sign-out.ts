import type { QueryClient } from '@tanstack/react-query';

export async function signOut(queryClient: QueryClient): Promise<void> {
  await fetch('/api/session', { method: 'DELETE' });
  queryClient.removeQueries();
}
