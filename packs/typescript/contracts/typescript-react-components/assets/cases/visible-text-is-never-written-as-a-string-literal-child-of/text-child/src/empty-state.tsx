export function EmptyState({ shop }: { readonly shop: string }) {
  return (
    <section>
      <h2>No orders yet</h2>
      <small>{shop}</small>
    </section>
  );
}
