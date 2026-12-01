function FormatTotal(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function InvoiceCard({ cents }: { readonly cents: number }) {
  return <p>{FormatTotal(cents)}</p>;
}
