import { useState } from 'react';

type ToggleProps =
  | { readonly checked: boolean; readonly onToggle: (next: boolean) => void }
  | { readonly initiallyChecked: boolean };

export function Toggle(props: ToggleProps) {
  const [inner, setInner] = useState('initiallyChecked' in props ? props.initiallyChecked : false);
  const checked = 'checked' in props ? props.checked : inner;

  return <input checked={checked} onChange={() => setInner(!checked)} type="checkbox" />;
}
