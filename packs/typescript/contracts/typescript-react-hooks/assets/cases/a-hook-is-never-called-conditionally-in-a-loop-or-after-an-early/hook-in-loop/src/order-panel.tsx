import { useState } from 'react';

export function OrderPanel({ orders }: { readonly orders: readonly string[] }) {
  const notes = [];

  for (const order of orders) {
    const [note] = useState(order);

    notes.push(note);
  }

  return <p>{notes.join(', ')}</p>;
}
