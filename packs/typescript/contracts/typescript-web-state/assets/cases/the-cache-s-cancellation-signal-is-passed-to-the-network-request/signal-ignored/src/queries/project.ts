import { queryOptions } from '@tanstack/react-query';

export function projectQuery(id: string) {
  return queryOptions({
    queryKey: ['project', id],
    queryFn: async () => {
      const response = await fetch(`/api/projects/${id}`);

      return response.json() as Promise<{ name: string }>;
    },
  });
}
