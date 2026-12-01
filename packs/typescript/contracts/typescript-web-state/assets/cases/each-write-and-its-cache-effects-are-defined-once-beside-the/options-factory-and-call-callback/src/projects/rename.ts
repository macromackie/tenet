import type { QueryClient } from '@tanstack/react-query';
import { renameProject } from '../api';

export const renameMutation = (queryClient: QueryClient) => ({
  mutationFn: renameProject,
  onSettled: () => queryClient.invalidateQueries({ queryKey: ['projects'] }),
});
