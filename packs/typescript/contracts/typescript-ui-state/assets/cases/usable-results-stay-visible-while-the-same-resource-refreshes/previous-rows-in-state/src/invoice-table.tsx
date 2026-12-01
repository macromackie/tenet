type Invoice = { readonly id: string; readonly amount: string };

type InvoiceRead =
  | { readonly kind: 'loading'; readonly previous: readonly Invoice[] | undefined }
  | { readonly kind: 'failed'; readonly retry: () => void }
  | { readonly kind: 'loaded'; readonly rows: readonly Invoice[] };

export function InvoiceTable({ read }: { readonly read: InvoiceRead }) {
  const rows = read.kind === 'loaded' ? read.rows : read.kind === 'loading' ? read.previous : undefined;

  if (rows === undefined) {
    return read.kind === 'failed' ? (
      <button type="button" onClick={read.retry}>
        Could not load invoices. Try again
      </button>
    ) : (
      <p role="status">Loading invoices</p>
    );
  }

  return (
    <ul aria-busy={read.kind === 'loading'}>
      {rows.map((invoice) => (
        <li key={invoice.id}>{invoice.amount}</li>
      ))}
    </ul>
  );
}
