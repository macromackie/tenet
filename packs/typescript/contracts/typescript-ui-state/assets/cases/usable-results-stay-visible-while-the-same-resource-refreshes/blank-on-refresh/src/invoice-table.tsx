type Invoice = { readonly id: string; readonly amount: string };

export function InvoiceTable({
  invoices,
  isRefreshing,
}: {
  readonly invoices: readonly Invoice[];
  readonly isRefreshing: boolean;
}) {
  if (isRefreshing) {
    return <p role="status">Loading invoices</p>;
  }

  return (
    <ul>
      {invoices.map((invoice) => (
        <li key={invoice.id}>{invoice.amount}</li>
      ))}
    </ul>
  );
}
