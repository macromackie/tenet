import { useState } from 'react';

export function InvoiceForm() {
  const [total, setTotal] = useState(0);

  return <input inputMode="decimal" onChange={(event) => setTotal(Math.round(Number(event.target.value) * 100))} value={total / 100} />;
}
