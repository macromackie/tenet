import { useState } from 'react';

export function TitleEditor({
  initialTitle,
  onSave,
}: {
  readonly initialTitle: string;
  readonly onSave: (title: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [status, setStatus] = useState('');

  async function save() {
    setStatus('Saved');
    await onSave(title);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <input value={title} onChange={(event) => setTitle(event.target.value)} />
      <button type="submit">Save</button>
      <p>{status}</p>
    </form>
  );
}
