type Invoice = { readonly id: string; readonly amount: string };

export function InvoiceTable({
  invoices,
  isRefreshing,
  loadError,
  onRetry,
}: {
  readonly invoices: readonly Invoice[] | undefined;
  readonly isRefreshing: boolean;
  readonly loadError: string | undefined;
  readonly onRetry: () => void;
}) {
  if (invoices === undefined) {
    return loadError === undefined ? (
      <p role="status">Loading invoices</p>
    ) : (
      <div role="alert">
        <p>{loadError}</p>
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <section>
      {isRefreshing ? <p role="status">Refreshing</p> : null}
      <ul>
        {invoices.map((invoice) => (
          <li key={invoice.id}>{invoice.amount}</li>
        ))}
      </ul>
    </section>
  );
}
