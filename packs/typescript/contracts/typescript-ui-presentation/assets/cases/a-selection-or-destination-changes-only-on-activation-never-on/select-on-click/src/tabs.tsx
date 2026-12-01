import { useState } from 'react';

type TabsProps = { readonly ids: readonly string[] };

export function Tabs({ ids }: TabsProps) {
  const [selected, setSelected] = useState(ids[0]);
  const [hint, setHint] = useState('');

  return (
    <div>
      {ids.map((id) => (
        <button key={id} onClick={() => setSelected(id)} onMouseEnter={() => setHint(id)} type="button">{id}</button>
      ))}
      <p>{selected}</p>
      <small>{hint}</small>
    </div>
  );
}
