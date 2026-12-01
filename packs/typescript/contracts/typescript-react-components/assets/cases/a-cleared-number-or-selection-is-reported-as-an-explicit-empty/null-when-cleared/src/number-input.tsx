type NumberInputProps = { readonly onChange: (value: number | null) => void; readonly value: number | null };

export function NumberInput({ onChange, value }: NumberInputProps) {
  return <input onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))} type="number" value={value ?? ''} />;
}
