import { useQuery } from '@tanstack/react-query';
import { projectsQuery } from './queries/projects';

export function ProjectList({ viewerId, status }: { readonly viewerId: string; readonly status: string }) {
  const { data } = useQuery(projectsQuery({ viewerId, status }));

  return (
    <ul>
      {data?.map((project) => (
        <li key={project.id}>{project.name}</li>
      ))}
    </ul>
  );
}
