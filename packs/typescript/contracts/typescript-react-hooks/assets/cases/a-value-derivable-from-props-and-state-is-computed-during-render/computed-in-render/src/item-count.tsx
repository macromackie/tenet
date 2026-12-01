export function ItemCount({ items }: { readonly items: readonly string[] }) {
  const count = items.filter((item) => item !== '').length;

  return <p>{count}</p>;
}
