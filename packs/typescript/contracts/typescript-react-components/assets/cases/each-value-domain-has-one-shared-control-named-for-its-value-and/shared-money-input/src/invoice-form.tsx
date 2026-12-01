import { useState } from 'react';
import { MoneyInput } from './money-input.tsx';

export function InvoiceForm() {
  const [total, setTotal] = useState<number | null>(null);

  return <MoneyInput cents={total} onChange={setTotal} />;
}
