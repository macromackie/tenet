const ORDERS = 'Orders';
const REMOVE = 'Remove';

export function Nav({ onRemove }: { readonly onRemove: () => void }) {
  return (
    <nav>
      <a href="/orders">{ORDERS}</a>
      <button onClick={onRemove} type="button">{REMOVE}</button>
    </nav>
  );
}
