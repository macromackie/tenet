type MoneyInputProps = { readonly cents: number | null; readonly onChange: (cents: number | null) => void };

export function MoneyInput({ cents, onChange }: MoneyInputProps) {
  return (
    <input
      inputMode="decimal"
      onChange={(event) => onChange(event.target.value === '' ? null : Math.round(Number(event.target.value) * 100))}
      value={cents === null ? '' : String(cents / 100)}
    />
  );
}
