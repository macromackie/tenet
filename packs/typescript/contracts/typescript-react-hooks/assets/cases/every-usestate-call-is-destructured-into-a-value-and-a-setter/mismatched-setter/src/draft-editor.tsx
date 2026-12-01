import { useState } from 'react';

export function DraftEditor() {
  const [draft, updateDraft] = useState('');

  return <input onChange={(event) => updateDraft(event.target.value)} value={draft} />;
}
