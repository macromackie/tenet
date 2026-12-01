import { useState } from 'react';
import { AmountField, type Cents } from './amount-field.tsx';

export function QuoteForm() {
  const [price, setPrice] = useState<Cents | null>(null);

  return <AmountField amount={price} onChange={setPrice} />;
}
