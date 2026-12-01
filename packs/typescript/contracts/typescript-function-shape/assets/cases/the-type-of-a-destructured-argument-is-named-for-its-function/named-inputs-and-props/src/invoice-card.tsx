type InvoiceCardProps = { readonly total: string };

export function InvoiceCard({ total }: InvoiceCardProps) {
  return <p>{total}</p>;
}
