import { memo } from 'react';

export const metadata = { title: 'Invoices' };

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return { title: 'Invoices' };
}

export type InvoiceRowProps = { id: string };

const Row = memo(function Row({ id }: InvoiceRowProps) {
  return <li>{id}</li>;
});

export { Row as InvoiceRow };

export default function Page() {
  return <ul><InvoiceRow id="a" /></ul>;
}
