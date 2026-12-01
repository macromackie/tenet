import { useState } from 'react';

type TabsProps = { readonly ids: readonly string[] };

export function Tabs({ ids }: TabsProps) {
  const [selected, setSelected] = useState(ids[0]);
  const [lit, setLit] = useState('');

  return (
    <div onMouseLeave={() => setLit('')}>
      {ids.map((id) => (
        <button
          key={id}
          onClick={() => setSelected(id)}
          onFocus={(event) => event.currentTarget.scrollIntoView()}
          onKeyDown={(event) => event.key === 'Enter' && setSelected(id)}
          onMouseEnter={() => setLit(id)}
          style={lit === id ? LIT : undefined}
          type="button"
        >
          {id}
        </button>
      ))}
      <p>{selected}</p>
    </div>
  );
}

const LIT = { outline: '1px dotted' };
