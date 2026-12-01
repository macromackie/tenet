export function OrderRow({ id }: { readonly id: string }) {
  return (
    <li>
      <button type="button" onClick={() => window.location.assign(`/orders/${id}`)}>
        Order {id}
      </button>
    </li>
  );
}
