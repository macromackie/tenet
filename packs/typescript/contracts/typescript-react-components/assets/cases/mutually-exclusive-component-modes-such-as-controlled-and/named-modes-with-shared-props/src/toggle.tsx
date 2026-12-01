import { useState } from 'react';

type Shared = { readonly label: string };
type Controlled = { readonly checked: boolean; readonly initiallyChecked?: never; readonly onToggle: (next: boolean) => void };
type Uncontrolled = { readonly checked?: never; readonly initiallyChecked: boolean; readonly onToggle?: never };

export function Toggle({ label, ...mode }: Shared & (Controlled | Uncontrolled)) {
  const [inner, setInner] = useState(mode.initiallyChecked ?? false);
  const checked = mode.checked ?? inner;

  return (
    <label>
      {label}
      <input checked={checked} onChange={() => (mode.onToggle ?? setInner)(!checked)} type="checkbox" />
    </label>
  );
}
