import * as React from 'react';

export function DraftEditor() {
  const [draft, setDraft] = React.useState<string>('');

  return <input onChange={(event) => setDraft(event.target.value)} value={draft} />;
}
