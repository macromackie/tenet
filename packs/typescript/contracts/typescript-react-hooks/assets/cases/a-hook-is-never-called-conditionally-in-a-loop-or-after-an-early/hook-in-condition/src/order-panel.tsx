import { useState } from 'react';

export function OrderPanel({ isEditable }: { readonly isEditable: boolean }) {
  let note = '';

  if (isEditable) {
    const [draft] = useState('');

    note = draft;
  }

  return <p>{note}</p>;
}
