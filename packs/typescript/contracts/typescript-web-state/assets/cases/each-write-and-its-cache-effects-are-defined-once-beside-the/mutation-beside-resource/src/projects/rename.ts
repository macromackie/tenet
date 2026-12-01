import { useMutation, useQueryClient } from '@tanstack/react-query';
import { renameProject } from '../api';

export function useRenameProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: renameProject,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['projects'] }),
  });
}
