import { memo } from 'react';

export const Tag = memo(function Tag({ label }: { readonly label: string }) {
  return <span>{label}</span>;
});
