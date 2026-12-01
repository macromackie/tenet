import { useState } from 'react';

export function OrderFilters({ onFilter }: { readonly onFilter: (status: string) => void }) {
  const [status, setStatus] = useState('open');

  return (
    <select
      value={status}
      onChange={(event) => {
        setStatus(event.target.value);
        onFilter(event.target.value);
      }}
    >
      <option value="open">Open</option>
      <option value="closed">Closed</option>
    </select>
  );
}
