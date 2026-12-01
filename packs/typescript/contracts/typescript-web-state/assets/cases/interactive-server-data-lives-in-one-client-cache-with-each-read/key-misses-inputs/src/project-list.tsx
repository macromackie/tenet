import { useQuery } from '@tanstack/react-query';
import { fetchProjects } from './api';

export function ProjectList({ status }: { readonly status: string }) {
  const { data } = useQuery({
    queryKey: ['projects'],
    queryFn: ({ signal }) => fetchProjects({ status, signal }),
  });

  return (
    <ul>
      {data?.map((project) => (
        <li key={project.id}>{project.name}</li>
      ))}
    </ul>
  );
}
