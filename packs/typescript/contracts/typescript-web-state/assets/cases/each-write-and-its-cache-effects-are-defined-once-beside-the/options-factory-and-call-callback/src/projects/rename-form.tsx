import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { renameMutation } from './rename';

export function RenameForm({ id }: { readonly id: string }) {
  const [isSaved, setIsSaved] = useState(false);
  const rename = useMutation(renameMutation(useQueryClient()));

  return (
    <button type="button" onClick={() => rename.mutate({ id, name: 'Untitled' }, { onSuccess: () => setIsSaved(true) })}>
      {isSaved ? 'Saved' : 'Rename'}
    </button>
  );
}
