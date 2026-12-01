import { useState } from 'react';

export function QuoteForm() {
  const [price, setPrice] = useState(0);

  return <input inputMode="decimal" onChange={(event) => setPrice(Number.parseFloat(event.target.value) * 100)} value={price / 100} />;
}
