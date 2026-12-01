import type { ReactNode } from 'react';

type Invoice = { readonly id: string; readonly amount: string };

export function InvoiceTable({
  recordsName,
  rows,
  whenEmpty,
}: {
  readonly recordsName: string;
  readonly rows: readonly Invoice[];
  readonly whenEmpty: ReactNode;
}) {
  return (
    <table>
      <caption className="sr-only">{recordsName}</caption>
      <tbody>
        {rows.map((invoice) => (
          <tr key={invoice.id}>
            <td>{invoice.amount}</td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td>{whenEmpty}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
