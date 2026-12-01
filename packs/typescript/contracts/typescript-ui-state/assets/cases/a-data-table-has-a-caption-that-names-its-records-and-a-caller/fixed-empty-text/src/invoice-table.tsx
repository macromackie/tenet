type Invoice = { readonly id: string; readonly amount: string };

export function InvoiceTable({ rows }: { readonly rows: readonly Invoice[] }) {
  return (
    <table>
      <caption>Invoices</caption>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td>No data</td>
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
