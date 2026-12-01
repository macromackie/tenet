import { useState } from 'react';

type TabsProps = { readonly ids: readonly string[] };

export function Tabs({ ids }: TabsProps) {
  const [selected, setSelected] = useState(ids[0]);

  return (
    <div>
      {ids.map((id) => (
        <button key={id} onMouseEnter={() => setSelected(id)} type="button">{id}</button>
      ))}
      <p>{selected}</p>
    </div>
  );
}
