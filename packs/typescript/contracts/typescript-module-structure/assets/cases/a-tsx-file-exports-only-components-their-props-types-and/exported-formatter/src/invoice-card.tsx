export function formatTotal(total: number): string {
  return total.toFixed(2);
}

export function InvoiceCard({ total }: { total: number }) {
  return <p>{formatTotal(total)}</p>;
}
