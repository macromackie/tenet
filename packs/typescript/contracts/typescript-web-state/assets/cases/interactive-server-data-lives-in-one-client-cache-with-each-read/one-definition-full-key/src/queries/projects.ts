import { queryOptions } from '@tanstack/react-query';
import { fetchProjects } from '../api';

export function projectsQuery({ viewerId, status }: { readonly viewerId: string; readonly status: string }) {
  return queryOptions({
    queryKey: ['projects', viewerId, status],
    queryFn: ({ signal }) => fetchProjects({ status, signal }),
  });
}
