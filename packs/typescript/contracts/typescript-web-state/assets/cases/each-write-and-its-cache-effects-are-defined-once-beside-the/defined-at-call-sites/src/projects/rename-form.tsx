import { useMutation, useQueryClient } from '@tanstack/react-query';
import { renameProject } from '../api';

export function RenameForm({ id }: { readonly id: string }) {
  const queryClient = useQueryClient();
  const rename = useMutation({
    mutationFn: renameProject,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['projects'] }),
  });

  return (
    <button type="button" onClick={() => rename.mutate({ id, name: 'Untitled' })}>
      Rename
    </button>
  );
}
