import { useMutation, useQueryClient } from '@tanstack/react-query';
import { renameProject } from '../api';

export function ProjectHeader({ id, name }: { readonly id: string; readonly name: string }) {
  const queryClient = useQueryClient();
  const rename = useMutation({
    mutationFn: renameProject,
    onSuccess: (project) => queryClient.setQueryData(['project', id], project),
  });

  return (
    <h1 onDoubleClick={() => rename.mutate({ id, name: `${name} copy` })}>{name}</h1>
  );
}
