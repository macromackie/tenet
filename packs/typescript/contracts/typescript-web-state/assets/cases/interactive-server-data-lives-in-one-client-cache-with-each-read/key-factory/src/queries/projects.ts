import { queryOptions } from '@tanstack/react-query';
import { fetchProjects } from '../api';

export const projectKeys = {
  all: ['projects'] as const,
  list: (viewerId: string, status: string) => [...projectKeys.all, { status, viewerId }] as const,
};

export const projectsQuery = (viewerId: string, status: string) =>
  queryOptions({
    queryKey: projectKeys.list(viewerId, status),
    queryFn: ({ signal }) => fetchProjects({ status, signal }),
  });
