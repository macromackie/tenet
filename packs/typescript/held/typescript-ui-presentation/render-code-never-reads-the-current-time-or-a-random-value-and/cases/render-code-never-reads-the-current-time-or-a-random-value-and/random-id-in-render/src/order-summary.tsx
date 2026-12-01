export function OrderSummary({ note }: { readonly note: string }) {
  const id = `note-${Math.random()}`;

  return <p aria-describedby={id}><span id={id}>{note}</span></p>;
}
