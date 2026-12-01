import { queryOptions } from '@tanstack/react-query';
import { getJson } from '../http';

export const projectQuery = (id: string) =>
  queryOptions({
    queryKey: ['project', id],
    queryFn: (context) => getJson<{ name: string }>(`/api/projects/${id}`, context.signal),
  });
