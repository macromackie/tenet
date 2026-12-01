import { useState } from 'react';

type TextFieldProps =
  | { readonly defaultValue?: never; readonly onChange: (value: string) => void; readonly value: string }
  | { readonly defaultValue: string; readonly onChange?: never; readonly value?: never };

export function TextField(props: TextFieldProps) {
  const [draft, setDraft] = useState(props.defaultValue ?? '');
  const shown = props.value ?? draft;

  return <input onChange={(event) => (props.onChange ?? setDraft)(event.target.value)} value={shown} />;
}
