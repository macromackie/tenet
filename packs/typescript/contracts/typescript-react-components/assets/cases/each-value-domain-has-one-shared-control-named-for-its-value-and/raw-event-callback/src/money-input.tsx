import type { ChangeEvent } from 'react';

type MoneyInputProps = { readonly onChange: (event: ChangeEvent<HTMLInputElement>) => void; readonly text: string };

export function MoneyInput({ onChange, text }: MoneyInputProps) {
  return <input inputMode="decimal" onChange={onChange} value={text} />;
}
