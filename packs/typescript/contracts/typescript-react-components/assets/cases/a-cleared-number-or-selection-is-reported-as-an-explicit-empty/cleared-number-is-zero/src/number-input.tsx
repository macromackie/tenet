type NumberInputProps = { readonly onChange: (value: number) => void; readonly value: number };

export function NumberInput({ onChange, value }: NumberInputProps) {
  return <input onChange={(event) => onChange(event.target.value === '' ? 0 : Number(event.target.value))} type="number" value={value} />;
}
