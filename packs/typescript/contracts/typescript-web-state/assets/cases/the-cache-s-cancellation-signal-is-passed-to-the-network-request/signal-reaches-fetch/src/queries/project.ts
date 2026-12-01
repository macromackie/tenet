import { queryOptions } from '@tanstack/react-query';

export function projectQuery(id: string) {
  return queryOptions({
    queryKey: ['project', id],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/projects/${id}`, { signal });

      return response.json() as Promise<{ name: string }>;
    },
  });
}
