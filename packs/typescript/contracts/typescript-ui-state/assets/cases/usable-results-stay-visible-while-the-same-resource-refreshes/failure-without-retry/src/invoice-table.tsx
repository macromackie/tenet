type Invoice = { readonly id: string; readonly amount: string };

export function InvoiceTable({
  invoices,
  loadError,
}: {
  readonly invoices: readonly Invoice[] | undefined;
  readonly loadError: string | undefined;
}) {
  if (loadError !== undefined && invoices === undefined) {
    return <p role="alert">Invoices could not be loaded</p>;
  }

  if (invoices === undefined) {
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
