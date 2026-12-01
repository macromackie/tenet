import { useQuery } from '@tanstack/react-query';
import { projectsQuery } from './queries/projects';

export function ProjectCount({ viewerId }: { readonly viewerId: string }) {
  const { data: count } = useQuery({ ...projectsQuery(viewerId, 'open'), select: (projects) => projects.length });

  return <p>{count ?? 0} projects</p>;
}
