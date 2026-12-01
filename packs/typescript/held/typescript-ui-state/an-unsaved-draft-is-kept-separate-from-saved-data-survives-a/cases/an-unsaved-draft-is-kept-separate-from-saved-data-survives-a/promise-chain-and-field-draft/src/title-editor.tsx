import { useState } from 'react';

type Form = { readonly title: string };

export function TitleEditor({
  record,
  onSave,
}: {
  readonly record: Form;
  readonly onSave: (next: Form) => Promise<unknown>;
}) {
  const [pending, setPending] = useState<Form | null>(null);
  const [failed, setFailed] = useState(false);
  const shown = pending ?? record;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(shown).then(
          () => {
            setFailed(false);
            setPending(null);
          },
          () => setFailed(true),
        );
      }}
    >
      <input value={shown.title} onChange={(event) => setPending({ title: event.target.value })} />
      {failed ? <p role="alert">Not saved. Your text is kept</p> : null}
    </form>
  );
}
