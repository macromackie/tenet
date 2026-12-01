const TITLE = 'No orders yet';
const HINT = 'Orders you place appear here.';

export function EmptyState({ shop }: { readonly shop: string }) {
  return (
    <section aria-label={TITLE} className="empty">
      <h2>{TITLE}</h2>
      <p>{HINT}</p>
      <small>{shop}</small>
    </section>
  );
}
