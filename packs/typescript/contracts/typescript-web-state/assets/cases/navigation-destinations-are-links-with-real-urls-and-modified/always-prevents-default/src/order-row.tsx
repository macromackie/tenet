export function OrderRow({ id, navigate }: { readonly id: string; readonly navigate: (to: string) => void }) {
  return (
    <li>
      <a
        href={`/orders/${id}`}
        onClick={(event) => {
          event.preventDefault();
          navigate(`/orders/${id}`);
        }}
      >
        Order {id}
      </a>
    </li>
  );
}
