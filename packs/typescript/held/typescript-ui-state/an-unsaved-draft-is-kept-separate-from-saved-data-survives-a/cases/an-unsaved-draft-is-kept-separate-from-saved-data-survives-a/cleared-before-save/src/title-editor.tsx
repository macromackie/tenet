import { useState } from 'react';

export function TitleEditor({
  savedTitle,
  onSave,
}: {
  readonly savedTitle: string;
  readonly onSave: (title: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | undefined>(undefined);

  async function save() {
    if (draft === undefined) {
      return;
    }

    const title = draft;

    setDraft(undefined);
    await onSave(title);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <input value={draft ?? savedTitle} onChange={(event) => setDraft(event.target.value)} />
      <button type="submit">Save</button>
    </form>
  );
}
