export interface InvoiceCardProps {
  id: string;
  total: number;
}

export function InvoiceCard({ id, total }: InvoiceCardProps) {
  return (
    <section>
      <h2>{id}</h2>
      <p>{total}</p>
    </section>
  );
}
