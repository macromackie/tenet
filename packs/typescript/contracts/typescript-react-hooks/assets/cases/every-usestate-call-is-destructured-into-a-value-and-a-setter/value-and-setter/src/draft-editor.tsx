import { useState } from 'react';

export function DraftEditor() {
  const [draft, setDraft] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  return (
    <form onSubmit={() => setIsOpen(false)}>
      <input onChange={(event) => setDraft(event.target.value)} value={draft} />
      <p>{isOpen ? 'open' : 'closed'}</p>
    </form>
  );
}
