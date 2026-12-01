import { useQuery } from '@tanstack/react-query';
import { fetchProjects } from './api';

export function ProjectList({ viewerId }: { readonly viewerId: string }) {
  const { data } = useQuery({
    queryKey: ['projects', viewerId],
    queryFn: ({ signal }) => fetchProjects({ status: 'open', signal }),
  });

  return <ul>{data?.map((project) => <li key={project.id}>{project.name}</li>)}</ul>;
}
