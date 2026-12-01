import { useQuery } from '@tanstack/react-query';
import { fetchProjects } from './api';

export function ProjectCount({ viewerId }: { readonly viewerId: string }) {
  const { data } = useQuery({
    queryKey: ['project-count', viewerId],
    queryFn: ({ signal }) => fetchProjects({ status: 'open', signal }),
  });

  return <p>{data?.length ?? 0} projects</p>;
}
