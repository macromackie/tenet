export function EmptyState({ shop }: { readonly shop: string }) {
  return (
    <section>
      <p>{'Orders you place appear here.'}</p>
      <small>{shop}</small>
    </section>
  );
}
