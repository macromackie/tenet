import { useState } from 'react';
import { MoneyInput } from './money-input.tsx';

export function InvoiceForm() {
  const [total, setTotal] = useState(0);

  return <MoneyInput onChange={(event) => setTotal(Math.round(Number(event.target.value) * 100))} text={String(total / 100)} />;
}
