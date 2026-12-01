import { useState } from 'react';

export function DraftEditor() {
  const draftState = useState('');

  return <input onChange={(event) => draftState[1](event.target.value)} value={draftState[0]} />;
}
