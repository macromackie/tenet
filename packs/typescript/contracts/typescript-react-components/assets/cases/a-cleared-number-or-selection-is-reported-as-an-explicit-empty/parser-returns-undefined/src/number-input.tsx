import { parseNumber } from './parse-number.ts';

type NumberInputProps = { readonly onChange: (value: number | undefined) => void; readonly value: number | undefined };

export function NumberInput({ onChange, value }: NumberInputProps) {
  return <input onChange={(event) => onChange(parseNumber(event.target.value))} type="number" value={value ?? ''} />;
}
