import { useState } from 'react';

type TextFieldProps = {
  readonly defaultValue?: string;
  readonly onChange?: (value: string) => void;
  readonly value?: string;
};

export function TextField({ defaultValue = '', onChange, value }: TextFieldProps) {
  const [draft, setDraft] = useState(defaultValue);

  return <input onChange={(event) => (onChange ?? setDraft)(event.target.value)} value={value ?? draft} />;
}
