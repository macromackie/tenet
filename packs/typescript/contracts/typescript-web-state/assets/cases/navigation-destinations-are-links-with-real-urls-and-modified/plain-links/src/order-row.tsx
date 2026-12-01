export function OrderRow({ id, invoiceUrl }: { readonly id: string; readonly invoiceUrl: string }) {
  return (
    <li>
      <a href={`/orders/${id}`}>Order {id}</a>
      <a href="https://carrier.example/track" target="_blank" rel="noreferrer">
        Track
      </a>
      <a href={invoiceUrl} download>
        Invoice
      </a>
    </li>
  );
}
