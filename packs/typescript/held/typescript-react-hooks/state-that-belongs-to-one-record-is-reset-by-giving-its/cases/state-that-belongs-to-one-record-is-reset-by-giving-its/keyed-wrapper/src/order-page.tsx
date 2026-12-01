import { useState } from 'react';

type Order = { readonly id: string; readonly note: string };

function NoteEditor({ order }: { readonly order: Order }) {
  const [draft, setDraft] = useState(order.note);

  return <textarea onChange={(event) => setDraft(event.target.value)} value={draft} />;
}

export function OrderPage({ order }: { readonly order: Order }) {
  return (
    <section key={order.id}>
      <NoteEditor order={order} />
    </section>
  );
}
