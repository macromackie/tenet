type Invoice = { readonly id: string; readonly amount: string };

export function InvoiceTable({
  rows,
  emptyMessage,
}: {
  readonly rows: readonly Invoice[];
  readonly emptyMessage: string;
}) {
  return (
    <table>
      <caption>Invoices</caption>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td>{emptyMessage}</td>
          </tr>
        ) : (
          rows.map((invoice) => (
            <tr key={invoice.id}>
              <td>{invoice.amount}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
