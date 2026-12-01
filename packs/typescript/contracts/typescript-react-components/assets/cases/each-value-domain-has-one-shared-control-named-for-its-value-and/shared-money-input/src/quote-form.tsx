import { useState } from 'react';
import { MoneyInput } from './money-input.tsx';

export function QuoteForm() {
  const [price, setPrice] = useState<number | null>(null);

  return <MoneyInput cents={price} onChange={setPrice} />;
}
