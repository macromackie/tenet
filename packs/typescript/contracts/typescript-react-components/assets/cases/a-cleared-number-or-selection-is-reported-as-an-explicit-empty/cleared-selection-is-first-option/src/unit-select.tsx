type UnitSelectProps = { readonly onChange: (unit: string) => void; readonly options: readonly string[]; readonly unit: string };

export function UnitSelect({ onChange, options, unit }: UnitSelectProps) {
  return (
    <select onChange={(event) => onChange(event.target.value === '' ? options[0] : event.target.value)} value={unit}>
      <option value="">none</option>
      {options.map((option) => <option key={option} value={option}>{option}</option>)}
    </select>
  );
}
